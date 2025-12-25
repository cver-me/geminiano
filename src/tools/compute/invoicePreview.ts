/**
 * Invoice Preview Tool (Compute)
 *
 * Single preflight tool for invoice creation:
 * - Computes thresholds impact (policy-driven)
 * - Computes bollo requirement (policy-driven)
 * - Previews next invoice number (read-only)
 *
 * This reduces tool surface area in invoice mode while keeping outputs deterministic and auditable.
 */

import { existsSync, readFileSync } from "node:fs";
import { Decimal } from "decimal.js";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { DerivedState, InvoicePreviewResult } from "../../types/index";
import { STATE_PATH } from "../../config/paths";
import { getBolloPolicy, getThresholdPolicy } from "../../policy";

export interface InvoicePreviewInput {
  /** Invoice amount as decimal string (e.g., "1500.00") */
  amount: string;
  /** Issue date (YYYY-MM-DD). Used to determine the numbering year. */
  issue_date: string;
  /** Optional series prefix (null/default series if omitted). */
  series?: string | null;
  /** Optional override for revenue basis (defaults to policy). */
  basis?: "invoiced" | "collected";
}

function seriesKey(year: number, series: string | null): string {
  return `${year}::${series ?? "default"}`;
}

function parseIssueYear(issueDate: string): number | null {
  if (typeof issueDate !== "string") return null;
  const m = issueDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = parseInt(m[1]!, 10);
  if (!Number.isFinite(year) || year < 1900 || year > 9999) return null;
  return year;
}

function readDerivedState(): DerivedState | null {
  if (!existsSync(STATE_PATH)) return null;
  try {
    return JSON.parse(readFileSync(STATE_PATH, "utf-8")) as DerivedState;
  } catch {
    return null;
  }
}

function formatMoney(n: Decimal): string {
  return n.toFixed(2);
}

/**
 * Compute invoice preview (deterministic)
 */
export function invoicePreview(input: InvoicePreviewInput): InvoicePreviewResult {
  const thresholdPolicy = getThresholdPolicy("lenient");
  const bolloPolicy = getBolloPolicy("lenient");
  const state = readDerivedState();

  const basisUsed = input.basis ?? thresholdPolicy.revenueBasis;
  const amount = new Decimal(input.amount || "0");

  const ytdRaw =
    basisUsed === "collected"
      ? state?.ytd_collected ?? "0.00"
      : state?.ytd_invoiced ?? "0.00";
  const currentYtd = new Decimal(ytdRaw || "0.00");
  const projected = currentYtd.plus(amount);

  const softCap = new Decimal(thresholdPolicy.softCap);
  const hardCap = new Decimal(thresholdPolicy.hardCap);
  const warningThreshold = new Decimal(thresholdPolicy.warningThreshold);

  const softCapOk = projected.lte(softCap);
  const hardCapOk = projected.lte(hardCap);
  const exceedsWarning = projected.gt(warningThreshold);

  const remainingToSoft = softCap.minus(projected);
  const remainingToHard = hardCap.minus(projected);

  const bolloThreshold = new Decimal(bolloPolicy.threshold);
  const bolloRequired = amount.gt(bolloThreshold);

  // Next invoice number preview (read-only). For now we only support default series.
  const issueYear = parseIssueYear(input.issue_date);
  const year = issueYear ?? new Date().getFullYear();
  const series = input.series ?? null;
  const key = seriesKey(year, series);
  let lastNumber = 0;
  if (state?.last_number_by_series && state.last_number_by_series[key] !== undefined) {
    lastNumber = state.last_number_by_series[key];
  } else if (state?.current_year === year && !series) {
    lastNumber = state.last_invoice_number || 0;
  }
  const nextNumber = lastNumber + 1;
  const formatPreview = series
    ? `${series}-${nextNumber}/${year}`
    : `${nextNumber}/${year}`;

  const warnings: string[] = [];
  warnings.push(...thresholdPolicy.warnings.map((w) => w.message));
  warnings.push(...bolloPolicy.warnings.map((w) => w.message));
  if (issueYear === null) {
    warnings.push("INVALID_ISSUE_DATE: issue_date must be in YYYY-MM-DD format");
  }
  // Temporal integrity warning: don't suggest issuing a new invoice with a date
  // earlier than the last issued invoice date in the current year (default series).
  if (
    state?.last_invoice_date &&
    typeof input.issue_date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.issue_date) &&
    input.issue_date < state.last_invoice_date
  ) {
    warnings.push(
      `TEMPORAL_INTEGRITY: issue_date ${input.issue_date} is earlier than last_invoice_date ${state.last_invoice_date}. Use a date on/after ${state.last_invoice_date}.`
    );
  }

  if (!hardCapOk) {
    warnings.push(
      `CRITICAL: Projected €${projected.toFixed(2)} exceeds hard cap (€${hardCap.toFixed(
        2
      )}).`
    );
  } else if (!softCapOk) {
    warnings.push(
      `WARNING: Projected €${projected.toFixed(2)} exceeds soft cap (€${softCap.toFixed(
        2
      )}).`
    );
  } else if (exceedsWarning) {
    warnings.push(
      `ADVISORY: Projected €${projected.toFixed(
        2
      )} is approaching the soft cap (€${softCap.toFixed(2)}).`
    );
  }

  const result: Omit<InvoicePreviewResult, "_result_id"> = {
    amount: input.amount,
    issue_date: input.issue_date,
    basis_used: basisUsed,
    current_ytd: formatMoney(currentYtd),
    projected_ytd: formatMoney(projected),
    thresholds: {
      soft_cap: thresholdPolicy.softCap,
      hard_cap: thresholdPolicy.hardCap,
      warning_threshold: thresholdPolicy.warningThreshold,
    },
    soft_cap_ok: softCapOk,
    hard_cap_ok: hardCapOk,
    remaining_to_soft_cap: remainingToSoft.gte(0) ? formatMoney(remainingToSoft) : "0.00",
    remaining_to_hard_cap: remainingToHard.gte(0) ? formatMoney(remainingToHard) : "0.00",
    bollo: {
      threshold: bolloPolicy.threshold,
      required: bolloRequired,
      importo_bollo: bolloRequired ? bolloPolicy.importoBollo : null,
    },
    next_number: nextNumber,
    year,
    series,
    format_preview: formatPreview,
    policy_hash: thresholdPolicy.policyHash,
    using_fallback: thresholdPolicy.usingFallback || bolloPolicy.usingFallback,
    warnings,
  };

  return wrapToolOutput("invoice_preview", input, result);
}


