/**
 * Approval Token Validator
 *
 * Implements a token mechanism for advanced approval flows:
 * - Token bound to proposal hash
 * - Short-lived (5 minutes)
 * - Nonce for replay protection
 * - Specifies allowed operations
 *
 * Note: In the ChatConductor architecture, most approval is handled via
 * needsApproval (UX gate) + deterministic validation in write tools.
 * This module is kept for advanced/audit use cases.
 */

import { createHash, randomUUID } from "node:crypto";
import type { ApprovalToken, Proposal } from "../types/index";

// In-memory nonce store (in production, use Redis or similar)
const usedNonces = new Set<string>();

// Token expiry in milliseconds (5 minutes per spec)
const TOKEN_EXPIRY_MS = 5 * 60 * 1000;

/**
 * Generate a proposal hash for token binding
 *
 * The token is cryptographically bound to the exact proposal content.
 * Any modification to the proposal invalidates the token.
 */
export function hashProposal(proposal: Proposal): string {
  const json = JSON.stringify(proposal, Object.keys(proposal).sort());
  return createHash("sha256").update(json).digest("hex");
}

/**
 * Generate an approval token
 *
 * Used for advanced approval flows that require explicit token validation.
 *
 * @param proposal - The validated proposal
 * @param allowedOperations - Operations this token authorizes
 * @param targetDraftId - Optional draft ID this token is bound to
 * @param userAcknowledgements - Any user acknowledgements (e.g., "SOFT_CAP_EXCEEDED")
 * @param constraintsChecked - List of validation checks that passed
 * @param toolResultRefs - Result IDs from tool executions used in validation
 */
export function generateApprovalToken(
  proposal: Proposal,
  allowedOperations: string[],
  targetDraftId: string | null = null,
  userAcknowledgements: string[] = [],
  constraintsChecked: string[] = [],
  toolResultRefs: string[] = []
): ApprovalToken {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TOKEN_EXPIRY_MS);

  return {
    token_id: `tok_${now.getTime()}_${randomUUID().slice(0, 8)}`,
    proposal_hash: hashProposal(proposal),
    allowed_operations: allowedOperations,
    target_draft_id: targetDraftId,
    expires_at: expiresAt.toISOString(),
    nonce: randomUUID(),
    user_acknowledgements: userAcknowledgements,
    constraints_checked: constraintsChecked,
    tool_result_refs: toolResultRefs,
  };
}

/**
 * Validation result for token checks
 */
export interface TokenValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validate an approval token
 *
 * Called by write tools before executing dangerous operations.
 *
 * Checks:
 * 1. Token not expired
 * 2. Proposal hash matches (proposal wasn't modified)
 * 3. Nonce not reused (replay protection)
 * 4. Operation is in allowed_operations
 * 5. If target_draft_id set, must match
 */
export function validateToken(
  token: ApprovalToken,
  proposal: Proposal,
  operation: string,
  draftId?: string
): TokenValidationResult {
  const errors: string[] = [];

  // 1. Check expiry
  const now = new Date();
  const expiresAt = new Date(token.expires_at);
  if (now > expiresAt) {
    errors.push(`Token expired at ${token.expires_at}`);
  }

  // 2. Check proposal hash
  const currentHash = hashProposal(proposal);
  if (currentHash !== token.proposal_hash) {
    errors.push(
      "Proposal hash mismatch - proposal was modified after approval"
    );
  }

  // 3. Check nonce (replay protection)
  if (usedNonces.has(token.nonce)) {
    errors.push("Token nonce already used - possible replay attack");
  }

  // 4. Check operation is allowed
  if (!token.allowed_operations.includes(operation)) {
    errors.push(
      `Operation "${operation}" not in allowed operations: [${token.allowed_operations.join(
        ", "
      )}]`
    );
  }

  // 5. Check draft ID if specified
  if (token.target_draft_id && draftId && token.target_draft_id !== draftId) {
    errors.push(
      `Token bound to draft "${token.target_draft_id}", but operation targets "${draftId}"`
    );
  }

  // If valid, consume the nonce
  if (errors.length === 0) {
    usedNonces.add(token.nonce);
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Check if a token authorizes a specific operation
 *
 * Lightweight check without consuming the nonce.
 */
export function tokenAllowsOperation(
  token: ApprovalToken,
  operation: string
): boolean {
  // Check expiry
  const now = new Date();
  const expiresAt = new Date(token.expires_at);
  if (now > expiresAt) return false;

  // Check operation
  return token.allowed_operations.includes(operation);
}

/**
 * Clear used nonces (for testing)
 */
export function clearUsedNonces(): void {
  usedNonces.clear();
}

/**
 * Get remaining validity time for a token (in seconds)
 */
export function getTokenTimeRemaining(token: ApprovalToken): number {
  const now = new Date();
  const expiresAt = new Date(token.expires_at);
  const remaining = expiresAt.getTime() - now.getTime();
  return Math.max(0, Math.floor(remaining / 1000));
}
