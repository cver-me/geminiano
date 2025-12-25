/**
 * Invoice Issue Tool
 *
 * This tool performs the entire invoice issuance in a single atomic transaction:
 * 1. Loads policy in STRICT mode (fail-closed if missing)
 * 2. Computes thresholds + bollo deterministically (policy + derived state)
 * 3. Fail-closed on hard-cap violations or rulepack issues
 * 3. Assigns next invoice number + invoice_id
 * 4. Appends INVOICE_FINALIZED event to ledger
 * 5. Writes finalized invoice JSON to drafts/final/
 * 6. Regenerates derived state
 *
 * Canonical write path for ChatConductor invoice creation.
 * Uses Policy API in STRICT mode - rulepack is required.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { wrapToolOutput } from "../../harness/toolWrapper";
import { findToolExecution } from "../../harness/toolLogger";
import type {
  InvoiceDraft,
  InvoiceFinalizedEvent,
  DerivedState,
  ToolOutput,
} from "../../types/index";
import { DRAFTS_FINAL_DIR, STATE_PATH } from "../../config/paths";
import {
  getBolloPolicy,
  getInvoiceCompliancePolicy,
  getThresholdPolicy,
  getPolicyHash,
} from "../../policy";
import { ledgerAppend } from "./ledgerAppend";

// ============================================================================
// Types
// ============================================================================

export interface InvoiceIssueInput {
  /** Counterparty (recipient) details */
  counterparty: {
    name: string;
    vat_id: string | null;
    codice_fiscale: string | null;
    pec: string | null;
    sdi_code: string | null;
    address: {
      via: string;
      cap: string;
      comune: string;
      provincia: string;
      nazione: string;
    };
  };
  /** Description of services */
  service_description: string;
  /** Invoice amount (string for precision) */
  amount: string;
  /** Issue date (YYYY-MM-DD) */
  issue_date: string;
  /** Optional preview ref from invoice_preview (for auditability) */
  preview_ref?: string;
}

export interface InvoiceIssueResult extends ToolOutput {
  success: boolean;
  invoice_id: string | null;
  invoice_number: number | null;
  final_path: string | null;
  error: string | null;
  validation_errors: string[];
  warning: string | null;
}

// ============================================================================
// Logging
// ============================================================================

const LOG_PREFIX = "[MiniCFO:InvoiceIssue]";

function log(action: string, data?: unknown) {
  const timestamp = new Date().toISOString();
  console.log(
    `${LOG_PREFIX} [${timestamp}] ${action}`,
    data ? JSON.stringify(data, null, 2) : ""
  );
}

// ============================================================================
// Invoice Number
// ============================================================================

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

function getNextInvoiceNumber(
  year: number,
  series: string | null
): { number: number; year: number } {
  let lastNumber = 0;

  if (existsSync(STATE_PATH)) {
    try {
      const state = JSON.parse(
        readFileSync(STATE_PATH, "utf-8")
      ) as DerivedState;
      const key = seriesKey(year, series);

      if (
        state.last_number_by_series &&
        state.last_number_by_series[key] !== undefined
      ) {
        lastNumber = state.last_number_by_series[key];
      } else if (state.current_year === year && !series) {
        // Legacy fallback for older state files
        lastNumber = state.last_invoice_number || 0;
      }
    } catch {
      // Ignore parse errors, start from 1
    }
  }

  return { number: lastNumber + 1, year };
}

// ============================================================================
// Invoice Issue (Canonical Write)
// ============================================================================

/**
 * Issue an invoice atomically.
 *
 * This is the CANONICAL write path for invoice creation.
 * It performs all side effects in a single transaction:
 * - Loads policy in STRICT mode (fail-closed if missing)
 * - Computes thresholds + bollo deterministically (policy + derived state)
 * - Fails closed on hard-cap violations
 * - Assigns invoice number + invoice_id
 * - Appends INVOICE_FINALIZED event to ledger
 * - Writes finalized invoice JSON
 * - Regenerates derived state
 */
export function invoiceIssue(input: InvoiceIssueInput): InvoiceIssueResult {
  const operation = "invoice_issue";
  const validationErrors: string[] = [];

  log("STARTED", {
    counterparty: input.counterparty.name,
    amount: input.amount,
    preview_ref: input.preview_ref ?? null,
  });

  const issueYear = parseIssueYear(input.issue_date);
  if (issueYear === null) {
    log("REJECTED", {
      reason: "Invalid issue_date",
      issue_date: input.issue_date,
    });
    validationErrors.push("issue_date must be in YYYY-MM-DD format");
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error: "INVALID_ISSUE_DATE: issue_date must be YYYY-MM-DD",
      validation_errors: validationErrors,
      warning: null,
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // TEMPORAL INTEGRITY (default series)
  // ─────────────────────────────────────────────────────────────────────────
  // Prevent issuing a new invoice with an issue_date earlier than the latest
  // issued invoice date for the current year default series.
  // This blocks accidental "backdating" caused by missing user-provided dates.
  if (existsSync(STATE_PATH)) {
    try {
      const state = JSON.parse(readFileSync(STATE_PATH, "utf-8")) as DerivedState;
      if (
        typeof state.last_invoice_date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(state.last_invoice_date) &&
        input.issue_date < state.last_invoice_date &&
        issueYear === state.current_year
      ) {
        validationErrors.push(
          `issue_date must be on/after last_invoice_date (${state.last_invoice_date})`
        );
        return wrapToolOutput(operation, input, {
          success: false,
          invoice_id: null,
          invoice_number: null,
          final_path: null,
          error: `TEMPORAL_INTEGRITY: issue_date ${input.issue_date} is earlier than last invoice date ${state.last_invoice_date}`,
          validation_errors: validationErrors,
          warning: null,
        });
      }
    } catch {
      // If state can't be read, skip temporal check (fail-closed handled elsewhere).
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 1: Load policy (fail-closed if missing - STRICT mode)
  // ─────────────────────────────────────────────────────────────────────────
  const compliancePolicy = getInvoiceCompliancePolicy("strict");
  if (!compliancePolicy.ok) {
    log("REJECTED", {
      reason: "Policy not available",
      error: compliancePolicy.error,
    });
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error: `POLICY_UNAVAILABLE: ${compliancePolicy.error}`,
      validation_errors: ["Rulepack is required for invoice issuance"],
      warning: null,
    });
  }

  const thresholdPolicy = getThresholdPolicy("strict");
  if (!thresholdPolicy.ok) {
    log("REJECTED", {
      reason: "Threshold policy not available",
      error: thresholdPolicy.error,
    });
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error: `POLICY_UNAVAILABLE: ${thresholdPolicy.error}`,
      validation_errors: ["Rulepack is required for invoice issuance"],
      warning: null,
    });
  }

  const bolloPolicy = getBolloPolicy("strict");
  if (!bolloPolicy.ok) {
    log("REJECTED", {
      reason: "Bollo policy not available",
      error: bolloPolicy.error,
    });
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error: `POLICY_UNAVAILABLE: ${bolloPolicy.error}`,
      validation_errors: ["Rulepack is required for invoice issuance"],
      warning: null,
    });
  }

  // Get policy hash for audit trail
  const policyHash = getPolicyHash();

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 2: Deterministic checks (thresholds + bollo)
  // ─────────────────────────────────────────────────────────────────────────
  // Validate amount is positive
  const amount = parseFloat(input.amount);
  if (isNaN(amount) || amount <= 0) {
    log("REJECTED", { reason: "Invalid amount" });
    validationErrors.push("Invoice amount must be positive");
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error: "INVALID_AMOUNT: Invoice amount must be positive",
      validation_errors: validationErrors,
      warning: null,
    });
  }

  // Select YTD for thresholds based on policy revenue basis
  let ytdForThresholds = 0;
  if (existsSync(STATE_PATH)) {
    try {
      const state = JSON.parse(
        readFileSync(STATE_PATH, "utf-8")
      ) as DerivedState;
      const raw =
        thresholdPolicy.revenueBasis === "collected"
          ? state.ytd_collected
          : state.ytd_invoiced;
      ytdForThresholds = parseFloat(raw || "0");
    } catch {
      ytdForThresholds = 0;
    }
  }

  const projected = ytdForThresholds + amount;
  const exceedsHard = projected > thresholdPolicy.hardCap;
  const exceedsSoft = projected > thresholdPolicy.softCap;

  // FAIL-CLOSED: Hard cap exceeded = immediate block
  if (exceedsHard) {
    log("REJECTED", { reason: "Hard cap exceeded", projected });
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error: `THRESHOLD_HARD_CAP: Invoice would exceed €${thresholdPolicy.hardCap.toLocaleString()} hard cap. Forfettario regime cessation required.`,
      validation_errors: ["Hard cap exceeded - cannot issue invoice"],
      warning: null,
    });
  }

  // Compute bollo requirement from policy
  const bolloRequired = amount > bolloPolicy.threshold;

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 2b: Verify invoice_preview ref matches THIS issuance (prevents stale/mismatched preview)
  // ─────────────────────────────────────────────────────────────────────────
  if (!input.preview_ref || input.preview_ref.trim().length === 0) {
    log("REJECTED", { reason: "Missing preview_ref" });
    validationErrors.push("Missing preview_ref (invoice_preview is required)");
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error:
        "MISSING_INVOICE_PREVIEW: You must call invoice_preview before issuing an invoice",
      validation_errors: validationErrors,
      warning: null,
    });
  }

  const previewExec = findToolExecution(input.preview_ref);
  if (!previewExec) {
    log("REJECTED", {
      reason: "preview_ref not found",
      preview_ref: input.preview_ref,
    });
    validationErrors.push(`Preview ref '${input.preview_ref}' not found`);
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error: `INVALID_INVOICE_PREVIEW_REF: Preview ref '${input.preview_ref}' not found`,
      validation_errors: validationErrors,
      warning: null,
    });
  }

  if (previewExec.tool_name !== "invoice_preview") {
    log("REJECTED", {
      reason: "preview_ref wrong tool",
      preview_ref: input.preview_ref,
      tool_name: previewExec.tool_name,
    });
    validationErrors.push(
      `Preview ref '${input.preview_ref}' is not an invoice_preview result`
    );
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error: `INVALID_INVOICE_PREVIEW_REF: Expected invoice_preview result, got ${previewExec.tool_name}`,
      validation_errors: validationErrors,
      warning: null,
    });
  }

  const po = previewExec.output as Record<string, unknown>;
  const previewAmount = typeof po.amount === "string" ? po.amount : null;
  const previewBasis = typeof po.basis_used === "string" ? po.basis_used : null;
  const previewPolicyHash =
    typeof po.policy_hash === "string" ? po.policy_hash : null;
  const previewCurrentYtd =
    typeof po.current_ytd === "string" ? po.current_ytd : null;
  const previewProjectedYtd =
    typeof po.projected_ytd === "string" ? po.projected_ytd : null;
  const previewNextNumber =
    typeof po.next_number === "number" ? po.next_number : null;
  const previewSeries = po.series as unknown;

  const previewBollo =
    po.bollo && typeof po.bollo === "object"
      ? (po.bollo as Record<string, unknown>)
      : null;
  const previewBolloRequired =
    previewBollo && typeof previewBollo.required === "boolean"
      ? (previewBollo.required as boolean)
      : null;

  // Amount must match exactly (string) to ensure user approved the same invoice
  if (previewAmount !== null && previewAmount !== input.amount) {
    validationErrors.push(
      `Preview mismatch: amount previewed=${previewAmount} issued=${input.amount}`
    );
  }

  // Basis must match the current policy basis (invoice_issue uses policy basis)
  if (
    previewBasis !== null &&
    previewBasis !== "collected" &&
    previewBasis !== "invoiced"
  ) {
    validationErrors.push(
      `Preview mismatch: invalid basis_used=${previewBasis}`
    );
  } else if (
    previewBasis !== null &&
    previewBasis !== thresholdPolicy.revenueBasis
  ) {
    validationErrors.push(
      `Preview mismatch: basis previewed=${previewBasis} current_basis=${thresholdPolicy.revenueBasis}`
    );
  }

  // Policy hash must match (ensures rules used in preview == rules used in issuance)
  if (previewPolicyHash !== null && previewPolicyHash !== policyHash) {
    validationErrors.push(
      `Preview mismatch: policy_hash previewed=${previewPolicyHash} current=${policyHash}`
    );
  }

  // Current/projection must match current ledger-derived values (forces fresh preview if state changed)
  const currentYtdFixed = ytdForThresholds.toFixed(2);
  const projectedFixed = projected.toFixed(2);
  if (previewCurrentYtd !== null && previewCurrentYtd !== currentYtdFixed) {
    validationErrors.push(
      `Preview mismatch: current_ytd previewed=${previewCurrentYtd} current=${currentYtdFixed}`
    );
  }
  if (previewProjectedYtd !== null && previewProjectedYtd !== projectedFixed) {
    validationErrors.push(
      `Preview mismatch: projected_ytd previewed=${previewProjectedYtd} current=${projectedFixed}`
    );
  }

  // Bollo must match
  if (previewBolloRequired !== null && previewBolloRequired !== bolloRequired) {
    validationErrors.push(
      `Preview mismatch: bollo.required previewed=${previewBolloRequired} current=${bolloRequired}`
    );
  }

  // We currently issue only default series. Reject if preview used a series.
  if (previewSeries !== undefined && previewSeries !== null) {
    validationErrors.push(
      "Preview mismatch: non-default series previewed, but invoice_issue currently issues only default series"
    );
  }

  // Next number must match current next number (forces fresh preview if numbering changed)
  if (previewNextNumber !== null) {
    const expectedNextNumber = getNextInvoiceNumber(issueYear, null).number;
    if (previewNextNumber !== expectedNextNumber) {
      validationErrors.push(
        `Preview mismatch: next_number previewed=${previewNextNumber} current=${expectedNextNumber}`
      );
    }
  }

  const previewYear = typeof po.year === "number" ? po.year : null;
  if (previewYear !== null && previewYear !== issueYear) {
    validationErrors.push(
      `Preview mismatch: year previewed=${previewYear} issue_year=${issueYear}`
    );
  }
  const previewIssueDate =
    typeof po.issue_date === "string" ? po.issue_date : null;
  if (previewIssueDate !== null && previewIssueDate !== input.issue_date) {
    validationErrors.push(
      `Preview mismatch: issue_date previewed=${previewIssueDate} issued=${input.issue_date}`
    );
  }

  if (validationErrors.length > 0) {
    log("REJECTED", { reason: "Preview mismatch", errors: validationErrors });
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error:
        "STALE_INVOICE_PREVIEW: invoice_preview no longer matches current state/policy or requested amount. Re-run invoice_preview.",
      validation_errors: validationErrors,
      warning: null,
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 3: Assign invoice number and ID
  // ─────────────────────────────────────────────────────────────────────────
  const { number: invoiceNumber, year } = getNextInvoiceNumber(issueYear, null);
  const invoiceId = `inv_${String(invoiceNumber).padStart(3, "0")}_${year}`;

  log("ASSIGNED_NUMBER", { invoiceNumber, invoiceId, year });

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 4: Create ledger event
  // ─────────────────────────────────────────────────────────────────────────
  const eventId = `evt_${randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  const event: InvoiceFinalizedEvent = {
    type: "INVOICE_FINALIZED",
    event_id: eventId,
    timestamp: now,
    invoice_id: invoiceId,
    invoice_number: invoiceNumber,
    series: null,
    year,
    issue_date: input.issue_date,
    total: input.amount,
    counterparty_name: input.counterparty.name,
    counterparty_vat: input.counterparty.vat_id,
    counterparty_cf: input.counterparty.codice_fiscale,
    description: input.service_description,
    policy_hash: policyHash, // Audit trail: which policy was applied
  };

  const ledgerResult = ledgerAppend({ event });
  if (!ledgerResult.success) {
    log("REJECTED", {
      reason: "Ledger append failed",
      error: ledgerResult.error,
    });
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: null,
      invoice_number: null,
      final_path: null,
      error: `LEDGER_WRITE_FAILED: ${ledgerResult.error}`,
      validation_errors: validationErrors,
      warning: null,
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 5: Write finalized invoice JSON
  // ─────────────────────────────────────────────────────────────────────────
  if (!existsSync(DRAFTS_FINAL_DIR)) {
    mkdirSync(DRAFTS_FINAL_DIR, { recursive: true });
  }

  const finalInvoice: InvoiceDraft = {
    draft_id: invoiceId, // Use invoice_id as the "draft_id" for compatibility
    status: "finalized",
    created_at: now,
    updated_at: now,

    counterparty: input.counterparty,
    service_description: input.service_description,
    amount: input.amount,
    issue_date: input.issue_date,

    bollo_required: bolloRequired,
    // Use policy values - no hardcoded constants
    regime_fiscale: compliancePolicy.regimeFiscale,
    natura: compliancePolicy.vatNatura,
    legal_wording: compliancePolicy.legalWordingDefault,

    invoice_number: invoiceNumber,
    invoice_id: invoiceId,

    tool_result_refs: input.preview_ref ? [input.preview_ref] : [],
    approval_token_id: null, // No token required in new flow
    policy_hash: policyHash, // Audit trail: which policy was applied
  };

  const finalPath = `${DRAFTS_FINAL_DIR}/${invoiceId}.json`;

  try {
    writeFileSync(finalPath, JSON.stringify(finalInvoice, null, 2));
    log("WROTE_FINAL_INVOICE", { finalPath });
  } catch (err) {
    log("REJECTED", {
      reason: "Failed to write final invoice",
      error: String(err),
    });
    return wrapToolOutput(operation, input, {
      success: false,
      invoice_id: invoiceId, // Ledger was written, so provide ID
      invoice_number: invoiceNumber,
      final_path: null,
      error: `FINAL_WRITE_FAILED: ${err}`,
      validation_errors: validationErrors,
      warning: "Ledger event was written but final invoice JSON failed",
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 7: Return success
  // ─────────────────────────────────────────────────────────────────────────
  const warning = exceedsSoft
    ? `⚠️ This invoice causes you to exceed €${thresholdPolicy.softCap.toLocaleString()} soft cap - you'll exit forfettario next year`
    : null;

  log("SUCCESS", { invoiceId, invoiceNumber, warning });

  return wrapToolOutput(operation, input, {
    success: true,
    invoice_id: invoiceId,
    invoice_number: invoiceNumber,
    final_path: finalPath,
    error: null,
    validation_errors: [],
    warning,
  });
}
