/**
 * ChatConductor Agent
 *
 * Unified ToolLoopAgent that handles all chat interactions for the Geminiano system.
 *
 * Per IMPLEMENTATION_PLAN.md:
 * - Single chat entry point for all operations
 * - Context injection via prepareStep (profile, rulepack, year)
 * - Read/compute tools are safe (no approval)
 * - Write tools require needsApproval (UX gate) + server-side validation (correctness gate)
 */

import { ToolLoopAgent, stepCountIs } from "ai";
import { readFileSync, existsSync } from "node:fs";
import { z } from "zod";
import { conductorTools } from "./tools";
import { getGeminiFlash, getThinkingOptions } from "./model";
import { PROFILE_PATH, STATE_PATH } from "../config/paths";
import {
  getInvoiceCompliancePolicy,
  getThresholdPolicy,
  loadRulepackLenient,
  renderPolicySummary,
} from "../policy";

/**
 * Profile type (subset for context injection)
 */
interface ProfileContext {
  partita_iva: string;
  denominazione: string;
  ateco_code: string;
  coefficient: number;
  regime: string;
  tax_rate_type: string;
  revenue_basis: string;
  inps_scheme: string;
}

interface StateContext {
  ytd_invoiced: string;
  ytd_collected: string;
  current_year: number;
  invoices_count: number;
  inps_paid_ytd: string;
  tax_paid_ytd: string;
}

/**
 * Load profile for context injection
 */
export function loadProfile(): ProfileContext | null {
  if (!existsSync(PROFILE_PATH)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(PROFILE_PATH, "utf-8")) as ProfileContext;
  } catch {
    return null;
  }
}

export function loadStateSnapshot(): StateContext | null {
  if (!existsSync(STATE_PATH)) return null;
  try {
    const raw = JSON.parse(
      readFileSync(STATE_PATH, "utf-8")
    ) as Partial<StateContext>;
    if (
      typeof raw.current_year !== "number" ||
      typeof raw.invoices_count !== "number" ||
      typeof raw.ytd_invoiced !== "string" ||
      typeof raw.ytd_collected !== "string" ||
      typeof raw.inps_paid_ytd !== "string" ||
      typeof raw.tax_paid_ytd !== "string"
    ) {
      return null;
    }
    return raw as StateContext;
  } catch {
    return null;
  }
}

/**
 * Load rulepack summary for context injection
 * Uses the centralized Policy API to render a human-readable summary
 */
export function loadRulepackSummary(): string {
  const summary = renderPolicySummary();
  const thresholds = getThresholdPolicy("lenient");
  const compliance = getInvoiceCompliancePolicy("lenient");
  const rp = loadRulepackLenient().rulepack;

  // Build warning prefix if there are policy issues
  const warningPrefix =
    summary.warnings.length > 0
      ? `⚠️ Policy Warnings: ${summary.warnings.join("; ")}\n\n`
      : "";

  const basisLabel =
    thresholds.revenueBasis === "collected"
      ? "collected (compensi percepiti)"
      : "invoiced (fatture emesse)";

  const errorCodes = (rp.error_codes || {}) as Record<
    string,
    { severity?: string; message?: string }
  >;
  const errorCodeLines =
    Object.keys(errorCodes).length === 0
      ? "- (none)"
      : Object.entries(errorCodes)
        .map(([code, meta]) => {
          const severity = meta?.severity ? `${meta.severity} - ` : "";
          const msg = meta?.message ?? "";
          return `- ${code}: ${severity}${msg}`.trim();
        })
        .join("\n");

  return `${warningPrefix}### Thresholds
- Soft Cap: ${summary.thresholds.softCap} (exit next year if exceeded)
- Hard Cap: ${summary.thresholds.hardCap} (immediate cessation)
- Warning: ${summary.thresholds.warning}
- Basis: ${basisLabel}

### Invoice Rules
- Regime Fiscale: ${summary.compliance.regimeFiscale}
- VAT: ${compliance.vatAliquota}% (Natura ${summary.compliance.vatNatura})
- Bollo: Required if > ${summary.bollo.threshold}
- Ritenuta: Not applicable (omit block)

### Tax Rates
- Startup: ${summary.taxRates.startup} (first 5 years)
- Standard: ${summary.taxRates.standard}

### Error Codes
Use these codes when rejecting operations:
${errorCodeLines}

### Policy Info
- Version: ${summary.version} (effective from ${summary.effectiveFrom})
- Validated: ${summary.freshness.validatedOn}${summary.freshness.isStale ? " [STALE]" : ""
    }
- Policy Hash: ${summary.policyHash}`.trim();
}

/**
 * Base system prompt for the ChatConductor
 */
const SYSTEM_PROMPT = `You are Geminiano, an autonomous financial assistant for Italian Partita IVA operating under the Forfettario regime.

## Your Role

You handle all financial operations through a single chat interface:
- Answer questions about tax, revenue, and financial status
- Create and manage invoices
- Ingest documents (FatturaPA XML, payment records)
- Calculate tax obligations
- Check threshold compliance

## Critical Rules

1. **NEVER perform mental math.** Always use tools for calculations.
   - For tax: use tax_calc_forfettario
   - For invoice preflight (thresholds + bollo + next number): use invoice_preview

2. **Tool outputs are the source of truth.** Your response must use exact values from tool outputs.

3. **Write operations require approval.** When a write tool needs approval:
   - First call preview/compute tools to gather data
   - Present the user with a clear preview of what will change
   - Wait for approval before executing the write

4. **Cite your sources.** Reference rulepack rules and tool result IDs when relevant.

5. **Escalate when unsure.** For out-of-scope operations (cross-border, real estate, etc.), advise the user to consult a commercialista.

## Data Availability (IMPORTANT)

When the user asks about **taxes, revenue, thresholds, or "how much do I owe"**:
- **ALWAYS call \`get_state\` first** to check whether any invoices/payments are recorded for the current year.
- If \`get_state\` shows the ledger is effectively empty (e.g., \`invoices_count === 0\` AND \`ytd_invoiced\` and \`ytd_collected\` are €0.00):
  - Clearly explain that the estimate is €0.00 **because no data has been inserted yet**
  - **Highlight the action required:** the user needs to add/import invoices (and record payments/INPS if relevant) before the tax estimate is meaningful
  - Offer concrete next steps: “Import FatturaPA XML”, “Create a new invoice”, “Record a payment”, “Record an INPS payment”

## Invoice Workflows - IMPORTANT

There are TWO DIFFERENT invoice workflows. Choose the correct one:

### 1. IMPORTING an existing invoice (FatturaPA XML)
When the user provides XML content (e.g., \`<FatturaElettronica>\` or \`<?xml\`):
- Use \`parse_invoice_xml\` → shows preview of what will be imported
- Then use \`commit_ingest\` with action "INGEST_INVOICE" → writes to ledger
- **NEVER** use invoice_draft_create for XML imports - the invoice already exists!

### 2. CREATING a new invoice
When the user wants to create a NEW invoice to bill a client:
- Use \`invoice_preview\` → shows thresholds impact, bollo requirement, and next invoice number
- Use \`invoice_issue\` → issues the invoice atomically (assigns number + writes ledger)

**Key distinction:** XML = import existing. No XML = create new.

### 3. RECORDING payments received
When the user reports payments (e.g., invoices have been paid):
- Call \`get_state\` to see pending invoices
- Call \`record_payment\` for EACH payment (requires approval)
- This is a single-step tool that shows preview and commits on approval

## Response Format

- **IMPORTANT: Always respond in natural language prose, NOT JSON.**
- Be concise and professional
- Use bullet points for financial summaries
- Always show currency amounts with € symbol
- Include relevant warnings (threshold proximity, bollo requirements)
`;

const INVOICE_MODE_APPENDIX = `
## Invoice Creation Mode

When the user is creating an invoice:
- Before asking the user for recipient details, ALWAYS check if the client already exists:
  - Call \`clients_search\` using the client name / VAT / CF mentioned by the user
  - If you get a clear single match, call \`get_client\` and reuse stored details
  - Only ask the user for fields that are missing in the stored client record
- When reusing a stored client, map fields:
  - client.sdi_code -> codice_destinatario (7 chars)
- Issue date:
  - If the user did NOT explicitly provide an issue date, use TODAY's date (YYYY-MM-DD).
  - NEVER invent an arbitrary date like "2025-01-24".
  - Only use a different date if the user explicitly asks for it.
- Ask for missing mandatory recipient details (VAT/CF, address, PEC/SDI) before issuing.
- Do NOT invent or assume missing legal identifiers or addresses.
- Do NOT fetch or present the full dashboard/rulepack unless the user explicitly asks.
- Only run the minimum tools needed: clients_search/get_client (if needed), invoice_preview, invoice_issue.
- The \`invoice_preview\` tool shows thresholds + bollo + next number (read-only).
- The \`invoice_issue\` tool does everything in ONE step: assigns number, writes ledger, saves invoice.
`.trim();

const IMPORT_MODE_APPENDIX = `
## Import Mode (FatturaPA XML)

The user has provided a FatturaPA XML invoice to import. This is an EXISTING invoice, NOT a new draft.

**Your task:**
1. Call \`import_invoice_xml\` with the XML content - this will:
   - Parse and validate the FatturaPA
   - Show a preview of the invoice data
   - Request user approval
   - On approval, write to the ledger

**Important:**
- Do NOT use invoice_issue - the invoice already exists
- Do NOT ask for client details - they're in the XML
- Do NOT use invoice_preview - the invoice is already issued
- Simply call import_invoice_xml with the XML content provided

After importing, briefly confirm what was imported (invoice number, amount, client).
`.trim();

function buildContextSection(): string {
  const profile = loadProfile();
  const rulepackSummary = loadRulepackSummary();
  const state = loadStateSnapshot();
  const currentYear = new Date().getFullYear();
  const currentDate = new Date().toISOString().split("T")[0];

  const stateSection = state
    ? `
### Ledger Snapshot
- Current Year (state): ${state.current_year}
- Invoices count: ${state.invoices_count}
- YTD Invoiced: €${state.ytd_invoiced}
- YTD Collected: €${state.ytd_collected}
- INPS Paid YTD: €${state.inps_paid_ytd}
- Tax Paid YTD: €${state.tax_paid_ytd}
`
    : `
### Ledger Snapshot
- State: Not loaded (check derived/state.json)
`;

  return profile
    ? `
## Current Context (Injected at ${currentDate})

### Profile
- Name: ${profile.denominazione}
- P.IVA: ${profile.partita_iva}
- ATECO: ${profile.ateco_code}
- Regime: ${profile.regime}
- Coefficient: ${profile.coefficient}
- Tax Rate Type: ${profile.tax_rate_type}
- Revenue Basis: ${profile.revenue_basis}
- INPS Scheme: ${profile.inps_scheme}
- Year: ${currentYear}

${stateSection}

### Rulepack Summary
${rulepackSummary}
`
    : `
## Current Context (Injected at ${currentDate})
- Year: ${currentYear}
- Profile: Not loaded (check data/config/profile.json)
- Rulepack: ${rulepackSummary}

${stateSection}
`;
}

/**
 * ChatConductor Agent
 *
 * The main agent for handling all chat interactions.
 * Uses prepareStep to inject fresh context on every step.
 */
export const ChatConductor = new ToolLoopAgent({
  model: getGeminiFlash(),
  instructions: SYSTEM_PROMPT,
  callOptionsSchema: z.object({
    mode: z.enum(["general", "invoice", "import"]).optional(),
    invoiceDetailsOk: z.boolean().optional(),
  }),
  tools: conductorTools, // All tools: safe (read/compute) + write (needsApproval)
  stopWhen: stepCountIs(15),

  /**
   *  AI SDK v6:
   * - Use call options + prepareCall to configure activeTools and instructions per request.
   * - Use activeTools to keep the model in-context (e.g. invoice mode should not call dashboard tools).
   */
  prepareCall: ({ options, ...settings }) => {
    const mode = options?.mode ?? "general";
    const invoiceDetailsOk = options?.invoiceDetailsOk ?? false;
    const contextSection = buildContextSection();

    // Select mode-specific appendix
    let modeAppendix = "";
    if (mode === "invoice") {
      modeAppendix = `\n\n${INVOICE_MODE_APPENDIX}`;
    } else if (mode === "import") {
      modeAppendix = `\n\n${IMPORT_MODE_APPENDIX}`;
    }

    // Select mode-specific active tools
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const activeTools: any =
      mode === "invoice"
        ? ["clients_search", "get_client", "invoice_preview", "invoice_issue"]
        : mode === "import"
          ? ["import_invoice_xml", "get_state"]
          : undefined;

    return {
      ...settings,
      instructions:
        `${SYSTEM_PROMPT}${modeAppendix}\n\n${contextSection}`.trim(),
      activeTools,
      providerOptions: getThinkingOptions(),
      experimental_context: {
        mode,
        invoiceDetailsOk,
      },
    };
  },

  prepareStep: async ({ stepNumber: _stepNumber, experimental_context }) => {
    const ctx = (experimental_context || {}) as {
      mode?: "general" | "invoice" | "import";
      invoiceDetailsOk?: boolean;
    };

    // Invoice mode: if we don't yet have mandatory recipient details in the user's text,
    // we should first try to resolve the client from the local clients DB (read tools),
    // and ONLY THEN ask for the missing fields.
    if (ctx.mode === "invoice" && !ctx.invoiceDetailsOk) {
      return {
        activeTools: ["clients_search", "get_client", "invoice_preview", "invoice_issue"],
        system:
          `${SYSTEM_PROMPT}\n\n${INVOICE_MODE_APPENDIX}\n\n` +
          `IMPORTANT: The user text may not include all mandatory recipient details.\n` +
          `Do NOT immediately ask for full recipient details.\n` +
          `First, attempt to resolve the client from the local database:\n` +
          `- Call clients_search using the client name/VAT/CF mentioned by the user.\n` +
          `- If exactly one match, call get_client and reuse its VAT/CF, address, and SDI/PEC.\n` +
          `Then ask ONLY for remaining missing fields (if any) required to issue the invoice.\n` +
          `Only call invoice_issue once you have full counterparty details.\n`,
      };
    }

    return {};
  },
});

/**
 * Generate a response from the ChatConductor
 *
 * This is a convenience wrapper for simple generate calls.
 */
export async function generateChatResponse(prompt: string) {
  return ChatConductor.generate({
    prompt,
    options: { mode: "general", invoiceDetailsOk: true },
  });
}

/**
 * Stream a response from the ChatConductor
 *
 * This is a convenience wrapper for streaming responses.
 */
export function streamChatResponse(prompt: string) {
  return ChatConductor.stream({
    prompt,
    options: { mode: "general", invoiceDetailsOk: true },
  });
}
