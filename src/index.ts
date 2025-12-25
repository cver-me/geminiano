/**
 * Main Entry Point
 *
 * Exports the full Geminiano API
 *
 * Architecture:
 * - Harness: Tool logging and result verification
 * - AI: ChatConductor (single orchestration path via AI SDK v6)
 * - Tools: Read (safe), Compute (deterministic), Write (needsApproval + strict policy)
 * - Ingest: Data import from FatturaPA XML, CSV
 * - Policy: Rulepack loading and compliance accessors
 */

// Types
export * from "./types/index";

// Harness (tool logging + result verification)
export * from "./harness/index";

// AI (ChatConductor)
export * from "./ai/index";

// Tools
export * from "./tools/index";

// Ingest (data import)
export * from "./ingest/index";
