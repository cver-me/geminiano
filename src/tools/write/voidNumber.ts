/**
 * Void Number Tool
 *
 * Records a voided invoice number in the ledger.
 *
 * Per PROJECT_FORFETTARIO.md:
 * - If a number is skipped, ledger must contain an explicit VOIDED_NUMBER event with a reason
 * - Invoice numbers must be contiguous within (year, series)
 */

import { randomUUID } from "node:crypto";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type {
  VoidedNumberEvent,
  ToolOutput,
  DerivedState,
} from "../../types/index";
import { LEDGER_PATH, STATE_PATH } from "../../config/paths";
import { readFileSync, existsSync } from "node:fs";
import { ledgerAppend } from "./ledgerAppend";

export interface VoidNumberInput {
  number: number;
  year: number;
  series?: string | null;
  reason: string;
}

export interface VoidNumberResult extends ToolOutput {
  success: boolean;
  event_id: string | null;
  number: number;
  year: number;
  series: string | null;
  reason: string;
  error: string | null;
}

/**
 * Generate series key for per-series lookup
 */
function seriesKey(year: number, series: string | null): string {
  return `${year}::${series ?? "default"}`;
}

/**
 * Check if a number is already used or voided in the ledger
 */
function numberExists(
  number: number,
  year: number,
  series: string | null
): boolean {
  if (!existsSync(LEDGER_PATH)) return false;

  const content = readFileSync(LEDGER_PATH, "utf-8");
  const lines = content
    .split("\n")
    .filter((l) => l.trim() && !l.startsWith("event_id"));

  for (const line of lines) {
    try {
      const match = line.match(/^([^,]+),([^,]+),([^,]+),"(.+)"$/);
      if (!match) continue;

      const [, , type, , jsonData] = match;
      const data = JSON.parse(jsonData.replace(/""/g, '"'));

      if (type === "INVOICE_FINALIZED") {
        if (
          data.invoice_number === number &&
          data.year === year &&
          (data.series ?? null) === series
        ) {
          return true;
        }
      } else if (type === "VOIDED_NUMBER") {
        if (
          data.number === number &&
          data.year === year &&
          (data.series ?? null) === series
        ) {
          return true;
        }
      }
    } catch {
      continue;
    }
  }

  return false;
}

/**
 * Get the next expected number for a series
 */
function getNextExpectedNumber(year: number, series: string | null): number {
  if (!existsSync(STATE_PATH)) return 1;

  try {
    const state = JSON.parse(readFileSync(STATE_PATH, "utf-8")) as DerivedState;
    const key = seriesKey(year, series);
    const lastNumber = state.last_number_by_series?.[key] ?? 0;
    return lastNumber + 1;
  } catch {
    return 1;
  }
}

/**
 * Record a voided invoice number
 *
 * This is used when an invoice number needs to be skipped (e.g., printing error,
 * invoice canceled before sending to SDI, etc.).
 */
export function voidNumber(input: VoidNumberInput): VoidNumberResult {
  const operation = "void_number";
  const series = input.series ?? null;

  // Validate reason is provided
  if (!input.reason || input.reason.trim().length === 0) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      number: input.number,
      year: input.year,
      series,
      reason: input.reason,
      error: "Reason is required for voiding a number",
    });
  }

  // Check if number already exists
  if (numberExists(input.number, input.year, series)) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      number: input.number,
      year: input.year,
      series,
      reason: input.reason,
      error: `Number ${input.number} is already used or voided for ${
        input.year
      }${series ? ` series ${series}` : ""}`,
    });
  }

  // Validate number is positive and reasonable
  if (input.number < 1 || input.number > 999999) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      number: input.number,
      year: input.year,
      series,
      reason: input.reason,
      error: "Invoice number must be between 1 and 999999",
    });
  }

  // Warn if voiding a number that would create a gap
  const nextExpected = getNextExpectedNumber(input.year, series);
  if (input.number > nextExpected) {
    // This would create a gap - we should warn but allow it
    // The gap will need additional VOIDED_NUMBER events to fill
  }

  // Create the ledger event
  const eventId = `evt_${randomUUID().slice(0, 8)}`;
  const timestamp = new Date().toISOString();

  const eventData: Omit<VoidedNumberEvent, "type" | "event_id" | "timestamp"> =
    {
      number: input.number,
      year: input.year,
      series,
      reason: input.reason.trim(),
    };

  const event: VoidedNumberEvent = {
    type: "VOIDED_NUMBER",
    event_id: eventId,
    timestamp,
    ...eventData,
  };

  const result = ledgerAppend({ event });
  if (!result.success) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      number: input.number,
      year: input.year,
      series,
      reason: input.reason,
      error: `Failed to write ledger: ${result.error}`,
    });
  }

  return wrapToolOutput(operation, input, {
    success: true,
    event_id: eventId,
    number: input.number,
    year: input.year,
    series,
    reason: input.reason.trim(),
    error: null,
  });
}
