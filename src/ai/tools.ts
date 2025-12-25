/**
 * AI SDK Tool Definitions
 *
 * Wraps existing deterministic tools as AI SDK v6 tool() definitions.
 *
 * Per PROJECT_FORFETTARIO.md and AI SDK migration plan:
 * - All tools maintain _result_id logging via existing wrapToolOutput
 * - Tools are deterministic - same input always produces same output
 * - LLM MUST use tools for calculations, never mental math
 *
 * Per IMPLEMENTATION_PLAN.md v2:
 * - Read/compute tools are safe (no approval)
 * - Write tools use needsApproval (UX gate) + server-side validation (correctness gate)
 */

import { tool } from "ai";
import { z } from "zod";

// Import existing tool implementations
import { taxCalcForfettario } from "../tools/compute/taxCalcForfettario";
import { invoicePreview } from "../tools/compute/invoicePreview";
import { getState } from "../tools/read/getState";
import { getDashboard } from "../tools/read/getDashboard";
import { getRulepack } from "../tools/read/getRulepack";
import { getProfile } from "../tools/read/getProfile";
import { profileReadinessCheck } from "../tools/read/profileReadinessCheck";
import {
  clientsList,
  clientsSearch,
  getClient,
} from "../tools/read/getClients";
import { upsertProfile } from "../tools/write/upsertProfile";
import {
  clientUpsert,
  clientDelete,
  clientsImportCSV,
  clientsImportJSON,
} from "../tools/write/clientOps";
import { voidNumber } from "../tools/write/voidNumber";
import { creditNoteCreate } from "../tools/write/creditNoteCreate";
import { recordTaxPayment, recordInpsPayment } from "../tools/write/taxPayment";
import { inpsDue } from "../tools/compute/inpsDue";
import { taxSchedule } from "../tools/compute/taxSchedule";

// Import write tool implementations
import { invoiceIssue } from "../tools/write/invoiceIssue";

// Removed: ensureDir, ensureLedgerFile, ledgerEventExists, appendLedgerEvent,
// getNextInvoiceNumber, getLegalWording
// These functions are now in the canonical write tools (src/tools/write/)

// Import ingest tools
import {
  ingestTools,
  parseTools,
  commitTools,
  importTools,
} from "./ingestTools";

/**
 * Thresholds Check Tool
 *
 * Validates if adding a new amount would breach forfettario thresholds.
 * Threshold values are loaded from the Policy API (rulepack).
 */
/**
 * Tax Calculation Tool (Forfettario)
 *
 * Calculates substitute tax for forfettario regime.
 * Formula: Taxable Base = Revenue × Coefficient - INPS
 * Tax = Taxable Base × Rate (5% startup / 15% standard)
 */
export const taxCalcTool = tool({
  description: `Calculate substitute tax for forfettario regime.
Uses profile.json coefficient and tax rate by default.
INPS contributions are deductible from the taxable base.
Returns full breakdown: gross, coefficient, taxable base, tax, net.`,
  inputSchema: z.object({
    gross_revenue: z
      .string()
      .describe("Gross revenue to calculate tax on (as decimal string)"),
    coefficient: z
      .number()
      .optional()
      .describe("Profitability coefficient (0.40-0.86, defaults to profile)"),
    rate_type: z
      .enum(["startup", "standard"])
      .optional()
      .describe("Tax rate type (defaults to profile)"),
    inps_paid: z
      .string()
      .describe("INPS contributions paid (deductible, as decimal string)"),
  }),
  execute: async (input) => {
    const result = taxCalcForfettario(input);
    return result;
  },
});

/**
 * Invoice Preview Tool
 *
 * Single preflight tool for invoice creation:
 * - Thresholds impact (policy-driven)
 * - Bollo requirement (policy-driven)
 * - Next invoice number preview (read-only)
 */
export const invoicePreviewTool = tool({
  description: `Preview issuing an invoice with the current policy and ledger state.
Computes thresholds impact and bollo requirement from the rulepack, and shows the next invoice number.
Use this before calling invoice_issue.`,
  inputSchema: z.object({
    amount: z
      .string()
      .describe("Invoice amount as decimal string (e.g., '1500.00')"),
    issue_date: z
      .string()
      .describe(
        "Issue date (YYYY-MM-DD). Used to determine the numbering year."
      ),
    series: z
      .string()
      .nullable()
      .optional()
      .describe("Series prefix (optional, null for default series)"),
    basis: z
      .enum(["invoiced", "collected"])
      .optional()
      .describe("Revenue basis override (defaults to rulepack policy)"),
  }),
  execute: async (input) => {
    const result = invoicePreview(input);
    return result;
  },
});

/**
 * Get State Tool
 *
 * Returns the current derived state from state.json.
 * Includes YTD revenue, invoice count, pending payments, etc.
 */
export const getStateTool = tool({
  description: `Get the current derived state (YTD revenue, invoice counts, pending payments).
State is derived from the ledger and reflects the current financial position.`,
  inputSchema: z.object({}),
  execute: async () => {
    const result = getState();
    return result;
  },
});

/**
 * Get Dashboard Tool
 *
 * Returns the human-readable dashboard markdown.
 */
export const getDashboardTool = tool({
  description: `Get the human-readable dashboard summary.
Shows revenue status, pending payments, threshold warnings, and recent activity.`,
  inputSchema: z.object({}),
  execute: async () => {
    const result = getDashboard();
    return result;
  },
});

/**
 * Get Rulepack Tool
 *
 * Returns the forfettario rulepack with freshness information.
 * The rulepack is the single source of truth for compliance rules.
 */
export const getRulepackTool = tool({
  description: `Get the forfettario rulepack (compliance rules and thresholds).
Includes freshness check to warn if rules may be outdated.
Use this to inspect policy values (thresholds, bollo rules, tax rates, etc.).`,
  inputSchema: z.object({}),
  execute: async () => {
    const result = getRulepack();
    return result;
  },
});

/**
 * INPS Due Calculator Tool
 *
 * Calculates INPS contributions due based on scheme.
 */
export const inpsDueTool = tool({
  description: `Calculate INPS contributions due for the year.
Shows breakdown of contributions, deadlines, and amounts paid vs remaining.`,
  inputSchema: z.object({
    year: z
      .number()
      .optional()
      .describe("Year to calculate for (default: current year)"),
    scheme: z
      .literal("gestione_separata")
      .optional()
      .describe("Only gestione_separata is supported"),
    revenue: z
      .string()
      .optional()
      .describe("Override revenue (default: from state)"),
  }),
  execute: async (input) => {
    const result = inpsDue(input);
    return result;
  },
});

/**
 * Tax Schedule Tool
 *
 * Shows complete tax payment schedule with deadlines.
 */
export const taxScheduleTool = tool({
  description: `Get the complete tax payment schedule for the year.
Shows imposta sostitutiva and INPS deadlines, amounts due, and what's been paid.
Useful for planning tax payments and understanding obligations.`,
  inputSchema: z.object({
    year: z
      .number()
      .optional()
      .describe(
        "Payment year (anno di versamento): includes saldo for year-1 and acconti for year"
      ),
    prior_year_tax: z
      .string()
      .optional()
      .describe("Prior year substitute tax due (used for storico acconti)"),
    prior_year_acconti_paid: z
      .string()
      .optional()
      .describe("Acconti already paid for the prior year (used for saldo)"),
  }),
  execute: async (input) => {
    const result = taxSchedule(input);
    return result;
  },
});

/**
 * Get Profile Tool
 *
 * Returns the current profile with validation status.
 */
export const getProfileTool = tool({
  description: `Get the current user profile (Partita IVA, ATECO, coefficient, tax settings, etc.).
Returns profile data with validation errors if any fields are missing or invalid.
Use profile_readiness_check for a more detailed checklist.`,
  inputSchema: z.object({}),
  execute: async () => {
    const result = getProfile();
    return result;
  },
});

/**
 * Profile Readiness Check Tool
 *
 * Returns a detailed checklist of profile completeness.
 */
export const profileReadinessCheckTool = tool({
  description: `Check if the user profile is complete and ready to use.
Returns a detailed checklist with status for each required field.
Provides actionable fixes for missing or invalid fields.
Use this to guide the user through profile setup.`,
  inputSchema: z.object({}),
  execute: async () => {
    const result = profileReadinessCheck();
    return result;
  },
});

/**
 * Upsert Profile Tool
 *
 * Creates or updates the user profile.
 * REQUIRES APPROVAL - this is a configuration change.
 */
export const upsertProfileTool = tool({
  description: `Create or update user profile. This is a WRITE operation that requires approval.
You can update individual fields (merge mode) or replace the entire profile.
Even partial profiles are saved - use profile_readiness_check to see what's missing.

Common fields:
- partita_iva: 11-digit VAT number
- codice_fiscale: 16-character fiscal code
- ateco_code: Activity code (XX.XX.XX format)
- coefficient: Profitability coefficient (0.40-0.86)
- regime: 'forfettario' or 'ordinario'
- tax_rate_type: 'startup' (5%) or 'standard' (15%)
- inps_scheme: 'gestione_separata' (only supported scheme)
- pec: PEC email address
- codice_destinatario: SDI code (7 chars, often '0000000')
- indirizzo: { via, cap, comune, provincia, nazione }`,
  inputSchema: z.object({
    partita_iva: z.string().optional().describe("11-digit Partita IVA"),
    codice_fiscale: z.string().optional().describe("16-char Codice Fiscale"),
    denominazione: z.string().optional().describe("Business/professional name"),
    nome: z.string().optional().describe("First name"),
    cognome: z.string().optional().describe("Last name"),
    ateco_code: z.string().optional().describe("ATECO code (XX.XX.XX)"),
    coefficient: z
      .number()
      .optional()
      .describe("Profitability coefficient (0-1)"),
    regime: z
      .enum(["forfettario", "ordinario"])
      .optional()
      .describe("Tax regime"),
    tax_rate_type: z
      .enum(["startup", "standard"])
      .optional()
      .describe("Tax rate type"),
    activity_start_year: z
      .number()
      .optional()
      .describe("Year activity started"),
    revenue_basis: z
      .enum(["collected", "invoiced"])
      .optional()
      .describe("Revenue basis for thresholds"),
    pec: z.string().optional().describe("PEC email address"),
    codice_destinatario: z.string().optional().describe("SDI code (7 chars)"),
    inps_scheme: z
      .literal("gestione_separata")
      .optional()
      .describe(
        "INPS contribution scheme (only gestione_separata is supported)"
      ),
    indirizzo: z
      .object({
        via: z.string().optional(),
        cap: z.string().optional(),
        comune: z.string().optional(),
        provincia: z.string().optional(),
        nazione: z.string().optional(),
      })
      .optional()
      .describe("Address"),
    replace: z
      .boolean()
      .optional()
      .describe("If true, replace entire profile instead of merging"),
  }),
  needsApproval: true,
  execute: async (input) => {
    const { replace, ...profileFields } = input;
    const result = upsertProfile({
      profile: profileFields as any,
      replace: replace ?? false,
    });
    return { ...result, effects: { invalidate_profile: true } };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// CLIENT TOOLS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Clients List Tool
 *
 * Lists all clients with pagination.
 */
export const clientsListTool = tool({
  description: `List all clients in the database with pagination.
Returns clients sorted by creation date (newest first).`,
  inputSchema: z.object({
    offset: z
      .number()
      .optional()
      .describe("Number of clients to skip (default 0)"),
    limit: z.number().optional().describe("Max clients to return (default 50)"),
  }),
  execute: async (input) => {
    const result = clientsList(input.offset ?? 0, input.limit ?? 50);
    return result;
  },
});

/**
 * Clients Search Tool
 *
 * Search clients by name, VAT ID, or codice fiscale.
 */
export const clientsSearchTool = tool({
  description: `Search clients by name, VAT ID, or codice fiscale (partial match).
Use this to find existing clients before creating invoices.
Returns matching clients sorted by relevance.`,
  inputSchema: z.object({
    query: z
      .string()
      .describe("Search query (name, VAT ID, or codice fiscale)"),
    limit: z.number().optional().describe("Max results to return (default 10)"),
  }),
  execute: async (input) => {
    const result = clientsSearch(input.query, input.limit ?? 10);
    return result;
  },
});

/**
 * Get Client Tool
 *
 * Get a single client by ID.
 */
export const getClientTool = tool({
  description: `Get a single client by their ID.
Use clients_search first to find the client ID.`,
  inputSchema: z.object({
    client_id: z.string().describe("Client ID (e.g., client_001)"),
  }),
  execute: async (input) => {
    const result = getClient(input.client_id);
    return result;
  },
});

/**
 * Client Upsert Tool
 *
 * Create or update a client.
 * REQUIRES APPROVAL.
 */
export const clientUpsertTool = tool({
  description: `Create or update a client. This is a WRITE operation that requires approval.
If a client with the same VAT ID or name exists, it will be updated.
Otherwise, a new client will be created.`,
  inputSchema: z.object({
    name: z.string().describe("Client name (required)"),
    vat_id: z
      .string()
      .nullable()
      .optional()
      .describe("Partita IVA (11 digits)"),
    codice_fiscale: z
      .string()
      .nullable()
      .optional()
      .describe("Codice Fiscale (16 chars)"),
    pec: z.string().nullable().optional().describe("PEC email"),
    sdi_code: z.string().optional().describe("SDI code (default 0000000)"),
    address: z
      .object({
        via: z.string().optional(),
        cap: z.string().optional(),
        comune: z.string().optional(),
        provincia: z.string().optional(),
        nazione: z.string().optional(),
      })
      .optional()
      .describe("Client address"),
    contact_email: z.string().nullable().optional().describe("Contact email"),
    notes: z.string().nullable().optional().describe("Notes"),
  }),
  needsApproval: true,
  execute: async (input) => {
    const result = clientUpsert(input);
    return result;
  },
});

/**
 * Client Delete Tool
 *
 * Delete a client by ID.
 * REQUIRES APPROVAL.
 */
export const clientDeleteTool = tool({
  description: `Delete a client from the database. This is a WRITE operation that requires approval.
Warning: This action cannot be undone.`,
  inputSchema: z.object({
    client_id: z.string().describe("Client ID to delete"),
  }),
  needsApproval: true,
  execute: async (input) => {
    const result = clientDelete(input.client_id);
    return result;
  },
});

/**
 * Clients Import CSV Tool
 *
 * Import clients from CSV content.
 * REQUIRES APPROVAL.
 */
export const clientsImportCSVTool = tool({
  description: `Import clients from CSV data. This is a WRITE operation that requires approval.
Expected columns: name, vat_id/partita_iva, codice_fiscale, pec, sdi_code, via, cap, comune, provincia, nazione, email, notes.
Existing clients (matched by VAT ID or name) will be updated.`,
  inputSchema: z.object({
    csv_content: z.string().describe("CSV content with header row"),
  }),
  needsApproval: true,
  execute: async (input) => {
    const result = clientsImportCSV(input.csv_content);
    return result;
  },
});

/**
 * Clients Import JSON Tool
 *
 * Import clients from JSON array.
 * REQUIRES APPROVAL.
 */
export const clientsImportJSONTool = tool({
  description: `Import clients from JSON array. This is a WRITE operation that requires approval.
Each object should have: name (required), vat_id, codice_fiscale, pec, sdi_code, address, contact_email, notes.
Existing clients (matched by VAT ID or name) will be updated.`,
  inputSchema: z.object({
    json_content: z.string().describe("JSON array of client objects"),
  }),
  needsApproval: true,
  execute: async (input) => {
    const result = clientsImportJSON(input.json_content);
    return result;
  },
});

/**
 * Void Number Tool
 *
 * Records a voided invoice number in the ledger.
 * REQUIRES APPROVAL.
 */
export const voidNumberTool = tool({
  description: `Record a voided invoice number. This is a WRITE operation that requires approval.
Use this when an invoice number needs to be skipped (printing error, canceled before SDI, etc.).
Invoice numbers must be contiguous within (year, series) - any gaps must have VOIDED_NUMBER events.`,
  inputSchema: z.object({
    number: z.number().describe("Invoice number to void"),
    year: z.number().describe("Invoice year"),
    series: z
      .string()
      .nullable()
      .optional()
      .describe("Invoice series (null for default)"),
    reason: z.string().describe("Reason for voiding this number"),
  }),
  needsApproval: true,
  execute: async (input) => {
    const result = voidNumber({
      number: input.number,
      year: input.year,
      series: input.series ?? null,
      reason: input.reason,
    });
    return { ...result, effects: { invalidate_status: true } };
  },
});

/**
 * Credit Note Create Tool
 *
 * Creates a credit note (TD04) linked to an existing invoice.
 * REQUIRES APPROVAL.
 */
export const creditNoteCreateTool = tool({
  description: `Create a credit note (nota di credito TD04) for an existing invoice. This is a WRITE operation that requires approval.
Credit notes reduce the amount owed on an invoice (e.g., for returns, discounts, errors).
They use a separate "NC" series by default and reference the original invoice.`,
  inputSchema: z.object({
    linked_invoice_id: z
      .string()
      .describe("Original invoice ID to credit (e.g., inv_001_2024)"),
    amount: z
      .string()
      .describe("Credit amount as decimal string (e.g., '500.00')"),
    reason: z.string().describe("Reason for the credit note"),
    issue_date: z.string().describe("Issue date in YYYY-MM-DD format"),
    series: z
      .string()
      .nullable()
      .optional()
      .describe("Series for credit note (default: 'NC')"),
  }),
  needsApproval: true,
  execute: async (input) => {
    const result = creditNoteCreate({
      linked_invoice_id: input.linked_invoice_id,
      amount: input.amount,
      reason: input.reason,
      issue_date: input.issue_date,
      series: input.series ?? null,
    });
    return { ...result, effects: { invalidate_status: true } };
  },
});

/**
 * Record Tax Payment Tool
 *
 * Records a substitute tax payment.
 * REQUIRES APPROVAL.
 */
export const recordTaxPaymentTool = tool({
  description: `Record a substitute tax payment (imposta sostitutiva). This is a WRITE operation that requires approval.
Use this to record acconto or saldo payments for forfettario substitute tax.`,
  inputSchema: z.object({
    amount: z.string().describe("Payment amount as decimal string"),
    payment_date: z.string().describe("Payment date in YYYY-MM-DD format"),
    tax_year: z.number().describe("Tax year the payment applies to"),
    payment_type: z.enum(["acconto", "saldo"]).describe("Type of payment"),
    f24_id: z.string().nullable().optional().describe("F24 reference number"),
    notes: z.string().nullable().optional().describe("Optional notes"),
  }),
  needsApproval: true,
  execute: async (input) => {
    const result = recordTaxPayment({
      amount: input.amount,
      payment_date: input.payment_date,
      tax_year: input.tax_year,
      payment_type: input.payment_type,
      f24_id: input.f24_id ?? null,
      notes: input.notes ?? null,
    });
    return { ...result, effects: { invalidate_status: true } };
  },
});

/**
 * Record INPS Payment Tool
 *
 * Records an INPS contribution payment.
 * REQUIRES APPROVAL.
 */
export const recordInpsPaymentTool = tool({
  description: `Record an INPS contribution payment. This is a WRITE operation that requires approval.
Use this to record quarterly contributions or acconto/saldo payments.`,
  inputSchema: z.object({
    amount: z.string().describe("Payment amount as decimal string"),
    payment_date: z.string().describe("Payment date in YYYY-MM-DD format"),
    period: z
      .string()
      .describe(
        "Period covered (e.g., '2024-Q1', '2024-acconto', '2024-saldo')"
      ),
    f24_id: z.string().nullable().optional().describe("F24 reference number"),
    notes: z.string().nullable().optional().describe("Optional notes"),
  }),
  needsApproval: true,
  execute: async (input) => {
    const result = recordInpsPayment({
      amount: input.amount,
      payment_date: input.payment_date,
      period: input.period,
      f24_id: input.f24_id ?? null,
      notes: input.notes ?? null,
    });
    return { ...result, effects: { invalidate_status: true } };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// WRITE TOOLS (needsApproval = UX gate, validator = correctness gate)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Counterparty schema for invoice creation
 */
const CounterpartySchema = z.object({
  name: z.string().describe("Business or person name"),
  vat_id: z.string().nullable().describe("Partita IVA (null for individuals)"),
  codice_fiscale: z.string().describe("Codice Fiscale"),
  address: z
    .object({
      via: z.string(),
      cap: z.string(),
      comune: z.string(),
      provincia: z.string(),
      nazione: z.string().default("IT"),
    })
    .describe("Full address"),
  pec: z.string().nullable().describe("PEC email (null if not available)"),
  codice_destinatario: z.string().default("0000000").describe("SDI code"),
});

/**
 * Invoice Issue Tool
 *
 * Issues an invoice atomically - no draft, single approval.
 * REQUIRES APPROVAL - this is a permanent state change.
 *
 * This is the CANONICAL write path for invoice creation.
 */
export const invoiceIssueTool = tool({
  description: `Issue an invoice atomically. This is a WRITE operation that requires approval.

Before calling this tool, you MUST:
1. Call invoice_preview to show thresholds + bollo + next number

This tool performs the entire invoice issuance in ONE step:
- Recomputes thresholds + bollo deterministically (policy + derived state)
- Fails closed on hard cap violations or missing rulepack
- Assigns the next invoice number
- Writes INVOICE_FINALIZED event to ledger
- Stores the finalized invoice JSON
- Regenerates derived state

This action CANNOT be undone - the invoice number is consumed.`,
  inputSchema: z.object({
    counterparty: CounterpartySchema.describe("Invoice recipient details"),
    service_description: z
      .string()
      .describe("Description of services rendered"),
    amount: z
      .string()
      .describe("Invoice amount as decimal string (e.g., '1500.00')"),
    issue_date: z.string().describe("Invoice date in YYYY-MM-DD format"),
    preview_ref: z
      .string()
      .describe("_result_id from invoice_preview used for this issuance"),
  }),
  needsApproval: true, // UX gate (human-in-the-loop)
  execute: async (input) => {
    // Call the canonical deterministic write tool
    const result = invoiceIssue({
      counterparty: {
        ...input.counterparty,
        sdi_code: input.counterparty.codice_destinatario || "0000000",
      },
      service_description: input.service_description,
      amount: input.amount,
      issue_date: input.issue_date,
      preview_ref: input.preview_ref,
    });

    return { ...result, effects: { invalidate_status: true } };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// TOOL COLLECTIONS
// ─────────────────────────────────────────────────────────────────────────────

// NOTE: ledger_append is intentionally NOT exposed as an agent tool.
// All ledger writes must go through domain-specific tools (invoice_issue,
// record_payment, record_tax_payment, record_inps_payment, void_number, etc.)
// that enforce proper validation. The underlying ledgerAppend() function
// in src/tools/write/ledgerAppend.ts is used internally by these tools.

/**
 * Safe tools (read and compute) - no approval needed
 */
export const safeTools = {
  tax_calc_forfettario: taxCalcTool,
  invoice_preview: invoicePreviewTool,
  get_state: getStateTool,
  get_dashboard: getDashboardTool,
  get_rulepack: getRulepackTool,
  get_profile: getProfileTool,
  profile_readiness_check: profileReadinessCheckTool,
  clients_list: clientsListTool,
  clients_search: clientsSearchTool,
  get_client: getClientTool,
  inps_due: inpsDueTool,
  tax_schedule: taxScheduleTool,
};

/**
 * Write tools - require approval (needsApproval: true)
 *
 * Note: ledger_append is NOT exposed here. All writes must go through
 * domain-specific tools that enforce proper validation.
 */
export const writeTools = {
  invoice_issue: invoiceIssueTool,
  upsert_profile: upsertProfileTool,
  client_upsert: clientUpsertTool,
  client_delete: clientDeleteTool,
  clients_import_csv: clientsImportCSVTool,
  clients_import_json: clientsImportJSONTool,
  void_number: voidNumberTool,
  credit_note_create: creditNoteCreateTool,
  record_tax_payment: recordTaxPaymentTool,
  record_inps_payment: recordInpsPaymentTool,
};

/**
 * All tools for ChatConductor agent (single orchestration path)
 *
 * Includes:
 * - Safe tools (read/compute) - no approval needed
 * - Write tools - needsApproval: true (UX gate) + deterministic validation (correctness gate)
 * - Ingest tools (parse = safe, commit = needsApproval)
 *
 * Compliance boundary: every write tool is fail-closed and deterministic.
 * Policy is enforced in strict mode inside write tools, not by an LLM verifier.
 */
export const conductorTools = {
  ...safeTools,
  ...writeTools,
  ...ingestTools,
};

// Re-export ingest tools for direct access
export { ingestTools, parseTools, commitTools, importTools };
