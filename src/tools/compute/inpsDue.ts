/**
 * INPS Due Calculator
 *
 * Calculates INPS contributions due for Gestione Separata.
 *
 * NOTE: Only gestione_separata is supported. Other schemes are out of scope
 * for now and will return an error.
 *
 * Gestione Separata (freelancers/consultants):
 * - Rate: ~26% on forfettario taxable base (revenue × coefficient)
 * - No minimum contribution
 * - Rates loaded from centralized Policy API (lenient mode)
 */

import { readFileSync, existsSync } from "node:fs";
import Decimal from "decimal.js";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { Profile, DerivedState, ToolOutput } from "../../types/index";
import { STATE_PATH, PROFILE_PATH } from "../../config/paths";
import { getInpsGestioneSeparataPolicy } from "../../policy";

// Only gestione_separata is supported
export type InpsScheme = "gestione_separata";

// ============================================================================
// Input/Output Types
// ============================================================================

export interface InpsDueInput {
  /** Year to calculate for */
  year?: number;
  /** Override scheme (only gestione_separata supported) */
  scheme?: string;
  /** Override revenue (otherwise use YTD from state) */
  revenue?: string;
}

export interface InpsDueResult extends ToolOutput {
  year: number;
  scheme: string;
  revenue: string;
  coefficient: number;
  taxable_base: string;

  // Contribution breakdown
  total_due: string;
  minimale: string | null;
  variable: string | null;
  rate_applied: string;

  // Paid vs remaining
  paid_ytd: string;
  remaining: string;

  // Deadlines
  deadlines: Array<{
    date: string;
    description: string;
    amount: string;
    type: "fixed" | "variable";
  }>;

  note: string | null;
}

/**
 * Calculate INPS contributions due (Gestione Separata only)
 *
 * NOTE: Only gestione_separata is supported. Other schemes will return an error.
 */
export function inpsDue(input: InpsDueInput = {}): InpsDueResult {
  const currentYear = new Date().getFullYear();
  const year = input.year ?? currentYear;

  // Load profile
  let profile: Partial<Profile> = {};
  if (existsSync(PROFILE_PATH)) {
    try {
      profile = JSON.parse(readFileSync(PROFILE_PATH, "utf-8")) as Profile;
    } catch {}
  }

  // Determine scheme - FAIL CLOSED if not gestione_separata
  const requestedScheme =
    input.scheme ?? profile.inps_scheme ?? "gestione_separata";

  if (requestedScheme !== "gestione_separata") {
    // Return error result for unsupported schemes
    const errorResult: Omit<InpsDueResult, "_result_id"> = {
      year,
      scheme: requestedScheme,
      revenue: "0.00",
      coefficient: 0,
      taxable_base: "0.00",
      total_due: "0.00",
      minimale: null,
      variable: null,
      rate_applied: "N/A",
      paid_ytd: "0.00",
      remaining: "0.00",
      deadlines: [],
      note:
        `ERROR: Unsupported INPS scheme '${requestedScheme}'. Only gestione_separata is supported for now. ` +
        `Please update your profile.inps_scheme to 'gestione_separata'.`,
    };
    return wrapToolOutput("inps_due", input, errorResult);
  }

  const scheme: InpsScheme = "gestione_separata";

  // Load INPS rates and deadlines from centralized Policy API (lenient mode)
  const policy = getInpsGestioneSeparataPolicy("lenient");

  // Get coefficient from profile
  const coefficient = profile.coefficient ?? 0.67;

  // Forfettario default is "collected" (cash basis) per PROJECT_FORFETTARIO.md §2.1
  const revenueBasis = profile.revenue_basis ?? "collected";

  // Get revenue from state or input
  let revenue = new Decimal(input.revenue ?? "0");
  if (!input.revenue && existsSync(STATE_PATH)) {
    try {
      const state = JSON.parse(
        readFileSync(STATE_PATH, "utf-8")
      ) as DerivedState;
      if (state.current_year === year) {
        // Use collected (cash) or invoiced basis per profile setting
        revenue =
          revenueBasis === "collected"
            ? new Decimal(state.ytd_collected)
            : new Decimal(state.ytd_invoiced);
      }
    } catch {}
  }

  // Calculate taxable base
  const taxableBase = revenue.times(coefficient);

  // Gestione Separata: percentage-based contributions from policy
  const yearRate =
    policy.ratesByYear[String(year)] ?? policy.ratesByYear["2024"] ?? 0.2607;
  const totalDue = taxableBase.times(yearRate);
  const rateApplied = `${(yearRate * 100).toFixed(2)}%`;

  // Generate deadlines from policy
  const deadlines: InpsDueResult["deadlines"] = [];
  for (const d of policy.deadlines) {
    const deadlineYear = year + (d.yearOffset ?? 0);
    deadlines.push({
      date: `${deadlineYear}-${String(d.month).padStart(2, "0")}-${String(
        d.day
      ).padStart(2, "0")}`,
      description: d.description,
      amount: totalDue.times(d.portion).toFixed(2),
      type: "variable",
    });
  }

  // Get paid YTD from state
  let paidYtd = new Decimal(0);
  if (existsSync(STATE_PATH)) {
    try {
      const state = JSON.parse(
        readFileSync(STATE_PATH, "utf-8")
      ) as DerivedState;
      paidYtd = new Decimal(state.inps_paid_ytd ?? "0");
    } catch {}
  }

  // Calculate remaining
  const remaining = totalDue.minus(paidYtd);

  // Sort deadlines by date
  deadlines.sort((a, b) => a.date.localeCompare(b.date));

  // Build note with any policy warnings
  let note =
    "Gestione Separata: contributi proporzionali al reddito, versati in sede di dichiarazione (30/6 e 30/11)";
  if (policy.warnings.length > 0) {
    const warningStr = policy.warnings.map((w) => `[${w.code}]`).join(" ");
    note = `${warningStr} ${note}`;
  }

  const result: Omit<InpsDueResult, "_result_id"> = {
    year,
    scheme,
    revenue: revenue.toFixed(2),
    coefficient,
    taxable_base: taxableBase.toFixed(2),
    total_due: totalDue.toFixed(2),
    minimale: null,
    variable: null,
    rate_applied: rateApplied,
    paid_ytd: paidYtd.toFixed(2),
    remaining: remaining.toFixed(2),
    deadlines,
    note,
  };

  return wrapToolOutput("inps_due", input, result);
}
