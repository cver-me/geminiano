/**
 * Import API Route
 *
 * Deterministic FatturaPA XML import - NO LLM needed.
 * Supports batch processing of multiple XML files.
 *
 * POST /api/import/preview - Parse XMLs and return previews
 * POST /api/import/commit - Commit approved invoices to ledger
 */

import { NextResponse } from "next/server";
import {
  parseFatturaPAContent,
  validateForfettarioInvoice,
} from "@/ingest/fatturapa";
import { importInvoice, regenerateState } from "@/ingest/ledger";

export const runtime = "nodejs";

interface ParsedPreview {
  id: string;
  fileName: string;
  success: boolean;
  error?: string;
  preview?: {
    invoice_number: string;
    year: number;
    issue_date: string;
    total: string;
    client_name: string;
    client_id: string;
    description: string;
    bollo: string;
    natura: string;
  };
  validation_warnings: string[];
  xml_content: string; // Stored for commit phase
}

interface ImportRequest {
  action: "preview" | "commit";
  files?: Array<{ name: string; content: string }>;
  approved_ids?: string[];
  previews?: ParsedPreview[]; // For commit action
}

export async function POST(req: Request) {
  try {
    const body: ImportRequest = await req.json();

    if (body.action === "preview") {
      return handlePreview(body.files || []);
    } else if (body.action === "commit") {
      return handleCommit(body.previews || [], body.approved_ids || []);
    }

    return NextResponse.json(
      { error: "Invalid action. Use 'preview' or 'commit'" },
      { status: 400 }
    );
  } catch (error) {
    console.error("[Import API] Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}

function handlePreview(
  files: Array<{ name: string; content: string }>
): NextResponse {
  const previews: ParsedPreview[] = [];

  for (const file of files) {
    const id = `preview_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    try {
      // Strip <Allegati> tags (base64 attachments) before parsing
      const cleanedXml = file.content.replace(
        /<Allegati>[\s\S]*?<\/Allegati>/gi,
        "<!-- Allegati removed -->"
      );

      const parsed = parseFatturaPAContent(cleanedXml);
      const validationWarnings = validateForfettarioInvoice(parsed);

      previews.push({
        id,
        fileName: file.name,
        success: true,
        preview: {
          invoice_number: parsed.invoiceNumber,
          year: parsed.year,
          issue_date: parsed.issueDate,
          total: `€${parsed.totalAmount}`,
          client_name: parsed.client.name,
          client_id: parsed.client.vatId || parsed.client.codiceFiscale || "N/A",
          description: parsed.description || "(No description)",
          bollo: parsed.bolloVirtuale ? `€${parsed.importoBollo || "2.00"}` : "No",
          natura: parsed.natura,
        },
        validation_warnings: validationWarnings,
        xml_content: cleanedXml, // Store for commit
      });
    } catch (error) {
      previews.push({
        id,
        fileName: file.name,
        success: false,
        error: error instanceof Error ? error.message : "Failed to parse XML",
        validation_warnings: [],
        xml_content: "",
      });
    }
  }

  return NextResponse.json({
    success: true,
    previews,
    total: files.length,
    parsed: previews.filter((p) => p.success).length,
    failed: previews.filter((p) => !p.success).length,
  });
}

function handleCommit(
  previews: ParsedPreview[],
  approvedIds: string[]
): NextResponse {
  const results: Array<{
    id: string;
    fileName: string;
    success: boolean;
    invoice_id?: string;
    error?: string;
    was_duplicate?: boolean;
  }> = [];

  // Only commit approved previews
  const toCommit = previews.filter(
    (p) => p.success && approvedIds.includes(p.id)
  );

  for (const preview of toCommit) {
    try {
      const result = importInvoice(preview.xml_content);

      if (result.success) {
        results.push({
          id: preview.id,
          fileName: preview.fileName,
          success: true,
          invoice_id: result.invoiceId || undefined,
          was_duplicate: result.was_duplicate ?? false,
        });
      } else {
        results.push({
          id: preview.id,
          fileName: preview.fileName,
          success: false,
          error: result.errors.join("; "),
        });
      }
    } catch (error) {
      results.push({
        id: preview.id,
        fileName: preview.fileName,
        success: false,
        error: error instanceof Error ? error.message : "Import failed",
      });
    }
  }

  // Regenerate state after all imports
  const state = regenerateState();

  // Count results: imported = new imports only (not duplicates)
  const successResults = results.filter((r) => r.success);
  const newlyImported = successResults.filter((r) => !r.was_duplicate).length;
  const duplicates = successResults.filter((r) => r.was_duplicate).length;
  const failed = results.filter((r) => !r.success).length;

  return NextResponse.json({
    success: true,
    results,
    imported: newlyImported,
    duplicates,
    failed,
    state: {
      ytd_invoiced: state.ytd_invoiced,
      invoices_count: state.invoices_count,
    },
  });
}

