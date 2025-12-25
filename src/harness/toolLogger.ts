/**
 * Tool Execution Logger
 *
 * Manages the decisions.ndjson log file - the source of truth for
 * tool executions that write tools use to verify referenced results.
 *
 * - Harness logs all tool calls with result_ids
 * - Write tools can validate that referenced tool results exist and match
 * - Provides audit trail for all tool executions
 */

import { appendFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import type { ToolExecution } from "../types/index";
import { DECISIONS_LOG_PATH } from "../config/paths";

/**
 * Ensure the logs directory exists
 */
function ensureLogDir(): void {
  const dir = DECISIONS_LOG_PATH.substring(
    0,
    DECISIONS_LOG_PATH.lastIndexOf("/")
  );
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * Log a tool execution to decisions.ndjson
 *
 * This is called by the tool wrapper after every tool invocation.
 * The log entry includes:
 * - result_id: UUID for this specific execution
 * - tool_name: Which tool was called
 * - input: What parameters were passed
 * - output: What the tool returned (without _result_id)
 * - output_hash: SHA-256 of the output for integrity verification
 * - timestamp: When it executed
 */
export function logToolExecution(execution: ToolExecution): void {
  ensureLogDir();
  const line = JSON.stringify(execution) + "\n";
  appendFileSync(DECISIONS_LOG_PATH, line);
}

/**
 * Create a hash of tool output for verification
 */
export function hashOutput(output: Record<string, unknown>): string {
  const json = JSON.stringify(output, Object.keys(output).sort());
  return createHash("sha256").update(json).digest("hex");
}

/**
 * Read all tool executions from the log
 *
 * Used by write tools to verify referenced results against actual tool outputs.
 */
export function readToolExecutions(): ToolExecution[] {
  if (!existsSync(DECISIONS_LOG_PATH)) {
    return [];
  }

  const content = readFileSync(DECISIONS_LOG_PATH, "utf-8");
  const lines = content.split("\n").filter((line) => line.trim());

  return lines
    .map((line) => {
      try {
        return JSON.parse(line) as ToolExecution;
      } catch {
        console.warn(
          `[ToolLogger] Skipping malformed log line: ${line.slice(0, 50)}...`
        );
        return null;
      }
    })
    .filter((e): e is ToolExecution => e !== null);
}

/**
 * Find a specific tool execution by result_id
 */
export function findToolExecution(resultId: string): ToolExecution | null {
  const executions = readToolExecutions();
  return executions.find((e) => e.result_id === resultId) || null;
}

/**
 * Find tool executions by tool name (most recent first)
 */
export function findToolExecutionsByName(toolName: string): ToolExecution[] {
  const executions = readToolExecutions();
  return executions.filter((e) => e.tool_name === toolName).reverse(); // Most recent first
}

/**
 * Get tool executions from a specific session/time range
 *
 * Useful to scope verification to only executions from the current workflow.
 */
export function getRecentExecutions(sinceTimestamp: string): ToolExecution[] {
  const executions = readToolExecutions();
  const since = new Date(sinceTimestamp).getTime();

  return executions.filter((e) => {
    const execTime = new Date(e.timestamp).getTime();
    return execTime >= since;
  });
}

/**
 * Verify that a result_id exists and matches expected output
 *
 * Used by write tools to validate referenced tool results.
 */
export function verifyToolResult(
  resultId: string,
  expectedValues: Record<string, unknown>
): { valid: boolean; errors: string[] } {
  const execution = findToolExecution(resultId);
  const errors: string[] = [];

  if (!execution) {
    return {
      valid: false,
      errors: [`Result ID ${resultId} not found in execution log`],
    };
  }

  // Check each expected value against the logged output
  for (const [key, expectedValue] of Object.entries(expectedValues)) {
    const actualValue = execution.output[key];

    // Handle Decimal string comparisons (both should be strings)
    const expected = String(expectedValue);
    const actual = String(actualValue);

    if (expected !== actual) {
      errors.push(
        `Mismatch for ${key}: proposal has "${expected}", tool logged "${actual}" (result_id: ${resultId})`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Clear the execution log (for testing or new session)
 */
export function clearExecutionLog(): void {
  ensureLogDir();
  const { writeFileSync } = require("node:fs");
  writeFileSync(DECISIONS_LOG_PATH, "");
}
