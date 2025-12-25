/**
 * Type definitions for the Geminiano Forfettario system
 * All monetary values use Decimal from decimal.js
 */

// ============================================================================
// Client/Counterparty
// ============================================================================

export interface Client {
  id: string;
  name: string;
  vat_id: string | null;
  codice_fiscale: string | null;
  pec: string | null;
  sdi_code: string;
  address: {
    via: string;
    cap: string;
    comune: string;
    provincia: string;
    nazione: string;
  };
  contact_email: string | null;
  notes: string | null;
  created_at: string;
}

export interface ClientsDatabase {
  clients: Client[];
}

// ============================================================================
// Profile Configuration
// ============================================================================

export interface Profile {
  /** Italian VAT number (Partita IVA) - 11 digits */
  partita_iva: string;
  /** Fiscal code (Codice Fiscale) - 16 characters */
  codice_fiscale: string;
  /** Business name */
  denominazione: string;
  /** Legal representative name */
  nome: string;
  cognome: string;
  /** ATECO code (activity classification) */
  ateco_code: string;
  /** Profitability coefficient based on ATECO (0.40-0.86) */
  coefficient: number;
  /** Current tax regime */
  regime: "forfettario" | "ordinario";
  /** Substitute tax rate: reduced 5% for "nuova attività" (stored as "startup") or standard 15% */
  tax_rate_type: "startup" | "standard";
  /** Year activity started (used to determine eligibility window for reduced 5%) */
  activity_start_year: number;
  /** Revenue basis for threshold calculations */
  revenue_basis: "collected" | "invoiced";
  /** PEC email address (optional) */
  pec?: string | null;
  /** SDI code (usually '0000000' for PEC) */
  codice_destinatario: string;
  /** Address */
  indirizzo: {
    via: string;
    cap: string;
    comune: string;
    provincia: string;
    nazione: string;
  };
  /** INPS scheme */
  inps_scheme: "gestione_separata";
}

// ============================================================================
// Ledger Events (Append-Only Journal)
// ============================================================================

export type LedgerEvent =
  | InvoiceFinalizedEvent
  | CreditNoteIssuedEvent
  | PaymentReceivedEvent
  | VoidedNumberEvent
  | InpsPaymentEvent
  | TaxPaymentEvent;

export interface InvoiceFinalizedEvent {
  type: "INVOICE_FINALIZED";
  event_id: string;
  timestamp: string;
  invoice_id: string;
  invoice_number: number;
  series: string | null;
  year: number;
  issue_date: string;
  total: string; // Decimal as string for serialization
  counterparty_name: string;
  counterparty_vat: string | null;
  counterparty_cf: string | null;
  description: string;
  policy_hash?: string; // Hash of the policy used when issuing this invoice
}

export interface PaymentReceivedEvent {
  type: "PAYMENT_RECEIVED";
  event_id: string;
  timestamp: string;
  payment_date: string;
  amount: string; // Decimal as string
  invoice_id: string;
  payment_method: string;
  notes: string | null;
}

export interface VoidedNumberEvent {
  type: "VOIDED_NUMBER";
  event_id: string;
  timestamp: string;
  number: number;
  year: number;
  series: string | null;
  reason: string;
}

export interface InpsPaymentEvent {
  type: "INPS_PAYMENT";
  event_id: string;
  timestamp: string;
  payment_date: string;
  amount: string; // Decimal as string
  period: string; // e.g., "2024-Q1"
  f24_id: string | null;
}

export interface TaxPaymentEvent {
  type: "TAX_PAYMENT";
  event_id: string;
  timestamp: string;
  payment_date: string;
  amount: string; // Decimal as string
  tax_year: number;
  payment_type: "acconto" | "saldo";
  f24_id: string | null;
}

export interface CreditNoteIssuedEvent {
  type: "CREDIT_NOTE_ISSUED";
  event_id: string;
  timestamp: string;
  credit_note_id: string;
  credit_note_number: number;
  series: string | null; // Usually "NC" for credit notes
  year: number;
  issue_date: string;
  total: string; // Decimal as string (negative conceptually)
  linked_invoice_id: string; // Original invoice being credited
  counterparty_name: string;
  counterparty_vat: string | null;
  counterparty_cf: string | null;
  reason: string;
}

// ============================================================================
// Derived State (Generated from Ledger)
// ============================================================================

export interface DerivedState {
  // Revenue tracking (both bases)
  ytd_invoiced: string; // Decimal as string
  ytd_collected: string; // Decimal as string
  current_year: number;

  // Invoice tracking (legacy - for backward compatibility)
  last_invoice_number: number;
  last_invoice_date: string | null;
  invoices_count: number;

  // Invoice tracking (per-series) - key format: "${year}::${series ?? 'default'}"
  last_number_by_series: Record<string, number>;

  // Invoice index - summary of all invoices for status tracking
  invoices_index: InvoiceSummary[];

  // Pending payments
  pending_payments: PendingPayment[];
  total_pending: string; // Decimal as string

  // Tax tracking
  inps_paid_ytd: string;
  tax_paid_ytd: string;

  // Metadata
  state_generated_at: string;
  ledger_hash: string;
  ledger_event_count: number;
}

export interface InvoiceSummary {
  invoice_id: string;
  invoice_number: number;
  series: string | null;
  year: number;
  issue_date: string;
  total: string;
  amount_paid: string;
  amount_outstanding: string;
  counterparty: string;
  status: "paid" | "partial" | "unpaid" | "voided";
  document_type: "TD01" | "TD04"; // Invoice or Credit Note
  linked_invoice_id: string | null; // For credit notes
}

export interface PendingPayment {
  invoice_id: string;
  invoice_number: number;
  counterparty: string;
  total: string;
  amount_paid: string;
  amount_pending: string;
  days_overdue: number;
  issue_date: string;
}

// ============================================================================
// Tool Outputs
// ============================================================================

/** Base interface for all tool outputs - includes result_id for verification */
export interface ToolOutput {
  _result_id: string;
  /**
   * Side-effect metadata for UI cache invalidation.
   * Best-effort: tools should set these when they mutate server state.
   */
  effects?: {
    invalidate_status?: boolean;
    invalidate_profile?: boolean;
  };
}

export interface ThresholdsCheckResult extends ToolOutput {
  soft_cap_ok: boolean;
  hard_cap_ok: boolean;
  projected_ytd: string; // Decimal as string
  current_ytd: string;
  new_amount: string;
  basis_used: "invoiced" | "collected";
  warnings: string[];
  thresholds: {
    soft_cap: number;
    hard_cap: number;
    warning_threshold: number;
  };
}

export interface BolloCheckResult extends ToolOutput {
  /** Echoed invoice total used for the check */
  invoice_total: string;
  /** Threshold above which bollo becomes required (from Policy) */
  threshold: number;
  required: boolean;
  bollo_virtuale: "SI" | null;
  importo_bollo: string | null;
  reason: string;
  xml_node: { DatiBollo: { BolloVirtuale: "SI"; ImportoBollo: string } } | null;
}

export interface TaxCalcResult extends ToolOutput {
  // Input echo
  gross_revenue: string;
  coefficient: number;
  tax_rate: number;
  inps_paid: string;

  // Calculation breakdown
  taxable_base_before_inps: string; // revenue * coefficient
  inps_deductible: string;
  taxable_base: string; // after INPS deduction
  substitute_tax: string;

  // Net result
  net_after_tax: string;
  effective_tax_rate: string; // As percentage string
}

export interface InvoiceNumberPreviewResult extends ToolOutput {
  next_number: number;
  year: number;
  series: string | null;
  format_preview: string; // e.g., "35/2024"
  note: string;
}

export interface InvoicePreviewResult extends ToolOutput {
  amount: string;
  issue_date: string;
  basis_used: "invoiced" | "collected";
  current_ytd: string;
  projected_ytd: string;
  thresholds: {
    soft_cap: number;
    hard_cap: number;
    warning_threshold: number;
  };
  soft_cap_ok: boolean;
  hard_cap_ok: boolean;
  remaining_to_soft_cap: string;
  remaining_to_hard_cap: string;
  bollo: {
    threshold: number;
    required: boolean;
    importo_bollo: string | null;
  };
  next_number: number;
  year: number;
  series: string | null;
  format_preview: string;
  policy_hash: string;
  using_fallback: boolean;
  warnings: string[];
}

export interface RulespackFreshnessResult extends ToolOutput {
  fresh: boolean;
  validated_on: string;
  age_days: number;
  max_age_days: number;
  sources_checked: string[];
  warning: string | null;
}

export interface RatesGetResult extends ToolOutput {
  year: number;
  scheme: string;
  rate: number;
  rate_percentage: string;
  source: string;
  effective_from: string;
}

// ============================================================================
// Proposals and Tokens
// ============================================================================

export type ActionType =
  | "DRAFT_INVOICE"
  | "CALCULATE_TAX"
  | "CHECK_STATUS"
  | "RECORD_PAYMENT"
  | "VOID_NUMBER";

export interface Proposal {
  action_type: ActionType;
  payload: Record<string, unknown>;
  tool_result_refs: string[];
  created_at: string;
}

export interface InvoiceDraftPayload {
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
  service_description: string;
  amount: string; // Decimal as string
  issue_date: string;
  bollo_required: boolean;
  projected_ytd: string;
  soft_cap_ok: boolean;
  hard_cap_ok: boolean;
}

export interface ApprovalToken {
  token_id: string;
  proposal_hash: string;
  allowed_operations: string[];
  target_draft_id: string | null;
  expires_at: string;
  nonce: string;
  user_acknowledgements: string[];
  constraints_checked: string[];
  tool_result_refs: string[];
}

// ============================================================================
// Decision Types (for approval flows)
// ============================================================================

export type ControllerDecision = ApproveDecision | RejectDecision;

export interface ApproveDecision {
  status: "APPROVE";
  approval_token: ApprovalToken;
}

export interface RejectDecision {
  status: "REJECT";
  error_codes: string[];
  required_fixes: string[];
  required_acknowledgements: string[];
  message?: string;
}

// ============================================================================
// Auditor Output
// ============================================================================

export type AuditStatus = "CLEAN" | "DRIFT_DETECTED" | "LOG_INCOMPLETE";

export interface AuditResult {
  audit_status: AuditStatus;
  checks_passed: string[];
  checks_failed: string[];
  issues: string[];
  audited_at: string;
}

// ============================================================================
// Tool Execution Log
// ============================================================================

export interface ToolExecution {
  result_id: string;
  tool_name: string;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  output_hash: string;
  timestamp: string;
}

// ============================================================================
// Invoice Draft
// ============================================================================

export type DraftStatus = "pending" | "approved" | "finalized" | "rejected";

export interface InvoiceDraft {
  draft_id: string;
  status: DraftStatus;
  created_at: string;
  updated_at: string;

  // Content
  counterparty: InvoiceDraftPayload["counterparty"];
  service_description: string;
  amount: string;
  issue_date: string;

  // Compliance (values from policy - not hardcoded)
  bollo_required: boolean;
  regime_fiscale: string;
  natura: string;
  legal_wording: string;

  // Assigned on finalization
  invoice_number: number | null;
  invoice_id: string | null;

  // Audit trail
  tool_result_refs: string[];
  approval_token_id: string | null;
  policy_hash?: string; // Hash of the policy used when issuing this invoice
}

// ============================================================================
// Error Codes (from rulepack)
// ============================================================================

export type ErrorCode =
  | "THRESHOLD_HARD_CAP"
  | "THRESHOLD_SOFT_CAP"
  | "MISSING_BOLLO"
  | "WRONG_REGIME_FISCALE"
  | "WRONG_NATURA"
  | "WRONG_ALIQUOTA"
  | "RITENUTA_PRESENT"
  | "MISSING_LEGAL_WORDING"
  | "SEQUENCE_GAP"
  | "MATH_DIVERGENCE"
  | "DEDUCTION_ATTEMPTED"
  | "OUT_OF_SCOPE"
  | "AMBIGUOUS_SERVICE"
  | "TEMPORAL_INTEGRITY"
  | "ILLEGAL_SUBMISSION";
