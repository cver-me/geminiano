/**
 * AI Module Index
 *
 * Exports all AI SDK-based components for the Geminiano system.
 *
 * Orchestration: ChatConductor (ToolLoopAgent) is the single authoritative
 * orchestration path. Write operations are gated by needsApproval (UX) and
 * deterministic validation inside write tools (correctness).
 */

// Model configuration
export { getGeminiFlash, getThinkingOptions, AGENT_PROMPTS } from "./model";

// Tools
export {
  safeTools,
  writeTools,
  conductorTools,
  ingestTools,
  parseTools,
  commitTools,
  taxCalcTool,
  invoicePreviewTool,
  getStateTool,
  getDashboardTool,
  getRulepackTool,
  invoiceIssueTool,
} from "./tools";

// Ingest Tools (also exported from tools.ts, but direct access available)
export {
  parseInvoiceXmlTool,
  parsePaymentTool,
  parseInpsPaymentTool,
  commitIngestTool,
} from "./ingestTools";

// ChatConductor Agent (single orchestration path)
export {
  ChatConductor,
  generateChatResponse,
  streamChatResponse,
  loadProfile,
  loadRulepackSummary,
} from "./agent";
