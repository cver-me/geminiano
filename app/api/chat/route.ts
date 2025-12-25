/**
 * Chat API Route
 *
 * Unified chat endpoint using ToolLoopAgent (AI SDK v6).
 *
 * Per IMPLEMENTATION_PLAN.md v2:
 * - Uses createAgentUIStreamResponse for streaming
 * - Tools with needsApproval will pause for user approval
 * - Tool outputs are streamed to UI for approval cards
 * - State is regenerated from ledger before each request
 *
 * Mode Detection:
 * - XML import: Deterministic regex (structural check)
 * - User intent: LLM classification via generateObject (semantic understanding)
 */

import { createAgentUIStreamResponse, generateText, Output } from "ai";
import type { UIMessage } from "ai";
import { z } from "zod";
import { ChatConductor } from "@/ai/agent";
import { getGeminiFlash, getThinkingOptions } from "@/ai/model";
import { regenerateState } from "@/ingest/ledger";

export const runtime = "nodejs";

// ─────────────────────────────────────────────────────────────────────────────
// LOGGING
// ─────────────────────────────────────────────────────────────────────────────
const LOG_PREFIX = "[MiniCFO:Chat]";

function log(action: string, data?: unknown) {
  const timestamp = new Date().toISOString();
  console.log(
    `${LOG_PREFIX} [${timestamp}] ${action}`,
    data ? JSON.stringify(data, null, 2) : ""
  );
}

interface ChatRequest {
  messages: UIMessage[];
}

function extractAllText(messages: UIMessage[], maxChars = 2000): string {
  const chunks: string[] = [];
  for (const m of messages) {
    for (const p of m.parts || []) {
      if (
        p &&
        typeof (p as { type?: unknown }).type === "string" &&
        (p as { type: string }).type === "text"
      ) {
        const t = (p as { text?: unknown }).text;
        if (typeof t === "string") chunks.push(t);
      }
    }
  }
  const joined = chunks.join(" ").slice(0, maxChars);
  return joined;
}

function extractLastUserText(messages: UIMessage[]): string {
  const lastUserMessage = messages.filter((m) => m.role === "user").pop();
  if (!lastUserMessage) return "";
  const texts: string[] = [];
  for (const p of lastUserMessage.parts || []) {
    if (
      p &&
      typeof (p as { type?: unknown }).type === "string" &&
      (p as { type: string }).type === "text"
    ) {
      const t = (p as { text?: unknown }).text;
      if (typeof t === "string") texts.push(t);
    }
  }
  return texts.join(" ");
}

function invoiceDetailsProvided(messages: UIMessage[]): boolean {
  const recent = messages.slice(-12);
  const text = extractAllText(recent, 4000);
  // IMPORTANT: do not log this text; it may contain PII.
  const vat = /\b\d{11}\b/.test(text);
  const cf = /\b[A-Z0-9]{16}\b/i.test(text);
  const cap = /\b\d{5}\b/.test(text);
  const emailOrPec = /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/i.test(text);
  // SDI "codice destinatario" is 7 alphanumeric chars (often "0000000")
  const sdi = /\b[A-Z0-9]{7}\b/i.test(text);
  const hasId = vat || cf;
  const hasDelivery = emailOrPec || sdi;
  return hasId && cap && hasDelivery;
}

// ─────────────────────────────────────────────────────────────────────────────
// LLM-BASED INTENT CLASSIFICATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Schema for intent classification using generateObject.
 * Uses LLM to understand semantic meaning of user messages.
 */
const intentSchema = z.object({
  reasoning: z.string().describe("Brief reasoning for the classification"),
  mode: z.enum(["general", "invoice_draft", "payment"]),
  confidence: z.number().min(0).max(1),
});

type IntentClassification = z.infer<typeof intentSchema>;

/**
 * Classify user intent using LLM (generateObject).
 * This replaces fragile regex heuristics with semantic understanding.
 */
async function classifyIntent(
  userMessage: string,
  abortSignal?: AbortSignal
): Promise<IntentClassification> {
  try {
    const { output } = await generateText({
      model: getGeminiFlash(),
      providerOptions: getThinkingOptions(),
      abortSignal,
      output: Output.object({ schema: intentSchema }),
      prompt: `Classify this user message from an Italian accounting assistant (Geminiano).

User message: "${userMessage}"

Categories:
- invoice_draft: User wants to CREATE a new invoice (bozza, draft, nuova fattura, emettere fattura)
- payment: User is reporting PAYMENTS received for existing invoices (pagato, incassato, bonifico ricevuto, saldato)
- general: Questions, dashboard, thresholds, tax calculations, reports, anything else

Important distinctions:
- "fattura" alone doesn't mean invoice_draft - context matters
- "le fatture sono state pagate" = payment (talking about received payments)
- "voglio fare una fattura" = invoice_draft (creating new invoice)
- Questions about invoices (quanto ho fatturato?) = general`,
    });
    return output;
  } catch (error) {
    log("INTENT_CLASSIFICATION_ERROR", { error: String(error) });
    // Fallback to general mode on error
    return {
      reasoning: "Classification error, defaulting to general",
      mode: "general",
      confidence: 0,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// DETERMINISTIC XML DETECTION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Detect FatturaPA XML content - deterministic structural check.
 * This is NOT a semantic check, so regex is appropriate here.
 */
function containsFatturaXml(text: string): boolean {
  return /<FatturaElettronica|<p:FatturaElettronica|<FatturaElettronicaBody/i.test(
    text
  );
}

/**
 * Check if recent conversation has active invoice creation tools.
 * This provides continuity for multi-turn invoice creation sessions.
 */
function hasActiveInvoiceTools(messages: UIMessage[]): boolean {
  const recent = messages.slice(-6);
  return recent.some((m) =>
    (m.parts || []).some((p) => {
      const type = (p as { type?: unknown }).type;
      return (
        typeof type === "string" &&
        (type === "tool-invoice_issue" || type === "tool-invoice_preview")
      );
    })
  );
}

export async function POST(req: Request) {
  const requestId = `req_${Date.now().toString(36)}`;
  log("REQUEST_RECEIVED", { requestId });

  // @ai-sdk/google defaults to GOOGLE_GENERATIVE_AI_API_KEY.
  // Fail fast with a clear error rather than crashing the module import.
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return new Response(
      JSON.stringify({
        error: "Missing GOOGLE_GENERATIVE_AI_API_KEY (set it in .env.local)",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  const { messages }: ChatRequest = await req.json();

  // Extract last user message text for classification
  const lastUserText = extractLastUserText(messages);
  const lastUserTextLen = lastUserText.length;

  // ─────────────────────────────────────────────────────────────────────────
  // HYBRID MODE DETECTION
  // ─────────────────────────────────────────────────────────────────────────

  let mode: "general" | "invoice" | "import" = "general";
  let classificationReasoning = "";

  // STEP 1: Deterministic XML detection (fast, no LLM needed)
  // Check recent messages for XML content (not just last message)
  const recentText = extractAllText(messages.slice(-4), 10000);
  const isXmlImport = containsFatturaXml(recentText);

  if (isXmlImport) {
    mode = "import";
    classificationReasoning = "XML FatturaPA content detected (deterministic)";
  } else {
    // STEP 2: Check for active invoice drafting session (tool continuity)
    const hasInvoiceToolsActive = hasActiveInvoiceTools(messages);

    if (hasInvoiceToolsActive) {
      // Continue invoice mode if tools are active (don't re-classify mid-session)
      mode = "invoice";
      classificationReasoning = "Continuing active invoice drafting session";
    } else if (lastUserText.trim().length > 0) {
      // STEP 3: LLM classification for semantic intent understanding
      log("CLASSIFYING_INTENT", { requestId, textLen: lastUserTextLen });
      const classification = await classifyIntent(lastUserText, req.signal);
      classificationReasoning = classification.reasoning;

      log("INTENT_CLASSIFIED", {
        requestId,
        mode: classification.mode,
        confidence: classification.confidence,
        reasoning: classification.reasoning,
      });

      // Map classification to agent mode
      if (classification.mode === "invoice_draft") {
        mode = "invoice";
      } else {
        // Both "payment" and "general" use general mode
        // Payment recording is handled by general mode tools
        mode = "general";
      }
    }
  }

  // Check if invoice details are provided (for invoice mode)
  const invoiceDetailsOk =
    mode === "invoice" ? invoiceDetailsProvided(messages) : false;

  log("USER_MESSAGE_META", {
    requestId,
    messageCount: messages.length,
    lastUserTextLen,
    mode,
    classificationReasoning,
    invoiceDetailsOk,
  });

  // Regenerate state from ledger before handling request
  // This ensures dashboard, state.json, and derived data are fresh
  log("REGENERATING_STATE", { requestId });
  const state = regenerateState();
  log("STATE_REGENERATED", {
    requestId,
    ytd_invoiced: state.ytd_invoiced,
    ytd_collected: state.ytd_collected,
    invoices_count: state.invoices_count,
  });

  log("STARTING_AGENT", { requestId, agent: "ChatConductor", mode });

  // Type cast needed due to complex tool type inference
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return createAgentUIStreamResponse({
    agent: ChatConductor as any,
    uiMessages: messages,
    abortSignal: req.signal,
    options: {
      mode,
      invoiceDetailsOk,
    },
    // Tool outputs are streamed for approval UI
    // No sendSources to avoid hiding tool parts needed for approval cards
  });
}

/**
 * Health check endpoint
 */
export async function GET() {
  return new Response(
    JSON.stringify({
      status: "ok",
      service: "geminiano-chat",
      version: "3.0.0",
      pipeline: "agent",
    }),
    { headers: { "Content-Type": "application/json" } }
  );
}
