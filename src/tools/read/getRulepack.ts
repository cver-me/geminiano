/**
 * Get Rulepack Tool
 *
 * Returns the forfettario rulepack with freshness check.
 *
 * This tool uses the Policy API (loadRulepackLenient) to access the rulepack,
 * ensuring a single source of truth for rulepack loading. The rulepack is
 * the single source of truth for compliance rules.
 */

import { wrapToolOutput } from "../../harness/toolWrapper";
import type { ToolOutput, RulespackFreshnessResult } from "../../types/index";
import {
  loadRulepackLenient,
  getPolicyHash,
  type Rulepack,
} from "../../policy/rulepackLoader";
import { RULEPACK_PATH } from "../../config/paths";

// Re-export Rulepack type for consumers
export type { Rulepack } from "../../policy/rulepackLoader";

export interface GetRulepackResult extends ToolOutput {
  /** Which file path was actually loaded */
  rulepack_path: string;
  /** Where the rulepack came from */
  source: "committed" | "fallback";
  rulepack: Rulepack | null;
  freshness: RulespackFreshnessResult | null;
  error: string | null;
}

/**
 * Calculate age in days from a date string
 */
function daysSince(dateStr: string): number {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Get the rulepack with freshness information
 *
 * Uses the centralized Policy API (loadRulepackLenient) to access the rulepack.
 * This ensures a single source of truth for rulepack loading.
 */
export function getRulepack(): GetRulepackResult {
  // Use the centralized Policy API for loading
  const policyResult = loadRulepackLenient();
  const rulepack = policyResult.rulepack;

  // Determine source based on policy result
  const source: GetRulepackResult["source"] = policyResult.usingFallback
    ? "fallback"
    : "committed";

  // Calculate freshness from the rulepack
  const ageDays = daysSince(rulepack.freshness.validated_on);
  const maxAgeDays = rulepack.freshness.max_age_days_recommended;
  const fresh = ageDays <= maxAgeDays;

  // Check if there are staleness warnings from the policy loader
  const staleWarning = policyResult.warnings.find(
    (w) => w.code === "RULEPACK_STALE"
  );

  const freshness: RulespackFreshnessResult = {
    fresh,
    validated_on: rulepack.freshness.validated_on,
    age_days: ageDays,
    max_age_days: maxAgeDays,
    sources_checked: rulepack.freshness.sources_checked,
    warning: staleWarning
      ? staleWarning.message
      : fresh
      ? null
      : `Rulepack is ${ageDays} days old (max recommended: ${maxAgeDays}). ` +
        `Please verify rules are current before year-end operations.`,
    _result_id: "", // Will be set by wrapper
  };

  // Collect any warnings from the policy loader
  const warningMessages = policyResult.warnings.map((w) => w.message);

  const result = {
    rulepack_path: policyResult.usingFallback ? "fallback" : RULEPACK_PATH,
    source,
    rulepack,
    freshness,
    error: null,
    policy_hash: getPolicyHash(),
    policy_warnings: warningMessages.length > 0 ? warningMessages : null,
    using_fallback: policyResult.usingFallback,
  };

  return wrapToolOutput("get_rulepack", {}, result);
}

/**
 * Assert rulepack freshness
 *
 * Per spec: "Force human to refresh rulepack before year rollover"
 */
export function assertRulepackFresh(
  maxAgeDays: number
): RulespackFreshnessResult {
  const rulepackResult = getRulepack();

  if (rulepackResult.error || !rulepackResult.freshness) {
    const result: Omit<RulespackFreshnessResult, "_result_id"> = {
      fresh: false,
      validated_on: "unknown",
      age_days: -1,
      max_age_days: maxAgeDays,
      sources_checked: [],
      warning: rulepackResult.error || "Could not check rulepack freshness",
    };
    return wrapToolOutput(
      "rulepack_assert_fresh",
      { max_age_days: maxAgeDays },
      result
    );
  }

  const ageDays = rulepackResult.freshness.age_days;
  const fresh = ageDays <= maxAgeDays;

  const result: Omit<RulespackFreshnessResult, "_result_id"> = {
    fresh,
    validated_on: rulepackResult.freshness.validated_on,
    age_days: ageDays,
    max_age_days: maxAgeDays,
    sources_checked: rulepackResult.freshness.sources_checked,
    warning: fresh
      ? null
      : `Rulepack is ${ageDays} days old (requested max: ${maxAgeDays}). Update required.`,
  };

  return wrapToolOutput(
    "rulepack_assert_fresh",
    { max_age_days: maxAgeDays },
    result
  );
}
