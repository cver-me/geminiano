/**
 * Forfettario Tax Calculator Tool
 *
 * Calculates substitute tax for forfettario regime.
 *
 * Per PROJECT_FORFETTARIO.md §6.1 rulepack:
 * - Taxable Base = Gross Revenue × Coefficient - INPS Contributions
 * - Substitute Tax = Taxable Base × Rate (5% startup, 15% standard)
 *
 * Tax rates are loaded from centralized Policy API (lenient mode).
 *
 * This is a COMPUTE tool - deterministic, no side effects.
 * The LLM MUST use this tool instead of doing mental math.
 */

import { Decimal } from "decimal.js";
import { readFileSync, existsSync } from "node:fs";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { TaxCalcResult, Profile } from "../../types/index";
import { PROFILE_PATH } from "../../config/paths";
import { getSubstituteTaxPolicy } from "../../policy";

/**
 * Load coefficient and tax rate type from profile
 */
function loadProfileDefaults(): {
  coefficient: number;
  taxRateType: "startup" | "standard";
} {
  if (!existsSync(PROFILE_PATH)) {
    // Fallback defaults
    return { coefficient: 0.78, taxRateType: "standard" };
  }

  const profile = JSON.parse(readFileSync(PROFILE_PATH, "utf-8")) as Profile;
  return {
    coefficient: profile.coefficient,
    taxRateType: profile.tax_rate_type,
  };
}

/**
 * Input for tax_calc_forfettario tool
 */
export interface TaxCalcInput {
  /** Gross revenue to calculate tax on */
  gross_revenue: string;
  /** Profitability coefficient (optional, defaults to profile) */
  coefficient?: number;
  /** Tax rate type (optional, defaults to profile) */
  rate_type?: "startup" | "standard";
  /** INPS contributions paid (deductible) */
  inps_paid: string;
}

/**
 * Calculate forfettario substitute tax
 *
 * Formula:
 * 1. taxable_base_before_inps = gross_revenue × coefficient
 * 2. taxable_base = taxable_base_before_inps - inps_paid
 * 3. substitute_tax = taxable_base × rate
 * 4. net_after_tax = gross_revenue - substitute_tax - inps_paid
 */
export function taxCalcForfettario(input: TaxCalcInput): TaxCalcResult {
  const profileDefaults = loadProfileDefaults();

  // Load tax rates from centralized Policy API (lenient mode for compute tools)
  const policy = getSubstituteTaxPolicy("lenient");
  const taxRates = policy.rates;

  const coefficient = input.coefficient ?? profileDefaults.coefficient;
  const rateType = input.rate_type ?? profileDefaults.taxRateType;
  const taxRate = taxRates[rateType];

  // Use Decimal for precise arithmetic
  const grossRevenue = new Decimal(input.gross_revenue);
  const inpsPaid = new Decimal(input.inps_paid);

  // Step 1: Apply coefficient
  const taxableBaseBeforeInps = grossRevenue.times(coefficient);

  // Step 2: Deduct INPS (only deductible expense in forfettario)
  const inpsDeductible = Decimal.min(inpsPaid, taxableBaseBeforeInps);
  const taxableBase = taxableBaseBeforeInps.minus(inpsDeductible);

  // Step 3: Calculate substitute tax
  const substituteTax = taxableBase.times(taxRate);

  // Step 4: Calculate net
  const netAfterTax = grossRevenue.minus(substituteTax).minus(inpsPaid);

  // Calculate effective rate (tax as % of gross)
  const effectiveRate = grossRevenue.isZero()
    ? new Decimal(0)
    : substituteTax.div(grossRevenue).times(100);

  // Build note with any policy warnings
  const note =
    policy.warnings.length > 0
      ? policy.warnings.map((w) => `[${w.code}] ${w.message}`).join("; ")
      : undefined;

  const result: Omit<TaxCalcResult, "_result_id"> = {
    gross_revenue: grossRevenue.toFixed(2),
    coefficient,
    tax_rate: taxRate,
    inps_paid: inpsPaid.toFixed(2),
    taxable_base_before_inps: taxableBaseBeforeInps.toFixed(2),
    inps_deductible: inpsDeductible.toFixed(2),
    taxable_base: taxableBase.toFixed(2),
    substitute_tax: substituteTax.toFixed(2),
    net_after_tax: netAfterTax.toFixed(2),
    effective_tax_rate: `${effectiveRate.toFixed(2)}%`,
    ...(note && { note }),
  };

  return wrapToolOutput("tax_calc_forfettario", input, result);
}
