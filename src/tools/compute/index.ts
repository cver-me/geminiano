/**
 * Compute Tools
 *
 * Deterministic calculation tools that the LLM MUST use
 * instead of doing mental math. Per PROJECT_FORFETTARIO.md §5.2:
 * "If it affects money, compliance, or produces irreversible outputs → tool, not prompt"
 *
 * All compute tools:
 * - Are deterministic (same input → same output)
 * - Have no side effects (read-only operations)
 * - Return _result_id for traceability and verification
 * - Log executions to decisions.ndjson
 */

export { invoicePreview, type InvoicePreviewInput } from "./invoicePreview";
export { taxCalcForfettario, type TaxCalcInput } from "./taxCalcForfettario";
export { inpsDue, type InpsDueInput, type InpsDueResult } from "./inpsDue";
export {
  taxSchedule,
  type TaxScheduleInput,
  type TaxScheduleResult,
} from "./taxSchedule";
