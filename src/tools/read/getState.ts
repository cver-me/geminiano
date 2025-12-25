/**
 * Get State Tool
 * 
 * Returns the current derived state from state.json.
 * 
 * Per PROJECT_FORFETTARIO.md §4.5:
 * - Read tools are safe - no approval needed
 * - State is derived from ledger (not editable directly)
 */

import { readFileSync, existsSync } from "node:fs";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { DerivedState, ToolOutput } from "../../types/index";
import { STATE_PATH } from "../../config/paths";
import { getThresholdPolicy } from "../../policy";

export interface GetStateResult extends ToolOutput {
  state: DerivedState | null;
  policy: {
    thresholds: {
      soft_cap: number;
      hard_cap: number;
      warning_threshold: number;
      revenue_basis: "collected" | "invoiced";
    };
    policy_hash: string;
    using_fallback: boolean;
    warnings: string[];
  } | null;
  error: string | null;
}

/**
 * Get the current derived state
 *
 * Returns the full state.json contents for use in tool responses.
 */
export function getState(): GetStateResult {
  const thresholds = getThresholdPolicy("lenient");
  const policy = {
    thresholds: {
      soft_cap: thresholds.softCap,
      hard_cap: thresholds.hardCap,
      warning_threshold: thresholds.warningThreshold,
      revenue_basis: thresholds.revenueBasis,
    },
    policy_hash: thresholds.policyHash,
    using_fallback: thresholds.usingFallback,
    warnings: thresholds.warnings.map((w) => w.message),
  };

  if (!existsSync(STATE_PATH)) {
    const result = {
      state: null,
      policy,
      error:
        "State file not found. Import at least one invoice/payment (this regenerates state) via the UI Import modal or POST `/api/import`.",
    };
    return wrapToolOutput("get_state", {}, result);
  }
  
  try {
    const content = readFileSync(STATE_PATH, "utf-8");
    const state = JSON.parse(content) as DerivedState;
    
    const result = {
      state,
      policy,
      error: null,
    };
    return wrapToolOutput("get_state", {}, result);
  } catch (err) {
    const result = {
      state: null,
      policy,
      error: `Failed to read state: ${err}`,
    };
    return wrapToolOutput("get_state", {}, result);
  }
}
