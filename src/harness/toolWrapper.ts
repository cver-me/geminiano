/**
 * Tool Wrapper
 * 
 * Wraps all tool functions to:
 * 1. Add _result_id to outputs
 * 2. Log execution to decisions.ndjson
 * 3. Ensure consistent output format
 * 
 * Per PROJECT_FORFETTARIO.md §4.5:
 * "This is done at the tool level, NOT via SDK hooks, to ensure the 
 * security model doesn't depend on hook behavior."
 */

import { randomUUID } from "node:crypto";
import { logToolExecution, hashOutput } from "./toolLogger";
import type { ToolOutput } from "../types/index";

/**
 * Generate a unique result ID for a tool execution
 * 
 * Format: res_<8-char-uuid>
 */
export function generateResultId(): string {
  return `res_${randomUUID().slice(0, 8)}`;
}

/**
 * Wrap a tool's output with _result_id and log the execution
 *
 * This is the core traceability mechanism: every tool output gets a unique ID
 * and is logged, so write tools can verify that referenced results are real.
 *
 * @param toolName - Name of the tool being wrapped
 * @param input - Input parameters passed to the tool
 * @param output - Raw output from the tool (before wrapping)
 * @returns Output with _result_id added
 */
export function wrapToolOutput<T extends Record<string, unknown>>(
  toolName: string,
  input: object,
  output: T
): T & ToolOutput {
  const resultId = generateResultId();
  const outputHash = hashOutput(output);
  const timestamp = new Date().toISOString();

  // Log the execution (used by write tools for verification)
  logToolExecution({
    result_id: resultId,
    tool_name: toolName,
    input: input as Record<string, unknown>,
    output,
    output_hash: outputHash,
    timestamp,
  });
  
  // Return output with _result_id added
  return {
    ...output,
    _result_id: resultId,
  };
}

/**
 * Create a wrapped tool function
 * 
 * This is a higher-order function that takes a tool implementation
 * and returns a wrapped version that automatically adds logging.
 * 
 * Usage:
 * ```typescript
 * const bolloCheck = createWrappedTool(
 *   "bollo_check",
 *   (input: { invoiceTotal: string }) => {
 *     // ... implementation
 *     return { required: true, ... };
 *   }
 * );
 * ```
 */
export function createWrappedTool<
  TInput extends Record<string, unknown>,
  TOutput extends Record<string, unknown>
>(
  toolName: string,
  implementation: (input: TInput) => TOutput
): (input: TInput) => TOutput & ToolOutput {
  return (input: TInput) => {
    const rawOutput = implementation(input);
    return wrapToolOutput(toolName, input, rawOutput);
  };
}

/**
 * Type helper for tool input/output schemas
 * 
 * Tools should define their schemas using this pattern for type safety.
 */
export interface ToolDefinition<TInput, TOutput> {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>; // JSON Schema
  execute: (input: TInput) => TOutput & ToolOutput;
}

