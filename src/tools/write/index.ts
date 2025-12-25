/**
 * Write Tools
 *
 * Write operations that are exposed through AI SDK tools with needsApproval: true.
 *
 * These tools:
 * - Gate writes via needsApproval (UX gate - user confirmation)
 * - Enforce strict policy + invariants deterministically (correctness gate)
 * - Are idempotent (duplicate operations are no-ops)
 * - Log all executions for audit
 */

export { 
  ledgerAppend, 
  type LedgerAppendInput, 
  type LedgerAppendResult 
} from "./ledgerAppend";

export { 
  invoiceXmlRender, 
  type InvoiceXmlRenderInput, 
  type InvoiceXmlRenderResult 
} from "./invoiceXmlRender";

export {
  upsertProfile,
  type UpsertProfileInput,
  type UpsertProfileResult
} from "./upsertProfile";

export {
  clientUpsert,
  clientDelete,
  clientsImportCSV,
  clientsImportJSON,
  type ClientUpsertInput,
  type ClientUpsertResult,
  type ClientDeleteResult,
  type ClientsImportResult
} from "./clientOps";

export {
  voidNumber,
  type VoidNumberInput,
  type VoidNumberResult
} from "./voidNumber";

export {
  creditNoteCreate,
  type CreditNoteCreateInput,
  type CreditNoteCreateResult
} from "./creditNoteCreate";

export {
  recordTaxPayment,
  recordInpsPayment,
  type RecordTaxPaymentInput,
  type RecordInpsPaymentInput,
  type TaxPaymentResult
} from "./taxPayment";

