/**
 * Ingest Tools for AI SDK
 *
 * Parse/Preview/Commit semantics for ingesting documents.
 *
 * Architecture:
 * - Parse tools are SAFE (no approval) - return preview only
 * - Single-step import tools (import_invoice_xml, record_payment) use needsApproval
 * - Commit tools (commit_ingest) use needsApproval + validateWriteOperation (strict policy)
 *
 * Validation approach:
 * - Import tools use LENIENT policy validation (warn but allow importing existing documents)
 * - Commit tools use STRICT policy validation via validateWriteOperation
 */

import { tool } from "ai";
import { z } from "zod";
import { randomUUID } from "node:crypto";

import {
  parseFatturaPAContent,
  validateForfettarioInvoice,
  type ParsedInvoice,
} from "../ingest/fatturapa";
import { getBolloPolicy, getInvoiceCompliancePolicy } from "../policy";
import {
  importInvoice,
  recordPayment,
} from "../ingest/ledger";
import { findToolExecution } from "../harness/toolLogger";
import { validateWriteOperation } from "../validators/writeValidator";
import { wrapToolOutput } from "../harness/toolWrapper";
import { recordInpsPayment } from "../tools/write/taxPayment";

// ─────────────────────────────────────────────────────────────────────────────
// PARSE TOOLS (Safe - No Approval Required)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse Invoice XML Tool
 *
 * Parses a FatturaPA XML and returns a preview of what will be ingested.
 * This is a SAFE operation - it does not modify any state.
 */
export const parseInvoiceXmlTool = tool({
  description: `Parse a FatturaPA XML invoice and return a preview of the data.
This is a SAFE operation that does not modify any state.
Use this to preview what will be ingested before calling commit_ingest.

The tool validates:
- FatturaPA structure
- Forfettario compliance (Natura and bollo threshold from the rulepack)
- Client identification (VAT ID or Codice Fiscale)

Returns a preview object that can be used with commit_ingest.`,
  inputSchema: z.object({
    xml_content: z.string().describe("The raw FatturaPA XML content"),
  }),
  execute: async ({ xml_content }) => {
    try {
      // Parse the XML
      const parsed = parseFatturaPAContent(xml_content);

      // Validate forfettario compliance
      const validationErrors = validateForfettarioInvoice(parsed);
      const compliancePolicy = getInvoiceCompliancePolicy("lenient");
      const bolloPolicy = getBolloPolicy("lenient");

      // Build preview
      const preview = {
        invoice_number: parsed.invoiceNumber,
        year: parsed.year,
        issue_date: parsed.issueDate,
        total: parsed.totalAmount,
        taxable_amount: parsed.taxableAmount,

        client: {
          name: parsed.client.name,
          vat_id: parsed.client.vatId,
          codice_fiscale: parsed.client.codiceFiscale,
          address: `${parsed.client.address.via}, ${parsed.client.address.cap} ${parsed.client.address.comune}`,
        },

        description: parsed.description || "(No description)",

        forfettario_compliance: {
          natura: parsed.natura,
          natura_valid: parsed.natura === compliancePolicy.vatNatura,
          bollo_required:
            parseFloat(parsed.totalAmount) > bolloPolicy.threshold,
          bollo_present: parsed.bolloVirtuale,
          bollo_amount: parsed.importoBollo,
          expected_natura: compliancePolicy.vatNatura,
          bollo_threshold: bolloPolicy.threshold,
        },

        validation_errors: validationErrors,
        is_valid: validationErrors.length === 0,
      };

      // Build changes list
      const changes = [
        `Import invoice ${parsed.invoiceNumber} dated ${parsed.issueDate}`,
        `Amount: €${parsed.totalAmount}`,
        `Client: ${parsed.client.name}`,
        "Write INVOICE_FINALIZED event to ledger",
        "Update YTD revenue in derived state",
      ];

      if (validationErrors.length > 0) {
        changes.push(`⚠️ Validation warnings: ${validationErrors.length}`);
      }

      return wrapToolOutput(
        "parse_invoice_xml",
        { invoice_number: parsed.invoiceNumber },
        {
          success: true,
          preview,
          action: "INGEST_INVOICE" as const,
          changes,
          raw_parsed: parsed, // Full parsed data for commit
        }
      );
    } catch (error) {
      return wrapToolOutput(
        "parse_invoice_xml",
        {},
        {
          success: false,
          error: error instanceof Error ? error.message : String(error),
          preview: null,
          action: "INGEST_INVOICE" as const,
          changes: [],
        }
      );
    }
  },
});

/**
 * Parse Payment Tool
 *
 * Parses payment information and returns a preview.
 * This is a SAFE operation - it does not modify any state.
 */
export const parsePaymentTool = tool({
  description: `Parse payment information and return a preview of what will be recorded.
This is a SAFE operation that does not modify any state.
Use this to preview what will be recorded before calling commit_ingest.

Required: invoice_id to link the payment, amount, payment_date.`,
  inputSchema: z.object({
    invoice_id: z.string().describe("ID of the invoice being paid"),
    amount: z
      .string()
      .describe("Payment amount as decimal string (e.g., '1500.00')"),
    payment_date: z.string().describe("Payment date in YYYY-MM-DD format"),
    payment_method: z
      .string()
      .describe("Payment method (e.g., 'bonifico', 'contanti')"),
    notes: z
      .string()
      .nullable()
      .optional()
      .describe("Optional notes about the payment"),
  }),
  execute: async (input) => {
    const preview = {
      invoice_id: input.invoice_id,
      amount: input.amount,
      payment_date: input.payment_date,
      payment_method: input.payment_method,
      notes: input.notes || null,
    };

    const changes = [
      `Record payment of €${input.amount} for invoice ${input.invoice_id}`,
      `Payment date: ${input.payment_date}`,
      `Method: ${input.payment_method}`,
      "Write PAYMENT_RECEIVED event to ledger",
      "Update collected revenue in derived state",
    ];

    return wrapToolOutput(
      "parse_payment",
      { invoice_id: input.invoice_id, amount: input.amount },
      {
        success: true,
        preview,
        action: "INGEST_PAYMENT" as const,
        changes,
      }
    );
  },
});

/**
 * Parse INPS Payment Tool
 *
 * Parses INPS contribution payment information.
 * This is a SAFE operation - it does not modify any state.
 */
export const parseInpsPaymentTool = tool({
  description: `Parse INPS contribution payment information and return a preview.
This is a SAFE operation that does not modify any state.
INPS contributions are deductible from the forfettario taxable base.`,
  inputSchema: z.object({
    amount: z.string().describe("INPS payment amount as decimal string"),
    payment_date: z.string().describe("Payment date in YYYY-MM-DD format"),
    period: z.string().describe("Period covered (e.g., '2024-Q1', '2024-H1')"),
    f24_id: z.string().nullable().optional().describe("F24 payment reference"),
  }),
  execute: async (input) => {
    const preview = {
      amount: input.amount,
      payment_date: input.payment_date,
      period: input.period,
      f24_id: input.f24_id || null,
    };

    const changes = [
      `Record INPS payment of €${input.amount}`,
      `Period: ${input.period}`,
      `Payment date: ${input.payment_date}`,
      "Write INPS_PAYMENT event to ledger",
      "Update INPS YTD in derived state",
      "This amount will be deductible from taxable base",
    ];

    return wrapToolOutput(
      "parse_inps_payment",
      { amount: input.amount, period: input.period },
      {
        success: true,
        preview,
        action: "INGEST_INPS" as const,
        changes,
      }
    );
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// SINGLE-APPROVAL TOOLS (Parse + Commit in one step)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Record Payment Tool
 *
 * Records a payment for an invoice in one step.
 * REQUIRES APPROVAL - shows preview, then commits on approval.
 *
 * This is the primary tool for recording payments received.
 */
export const recordPaymentTool = tool({
  description: `Record a payment received for an invoice. This validates and commits to ledger in one step.

Use this when the user reports payments received for invoices.
First call get_state to see the list of pending invoices with their IDs and amounts.

The tool:
1. Validates the invoice exists in the ledger
2. Checks that payment doesn't exceed outstanding balance
3. Shows a preview for your approval
4. On approval, writes PAYMENT_RECEIVED to the ledger

Supports partial payments: you can record multiple payments for the same invoice.`,
  inputSchema: z.object({
    invoice_id: z
      .string()
      .describe("ID of the invoice being paid (e.g., inv_001_2025)"),
    amount: z
      .string()
      .describe("Payment amount as decimal string (e.g., '450.00')"),
    payment_date: z.string().describe("Payment date in YYYY-MM-DD format"),
    payment_method: z
      .string()
      .default("bonifico")
      .describe("Payment method (bonifico, contanti, carta, etc.)"),
    notes: z.string().nullable().optional().describe("Optional notes"),
    allow_overpayment: z
      .boolean()
      .optional()
      .describe("Allow payment exceeding outstanding (default: false)"),
  }),
  needsApproval: true, // Single approval gate
  execute: async (input) => {
    try {
      // Build preview for approval card
      const preview = {
        invoice_id: input.invoice_id,
        amount: `€${input.amount}`,
        payment_date: input.payment_date,
        payment_method: input.payment_method,
        notes: input.notes || null,
      };

      // Build changes list for approval card
      const changes = [
        `Record payment of €${input.amount} for ${input.invoice_id}`,
        `Payment date: ${input.payment_date}`,
        `Method: ${input.payment_method}`,
        "Write PAYMENT_RECEIVED event to ledger",
        "Update collected revenue in derived state",
      ];

      // On approval, record the payment
      const result = recordPayment(
        input.invoice_id,
        input.amount,
        input.payment_date,
        input.payment_method,
        input.notes || null,
        input.allow_overpayment ?? false
      );

      if (!result.success) {
        return wrapToolOutput(
          "record_payment",
          { invoice_id: input.invoice_id },
          {
            success: false,
            error: `Payment recording failed: ${result.errors.join("; ")}`,
            validation_errors: result.errors,
            preview,
            changes,
          }
        );
      }

      return wrapToolOutput(
        "record_payment",
        { invoice_id: input.invoice_id },
        {
          success: true,
          invoice_id: input.invoice_id,
          preview,
          changes,
          effects: { invalidate_status: true },
          outstanding_after: result.outstanding_after,
          message:
            result.outstanding_after === "0.00"
              ? `✓ Payment of €${input.amount} recorded - invoice ${input.invoice_id} is now PAID IN FULL`
              : `✓ Payment of €${input.amount} recorded for ${input.invoice_id} (€${result.outstanding_after} remaining)`,
        }
      );
    } catch (error) {
      return wrapToolOutput(
        "record_payment",
        {},
        {
          success: false,
          error: error instanceof Error ? error.message : String(error),
          preview: null,
          changes: [],
        }
      );
    }
  },
});

/**
 * Import Invoice XML Tool
 *
 * Parses, validates, and imports a FatturaPA XML in one step.
 * REQUIRES APPROVAL - shows preview, then commits on approval.
 *
 * Use this for EXISTING invoices (from SDI).
 * For creating NEW invoices, use invoice_issue instead.
 */
export const importInvoiceXmlTool = tool({
  description: `Import a FatturaPA XML invoice. This parses, validates, and commits to ledger in one step.

Use this for EXISTING invoices received from SDI (Sistema di Interscambio).
For creating NEW invoices from scratch, use the invoice_issue tool instead.

The tool:
1. Parses and validates the FatturaPA XML structure
2. Checks forfettario compliance (rules from the rulepack)
3. Shows a preview for your approval
4. On approval, writes to the ledger and updates state`,
  inputSchema: z.object({
    xml_content: z.string().describe("The raw FatturaPA XML content"),
  }),
  needsApproval: true, // Single approval gate
  execute: async ({ xml_content }) => {
    try {
      // 1. Parse the XML
      const parsed = parseFatturaPAContent(xml_content);

      // 2. Validate forfettario compliance
      const validationErrors = validateForfettarioInvoice(parsed);

      // 3. Build preview for approval card
      const preview = {
        invoice_number: parsed.invoiceNumber,
        year: parsed.year,
        issue_date: parsed.issueDate,
        total: `€${parsed.totalAmount}`,
        client: parsed.client.name,
        client_id: parsed.client.vatId || parsed.client.codiceFiscale || "N/A",
        description: parsed.description || "(No description)",
        bollo: parsed.bolloVirtuale
          ? `€${parsed.importoBollo || "2.00"}`
          : "No",
        natura: parsed.natura,
      };

      // Build changes list for approval card
      const changes = [
        `Import invoice #${parsed.invoiceNumber} dated ${parsed.issueDate}`,
        `Amount: €${parsed.totalAmount}`,
        `Client: ${parsed.client.name}`,
        "Write INVOICE_FINALIZED event to ledger",
        "Update YTD revenue in derived state",
      ];

      if (validationErrors.length > 0) {
        changes.push(`⚠️ Validation warnings: ${validationErrors.join(", ")}`);
      }

      // 4. On approval (handled by needsApproval), commit to ledger
      const result = importInvoice(xml_content);

      if (!result.success) {
        return wrapToolOutput(
          "import_invoice_xml",
          { invoice_number: parsed.invoiceNumber },
          {
            success: false,
            error: `Import failed: ${result.errors.join("; ")}`,
            preview,
            changes,
          }
        );
      }

      return wrapToolOutput(
        "import_invoice_xml",
        { invoice_id: result.invoiceId },
        {
          success: true,
          invoice_id: result.invoiceId,
          preview,
          changes,
          effects: { invalidate_status: true },
          validation_warnings: validationErrors,
          message: `✓ Invoice imported: ${result.invoiceId}`,
        }
      );
    } catch (error) {
      return wrapToolOutput(
        "import_invoice_xml",
        {},
        {
          success: false,
          error: error instanceof Error ? error.message : String(error),
          preview: null,
          changes: [],
        }
      );
    }
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// COMMIT TOOL (Requires Approval) - Legacy, for advanced use cases
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Commit Ingest Tool
 *
 * Commits a parsed preview to the ledger.
 * REQUIRES APPROVAL - this modifies state.
 *
 * NOTE: For invoice imports, prefer using import_invoice_xml instead.
 * This tool is kept for advanced use cases requiring separate parse/commit steps.
 */
export const commitIngestTool = tool({
  description: `Commit a parsed preview to the ledger. This is a WRITE operation that requires approval.

Before calling this tool, you MUST:
1. Call the appropriate parse tool (parse_invoice_xml, parse_payment, parse_inps_payment)
2. Present the preview to the user for approval

The preview_ref must be the _result_id from a parse tool call.`,
  inputSchema: z.object({
    action: z
      .enum(["INGEST_INVOICE", "INGEST_PAYMENT", "INGEST_INPS"])
      .describe("Type of ingest action"),
    preview_ref: z
      .string()
      .describe("_result_id from the parse tool that generated the preview"),
  }),
  needsApproval: true, // UX gate
  execute: async (input) => {
    // Find the preview in the tool log
    const previewExecution = findToolExecution(input.preview_ref);

    if (!previewExecution) {
      return wrapToolOutput("commit_ingest", input, {
        success: false,
        error: `Preview not found: ${input.preview_ref}. You must call a parse tool first.`,
        event_id: null,
      });
    }

    // Verify the action matches the preview
    const previewAction = previewExecution.output.action as string;
    if (previewAction !== input.action) {
      return wrapToolOutput("commit_ingest", input, {
        success: false,
        error: `Action mismatch: preview is for ${previewAction}, but commit is for ${input.action}`,
        event_id: null,
      });
    }

    // Validate the write operation
    const validation = validateWriteOperation(
      [input.preview_ref],
      (previewExecution.output.preview as Record<string, unknown>) || {},
      input.action
    );

    if (!validation.valid) {
      return wrapToolOutput("commit_ingest", input, {
        success: false,
        error: `Validation failed: ${validation.errors.join("; ")}`,
        validation_errors: validation.errors,
        event_id: null,
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // PERFORM THE ACTUAL COMMIT
    // ─────────────────────────────────────────────────────────────────────────

    try {
      switch (input.action) {
        case "INGEST_INVOICE": {
          // Get the raw parsed invoice from the preview
          const rawParsed = previewExecution.output.raw_parsed as ParsedInvoice;
          if (!rawParsed || !rawParsed.rawXml) {
            return wrapToolOutput("commit_ingest", input, {
              success: false,
              error: "Preview missing raw XML data",
              event_id: null,
            });
          }

          // Use the existing importInvoice function
          const result = importInvoice(rawParsed.rawXml);

          if (!result.success) {
            return wrapToolOutput("commit_ingest", input, {
              success: false,
              error: `Import failed: ${result.errors.join("; ")}`,
              event_id: null,
            });
          }

          return wrapToolOutput(
            "commit_ingest",
            { action: input.action, invoice_id: result.invoiceId },
            {
              success: true,
              event_id: result.invoiceId, // The invoice_id serves as the event reference
              invoice_id: result.invoiceId,
              action: input.action,
              preview_ref: input.preview_ref,
              validation: {
                verified_refs: validation.verifiedRefs,
                constraints_checked: validation.constraintsChecked,
              },
              message: `✓ Invoice imported: ${result.invoiceId}`,
            }
          );
        }

        case "INGEST_PAYMENT": {
          const preview = previewExecution.output.preview as {
            invoice_id: string;
            amount: string;
            payment_date: string;
            payment_method: string;
            notes: string | null;
          };

          const result = recordPayment(
            preview.invoice_id,
            preview.amount,
            preview.payment_date,
            preview.payment_method,
            preview.notes
          );

          if (!result.success) {
            return wrapToolOutput("commit_ingest", input, {
              success: false,
              error: `Payment recording failed: ${result.errors.join("; ")}`,
              event_id: null,
            });
          }

          const eventId = `pmt_${randomUUID().slice(0, 8)}`;
          return wrapToolOutput(
            "commit_ingest",
            { action: input.action, invoice_id: preview.invoice_id },
            {
              success: true,
              event_id: eventId,
              invoice_id: preview.invoice_id,
              action: input.action,
              preview_ref: input.preview_ref,
              validation: {
                verified_refs: validation.verifiedRefs,
                constraints_checked: validation.constraintsChecked,
              },
              message: `✓ Payment of €${preview.amount} recorded for ${preview.invoice_id}`,
            }
          );
        }

        case "INGEST_INPS": {
          const preview = previewExecution.output.preview as {
            amount: string;
            payment_date: string;
            period: string;
            f24_id: string | null;
          };

          // Use the canonical INPS payment recording tool
          // This handles ledger append + state regeneration via the same path as AI tools
          const inpsResult = recordInpsPayment({
            amount: preview.amount,
            payment_date: preview.payment_date,
            period: preview.period,
            f24_id: preview.f24_id,
          });

          if (!inpsResult.success) {
            return wrapToolOutput("commit_ingest", input, {
              success: false,
              error: `INPS payment recording failed: ${inpsResult.error}`,
              event_id: null,
            });
          }

          return wrapToolOutput(
            "commit_ingest",
            { action: input.action, period: preview.period },
            {
              success: true,
              event_id: inpsResult.event_id,
              action: input.action,
              preview_ref: input.preview_ref,
              validation: {
                verified_refs: validation.verifiedRefs,
                constraints_checked: validation.constraintsChecked,
              },
              message: `✓ INPS payment of €${preview.amount} for ${preview.period} recorded`,
            }
          );
        }

        default:
          return wrapToolOutput("commit_ingest", input, {
            success: false,
            error: `Unknown action: ${input.action}`,
            event_id: null,
          });
      }
    } catch (error) {
      return wrapToolOutput("commit_ingest", input, {
        success: false,
        error: `Commit failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        event_id: null,
      });
    }
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// TOOL COLLECTIONS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Safe ingest tools (parse only - no state changes)
 */
export const parseTools = {
  parse_invoice_xml: parseInvoiceXmlTool,
  parse_payment: parsePaymentTool,
  parse_inps_payment: parseInpsPaymentTool,
};

/**
 * Commit tools (require approval)
 */
export const commitTools = {
  commit_ingest: commitIngestTool,
};

/**
 * Import tools (single-approval: parse + commit in one step)
 * These are the primary tools for import mode and recording payments.
 */
export const importTools = {
  import_invoice_xml: importInvoiceXmlTool,
  record_payment: recordPaymentTool,
};

/**
 * All ingest tools
 */
export const ingestTools = {
  ...parseTools,
  ...commitTools,
  ...importTools,
};
