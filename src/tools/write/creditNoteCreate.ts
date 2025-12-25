/**
 * Credit Note Create Tool
 *
 * Creates a credit note (TD04) linked to an existing invoice.
 *
 * Per FatturaPA spec:
 * - Document type TD04 for credit notes
 * - Must reference original invoice via DatiFattureCollegate
 * - Uses same or separate numbering series (configurable)
 *
 * Credit note defaults loaded from Policy API in STRICT mode.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type {
  CreditNoteIssuedEvent,
  DerivedState,
  ToolOutput,
  InvoiceSummary,
} from "../../types/index";
import { STATE_PATH, DRAFTS_FINAL_DIR } from "../../config/paths";
import { getInvoiceCompliancePolicy, getPolicyHash } from "../../policy";
import { ledgerAppend } from "./ledgerAppend";

// ============================================================================
// Credit Note Defaults (from Policy API)
// ============================================================================

interface CreditNoteDefaults {
  documentType: string;
  defaultSeries: string;
  regimeFiscale: string;
  natura: string;
  policyHash: string;
}

function loadCreditNoteDefaults():
  | { ok: true; defaults: CreditNoteDefaults }
  | { ok: false; error: string } {
  // Use strict mode for write operations
  const policy = getInvoiceCompliancePolicy("strict");
  if (!policy.ok) {
    return { ok: false, error: policy.error };
  }

  return {
    ok: true,
    defaults: {
      documentType: "TD04", // FatturaPA spec for credit notes
      defaultSeries: "NC", // Common convention for credit notes
      regimeFiscale: policy.regimeFiscale,
      natura: policy.vatNatura,
      policyHash: getPolicyHash(),
    },
  };
}

export interface CreditNoteCreateInput {
  /** Original invoice ID to credit */
  linked_invoice_id: string;
  /** Credit note amount (should not exceed original invoice outstanding) */
  amount: string;
  /** Reason for credit note */
  reason: string;
  /** Issue date (YYYY-MM-DD) */
  issue_date: string;
  /** Series for credit note (defaults to "NC") */
  series?: string | null;
}

export interface CreditNoteCreateResult extends ToolOutput {
  success: boolean;
  credit_note_id: string | null;
  credit_note_number: number | null;
  series: string | null;
  year: number | null;
  linked_invoice_id: string;
  amount: string;
  error: string | null;
  validation_errors: string[];
}

/**
 * Generate series key for per-series lookup
 */
function seriesKey(year: number, series: string | null): string {
  return `${year}::${series ?? "default"}`;
}

/**
 * Get the next credit note number for a series
 */
function getNextCreditNoteNumber(year: number, series: string): number {
  if (!existsSync(STATE_PATH)) return 1;

  try {
    const state = JSON.parse(readFileSync(STATE_PATH, "utf-8")) as DerivedState;
    const key = seriesKey(year, series);
    const lastNumber = state.last_number_by_series?.[key] ?? 0;
    return lastNumber + 1;
  } catch {
    return 1;
  }
}

/**
 * Find invoice in the state
 */
function findInvoice(invoiceId: string): InvoiceSummary | null {
  if (!existsSync(STATE_PATH)) return null;

  try {
    const state = JSON.parse(readFileSync(STATE_PATH, "utf-8")) as DerivedState;
    return (
      state.invoices_index?.find((inv) => inv.invoice_id === invoiceId) || null
    );
  } catch {
    return null;
  }
}

/**
 * Create a credit note linked to an existing invoice
 */
export function creditNoteCreate(
  input: CreditNoteCreateInput
): CreditNoteCreateResult {
  const operation = "credit_note_create";
  const validationErrors: string[] = [];

  // Load policy (strict mode for write operations)
  const policyResult = loadCreditNoteDefaults();
  if (!policyResult.ok) {
    return wrapToolOutput(operation, input, {
      success: false,
      credit_note_id: null,
      credit_note_number: null,
      series: null,
      year: null,
      linked_invoice_id: input.linked_invoice_id,
      amount: input.amount,
      error: `POLICY_UNAVAILABLE: ${policyResult.error}`,
      validation_errors: ["Rulepack is required for credit note creation"],
    });
  }

  const defaults = policyResult.defaults;
  const series = input.series ?? defaults.defaultSeries;

  // Find the original invoice
  const originalInvoice = findInvoice(input.linked_invoice_id);
  if (!originalInvoice) {
    return wrapToolOutput(operation, input, {
      success: false,
      credit_note_id: null,
      credit_note_number: null,
      series: null,
      year: null,
      linked_invoice_id: input.linked_invoice_id,
      amount: input.amount,
      error: `Original invoice not found: ${input.linked_invoice_id}`,
      validation_errors: [],
    });
  }

  // Validate amount
  const creditAmount = new Decimal(input.amount);
  const invoiceTotal = new Decimal(originalInvoice.total);
  const amountPaid = new Decimal(originalInvoice.amount_paid);
  const outstanding = invoiceTotal.minus(amountPaid);

  if (creditAmount.isNegative() || creditAmount.isZero()) {
    validationErrors.push("Credit note amount must be positive");
  }

  if (creditAmount.greaterThan(invoiceTotal)) {
    validationErrors.push(
      `Credit amount (€${creditAmount}) exceeds invoice total (€${invoiceTotal})`
    );
  }

  // Warn if crediting more than outstanding (but allow it - could be refunding)
  if (creditAmount.greaterThan(outstanding)) {
    // This is allowed - it means there might be a refund due
  }

  // Validate reason
  if (!input.reason || input.reason.trim().length === 0) {
    validationErrors.push("Reason is required for credit note");
  }

  // Validate date
  if (!input.issue_date || !/^\d{4}-\d{2}-\d{2}$/.test(input.issue_date)) {
    validationErrors.push("Issue date must be in YYYY-MM-DD format");
  }

  if (validationErrors.length > 0) {
    return wrapToolOutput(operation, input, {
      success: false,
      credit_note_id: null,
      credit_note_number: null,
      series: null,
      year: null,
      linked_invoice_id: input.linked_invoice_id,
      amount: input.amount,
      error: validationErrors.join("; "),
      validation_errors: validationErrors,
    });
  }

  // Generate credit note number and ID
  const year = new Date(input.issue_date).getFullYear();
  const creditNoteNumber = getNextCreditNoteNumber(year, series);
  const creditNoteId = `cn_${String(creditNoteNumber).padStart(
    3,
    "0"
  )}_${series}_${year}`;

  // Create ledger event
  const eventId = `evt_${randomUUID().slice(0, 8)}`;
  const timestamp = new Date().toISOString();

  const eventData: Omit<
    CreditNoteIssuedEvent,
    "type" | "event_id" | "timestamp"
  > = {
    credit_note_id: creditNoteId,
    credit_note_number: creditNoteNumber,
    series,
    year,
    issue_date: input.issue_date,
    total: creditAmount.toFixed(2),
    linked_invoice_id: input.linked_invoice_id,
    counterparty_name: originalInvoice.counterparty,
    counterparty_vat: null, // Will be filled from original invoice if available
    counterparty_cf: null,
    reason: input.reason.trim(),
  };

  const event: CreditNoteIssuedEvent = {
    type: "CREDIT_NOTE_ISSUED",
    event_id: eventId,
    timestamp,
    ...eventData,
  };

  const ledgerResult = ledgerAppend({ event });
  if (!ledgerResult.success) {
    return wrapToolOutput(operation, input, {
      success: false,
      credit_note_id: null,
      credit_note_number: null,
      series: null,
      year: null,
      linked_invoice_id: input.linked_invoice_id,
      amount: input.amount,
      error: `Failed to create credit note: ${ledgerResult.error}`,
      validation_errors: [],
    });
  }

  try {
    // Save credit note draft for XML rendering (using policy values)
    const creditNoteDraft = {
      draft_id: creditNoteId,
      status: "finalized",
      document_type: defaults.documentType,
      created_at: timestamp,
      updated_at: timestamp,
      credit_note_id: creditNoteId,
      credit_note_number: creditNoteNumber,
      series,
      year,
      issue_date: input.issue_date,
      total: creditAmount.toFixed(2),
      linked_invoice_id: input.linked_invoice_id,
      linked_invoice_number: originalInvoice.invoice_number,
      linked_invoice_date: originalInvoice.issue_date,
      counterparty_name: originalInvoice.counterparty,
      reason: input.reason.trim(),
      regime_fiscale: defaults.regimeFiscale,
      natura: defaults.natura,
      policy_hash: defaults.policyHash, // Audit trail
    };

    if (!existsSync(DRAFTS_FINAL_DIR)) {
      mkdirSync(DRAFTS_FINAL_DIR, { recursive: true });
    }
    writeFileSync(
      `${DRAFTS_FINAL_DIR}/${creditNoteId}.json`,
      JSON.stringify(creditNoteDraft, null, 2)
    );

    return wrapToolOutput(operation, input, {
      success: true,
      credit_note_id: creditNoteId,
      credit_note_number: creditNoteNumber,
      series,
      year,
      linked_invoice_id: input.linked_invoice_id,
      amount: creditAmount.toFixed(2),
      error: null,
      validation_errors: [],
    });
  } catch (error) {
    return wrapToolOutput(operation, input, {
      success: false,
      // Ledger event is already written, so return IDs even if draft write failed.
      credit_note_id: creditNoteId,
      credit_note_number: creditNoteNumber,
      series: null,
      year: null,
      linked_invoice_id: input.linked_invoice_id,
      amount: input.amount,
      error: `Failed to create credit note: ${
        error instanceof Error ? error.message : String(error)
      }`,
      validation_errors: [],
    });
  }
}
