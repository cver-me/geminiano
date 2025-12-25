/**
 * Ledger Append Tool
 *
 * Appends events to the journal (ledger) with idempotency.
 *
 * Canonical write path:
 * - ledger_append() requires event_id (UUID) - duplicate IDs are no-ops
 * - Idempotent: returns success with was_duplicate: true if event exists
 * - No approval token required (approval handled at AI SDK layer via needsApproval)
 */

import { wrapToolOutput } from "../../harness/toolWrapper";
import { appendLedgerEvent } from "../../ingest/ledger";
import type { LedgerEvent, ToolOutput } from "../../types/index";

// ============================================================================
// Types
// ============================================================================

/**
 * Simplified input - no approval token required.
 * Approval is handled at the AI SDK layer via needsApproval.
 */
export interface LedgerAppendInput {
  event: LedgerEvent;
}

export interface LedgerAppendResult extends ToolOutput {
  success: boolean;
  event_id: string;
  was_duplicate: boolean;
  error: string | null;
}

// ============================================================================
// Logging
// ============================================================================

const LOG_PREFIX = "[MiniCFO:LedgerAppend]";

function log(action: string, data?: unknown) {
  const timestamp = new Date().toISOString();
  console.log(
    `${LOG_PREFIX} [${timestamp}] ${action}`,
    data ? JSON.stringify(data, null, 2) : ""
  );
}

// ============================================================================
// Ledger Append (Canonical Write)
// ============================================================================

/**
 * Append an event to the ledger.
 *
 * This is the CANONICAL write path for ledger events.
 *
 * IDEMPOTENT: Duplicate event_ids are no-ops (returns success with was_duplicate: true).
 *
 * Side effects:
 * - Appends event to ledger CSV
 * - Regenerates derived state
 */
export function ledgerAppend(input: LedgerAppendInput): LedgerAppendResult {
  const operation = "ledger_append";

  log("STARTED", {
    event_id: input.event.event_id,
    type: input.event.type,
  });

  const appendResult = appendLedgerEvent(input.event);

  if (appendResult.was_duplicate) {
    log("DUPLICATE", { event_id: input.event.event_id });
  } else if (appendResult.success) {
    log("APPENDED", { event_id: input.event.event_id, type: input.event.type });
  } else {
    log("FAILED", { error: String(appendResult.error) });
  }

  return wrapToolOutput(
    operation,
    { event_id: input.event.event_id, type: input.event.type },
    {
      success: appendResult.success,
      event_id: appendResult.event_id,
      was_duplicate: appendResult.was_duplicate,
      error: appendResult.error,
    }
  );
}
