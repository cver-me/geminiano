/**
 * Harness Module
 *
 * The harness ensures tool execution integrity:
 * - All tool executions are logged with unique result_ids
 * - Tool outputs include verifiable result_ids
 * - Write tools can verify referenced tool results
 *
 * This provides an audit trail and enables write tools to validate
 * that they're acting on real, recent tool outputs.
 */

// Tool logging
export {
  logToolExecution,
  hashOutput,
  readToolExecutions,
  findToolExecution,
  findToolExecutionsByName,
  getRecentExecutions,
  verifyToolResult,
  clearExecutionLog,
} from "./toolLogger";

// Tool wrapping
export {
  generateResultId,
  wrapToolOutput,
  createWrappedTool,
  type ToolDefinition,
} from "./toolWrapper";

// Token validation
export {
  hashProposal,
  generateApprovalToken,
  validateToken,
  tokenAllowsOperation,
  clearUsedNonces,
  getTokenTimeRemaining,
  type TokenValidationResult,
} from "./tokenValidator";

