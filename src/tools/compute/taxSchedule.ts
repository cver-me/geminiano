/**
 * Tax Schedule Calculator
 *
 * Computes tax payment deadlines for forfettario regime.
 * Includes both imposta sostitutiva and INPS contributions.
 *
 * The `year` parameter is the PAYMENT YEAR (anno di versamento):
 * - Includes SALDO for the prior fiscal year (year-1)
 * - Includes ACCONTI for the current fiscal year (year)
 *
 * Default method is "storico" (based on prior year's tax).
 * INPS is gestione_separata only.
 *
 * Policy is loaded from the centralized Policy API (lenient mode).
 */

import { readFileSync, existsSync } from "node:fs";
import Decimal from "decimal.js";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { Profile, DerivedState, ToolOutput } from "../../types/index";
import { STATE_PATH, PROFILE_PATH } from "../../config/paths";
import { inpsDue } from "./inpsDue";
import { getSubstituteTaxPolicy } from "../../policy";

export interface TaxScheduleInput {
  /** Payment year (anno di versamento) - includes saldo for year-1 and acconti for year */
  year?: number;
  /** Prior year substitute tax (for storico calculation). If not provided, estimates from current year revenue. */
  prior_year_tax?: string;
  /** Prior year acconti already paid (for saldo calculation) */
  prior_year_acconti_paid?: string;
}

export interface TaxScheduleResult extends ToolOutput {
  payment_year: number;
  fiscal_years_covered: { saldo_for: number; acconti_for: number };
  profile_ready: boolean;
  method: "storico" | "previsionale";

  // Revenue and base (for current fiscal year estimates)
  estimated_revenue: string;
  revenue_basis: "collected" | "invoiced";
  coefficient: number;
  taxable_base: string;

  // Prior year data (for storico calculation)
  prior_year: {
    tax_due: string;
    acconti_paid: string;
    saldo_remaining: string;
  };

  // Tax summary
  substitute_tax: {
    rate: string;
    // For current fiscal year estimates
    estimated_current_year: string;
    // Storico-based payments
    saldo_prior_year: string;
    acconto_1: string;
    acconto_2: string;
    acconti_required: boolean;
    minimum_for_acconti: string;
  };

  inps: {
    scheme: string;
    estimated_total: string;
    paid_ytd: string;
    remaining: string;
  };

  // Combined schedule
  deadlines: Array<{
    date: string;
    type: "imposta_sostitutiva" | "inps";
    description: string;
    amount: string;
    is_past: boolean;
  }>;

  // Total due for payment year
  total_taxes_due: string;
  total_paid_ytd: string;
  total_remaining: string;

  warnings: string[];
}

/**
 * Calculate full tax schedule for the payment year (storico method).
 *
 * The `year` parameter is the PAYMENT YEAR:
 * - Saldo for fiscal year (year-1)
 * - Acconti for fiscal year (year)
 */
export function taxSchedule(input: TaxScheduleInput = {}): TaxScheduleResult {
  const currentYear = new Date().getFullYear();
  const paymentYear = input.year ?? currentYear;
  const priorFiscalYear = paymentYear - 1;
  const today = new Date();
  const warnings: string[] = [];

  // Load substitute tax config from centralized Policy API (lenient mode)
  const policy = getSubstituteTaxPolicy("lenient");

  // Add policy warnings first
  for (const w of policy.warnings) {
    warnings.push(`${w.code}: ${w.message}`);
  }

  const taxRatesConfig = {
    startup: { rate: policy.rates.startup },
    standard: { rate: policy.rates.standard },
  };
  const paymentsConfig = {
    minimum_for_acconti: policy.minimumForAcconti,
    schedule_storico: policy.scheduleStorico,
  };

  // Load profile
  let profile: Partial<Profile> = {};
  let profileReady = false;
  if (existsSync(PROFILE_PATH)) {
    try {
      profile = JSON.parse(readFileSync(PROFILE_PATH, "utf-8")) as Profile;
      profileReady = !!(
        profile.coefficient &&
        profile.tax_rate_type &&
        profile.inps_scheme
      );
    } catch {}
  }

  if (!profileReady) {
    warnings.push("Profile incomplete - estimates may be inaccurate");
  }

  // Enforce gestione_separata only
  const inpsScheme = profile.inps_scheme ?? "gestione_separata";
  if (inpsScheme !== "gestione_separata") {
    warnings.push(
      `INPS scheme '${inpsScheme}' not supported - using gestione_separata`
    );
  }

  // Get coefficient and tax rate from rulepack
  const coefficient = profile.coefficient ?? 0.67;
  const taxRateType = profile.tax_rate_type ?? "standard";
  const taxRate =
    taxRateType === "startup"
      ? taxRatesConfig.startup.rate
      : taxRatesConfig.standard.rate;

  // Forfettario default is "collected" (cash basis)
  const revenueBasis = profile.revenue_basis ?? "collected";

  // Get current year revenue from state (for estimates)
  let estimatedRevenue = new Decimal(0);
  let inpsPaidYtd = new Decimal(0);
  let taxPaidYtd = new Decimal(0);

  if (existsSync(STATE_PATH)) {
    try {
      const state = JSON.parse(
        readFileSync(STATE_PATH, "utf-8")
      ) as DerivedState;
      if (state.current_year === paymentYear) {
        estimatedRevenue =
          revenueBasis === "collected"
            ? new Decimal(state.ytd_collected)
            : new Decimal(state.ytd_invoiced);
        inpsPaidYtd = new Decimal(state.inps_paid_ytd ?? "0");
        taxPaidYtd = new Decimal(state.tax_paid_ytd ?? "0");
      }
    } catch {}
  }

  // Extrapolate to full year if we're mid-year
  const currentMonth = today.getMonth() + 1;
  if (currentMonth < 12 && paymentYear === currentYear) {
    const monthlyAvg = estimatedRevenue.dividedBy(currentMonth);
    estimatedRevenue = monthlyAvg.times(12);
    warnings.push(
      `Revenue extrapolated from ${currentMonth} months of data (${revenueBasis} basis)`
    );
  }

  // Calculate taxable base for current fiscal year
  const taxableBase = estimatedRevenue.times(coefficient);

  // Calculate INPS for current fiscal year (gestione_separata only)
  const inpsResult = inpsDue({
    year: paymentYear,
    scheme: "gestione_separata",
    revenue: estimatedRevenue.toFixed(2),
  });
  const inpsTotal = new Decimal(inpsResult.total_due);

  // INPS is deductible from substitute tax base
  const taxBase = taxableBase.minus(inpsPaidYtd);
  const estimatedCurrentYearTax = taxBase.times(taxRate);

  // ========================================================================
  // STORICO METHOD: Base acconti on prior year's tax
  // ========================================================================
  // If prior_year_tax is provided, use it. Otherwise, estimate from current year.
  let priorYearTax = input.prior_year_tax
    ? new Decimal(input.prior_year_tax)
    : estimatedCurrentYearTax; // Best estimate if no prior year data

  if (!input.prior_year_tax) {
    warnings.push(
      `Prior year tax not provided - using current year estimate (€${estimatedCurrentYearTax.toFixed(
        2
      )}) for storico calculation`
    );
  }

  const priorYearAccontiPaid = new Decimal(
    input.prior_year_acconti_paid ?? "0"
  );

  // Saldo for prior year = prior year tax - acconti already paid
  const saldoPriorYear = Decimal.max(
    priorYearTax.minus(priorYearAccontiPaid),
    new Decimal(0)
  );

  // Acconti for current year based on prior year tax (storico method)
  const minimumForAcconti = new Decimal(paymentsConfig.minimum_for_acconti);
  const accontiRequired = priorYearTax.greaterThan(minimumForAcconti);

  let acconto1 = new Decimal(0);
  let acconto2 = new Decimal(0);

  if (accontiRequired) {
    // 50% + 50% split (storico standard)
    acconto1 = priorYearTax.times(0.5);
    acconto2 = priorYearTax.times(0.5);
  } else {
    warnings.push(
      `Prior year tax (€${priorYearTax.toFixed(
        2
      )}) below minimum (€${minimumForAcconti.toFixed(
        2
      )}) - no acconti required for ${paymentYear}`
    );
  }

  // Build deadline schedule
  const deadlines: TaxScheduleResult["deadlines"] = [];

  // Tax deadlines from rulepack schedule
  for (const sched of paymentsConfig.schedule_storico) {
    const dateStr = `${paymentYear}-${String(sched.month).padStart(
      2,
      "0"
    )}-${String(sched.day).padStart(2, "0")}`;
    const deadline = new Date(dateStr);

    let amount = new Decimal(0);
    let description = sched.description;

    if (sched.id === "saldo_prev_year") {
      amount = saldoPriorYear;
      description = `${sched.description} (${priorFiscalYear})`;
    } else if (sched.id === "acconto_1") {
      amount = acconto1;
    } else if (sched.id === "acconto_2") {
      amount = acconto2;
    }

    // Only add if amount > 0
    if (amount.greaterThan(0)) {
      deadlines.push({
        date: dateStr,
        type: "imposta_sostitutiva",
        description,
        amount: amount.toFixed(2),
        is_past: deadline < today,
      });
    }
  }

  // INPS deadlines from inpsDue
  for (const d of inpsResult.deadlines) {
    const deadline = new Date(d.date);
    deadlines.push({
      date: d.date,
      type: "inps",
      description: d.description,
      amount: d.amount,
      is_past: deadline < today,
    });
  }

  // Sort by date
  deadlines.sort((a, b) => a.date.localeCompare(b.date));

  // Calculate totals for payment year
  const totalTaxPayments = saldoPriorYear.plus(acconto1).plus(acconto2);
  const totalTaxesDue = totalTaxPayments.plus(inpsTotal);
  const totalPaidYtd = taxPaidYtd.plus(inpsPaidYtd);
  const totalRemaining = totalTaxesDue.minus(totalPaidYtd);

  // Check for past due
  const pastDueDeadlines = deadlines.filter((d) => d.is_past);
  if (pastDueDeadlines.length > 0) {
    warnings.push(`${pastDueDeadlines.length} deadline(s) already passed`);
  }

  const result: Omit<TaxScheduleResult, "_result_id"> = {
    payment_year: paymentYear,
    fiscal_years_covered: {
      saldo_for: priorFiscalYear,
      acconti_for: paymentYear,
    },
    profile_ready: profileReady,
    method: "storico",
    estimated_revenue: estimatedRevenue.toFixed(2),
    revenue_basis: revenueBasis,
    coefficient,
    taxable_base: taxableBase.toFixed(2),
    prior_year: {
      tax_due: priorYearTax.toFixed(2),
      acconti_paid: priorYearAccontiPaid.toFixed(2),
      saldo_remaining: saldoPriorYear.toFixed(2),
    },
    substitute_tax: {
      rate: `${(taxRate * 100).toFixed(0)}%`,
      estimated_current_year: estimatedCurrentYearTax.toFixed(2),
      saldo_prior_year: saldoPriorYear.toFixed(2),
      acconto_1: acconto1.toFixed(2),
      acconto_2: acconto2.toFixed(2),
      acconti_required: accontiRequired,
      minimum_for_acconti: minimumForAcconti.toFixed(2),
    },
    inps: {
      scheme: "gestione_separata",
      estimated_total: inpsTotal.toFixed(2),
      paid_ytd: inpsPaidYtd.toFixed(2),
      remaining: inpsTotal.minus(inpsPaidYtd).toFixed(2),
    },
    deadlines,
    total_taxes_due: totalTaxesDue.toFixed(2),
    total_paid_ytd: totalPaidYtd.toFixed(2),
    total_remaining: totalRemaining.toFixed(2),
    warnings,
  };

  return wrapToolOutput("tax_schedule", input, result);
}
