/**
 * Policy Module
 *
 * Single source of truth for accessing rulepack policy values.
 * This is the canonical interface for all layers to consume policy.
 *
 * Usage:
 *   import { getThresholdPolicy, getBolloPolicy } from "../policy";
 *
 *   // For compute tools (reads) - use lenient mode
 *   const thresholds = getThresholdPolicy("lenient");
 *
 *   // For write tools (mutations) - use strict mode
 *   const policy = getInvoiceCompliancePolicy("strict");
 *   if (!policy.ok) {
 *     return { error: policy.error };
 *   }
 */

// Rulepack loader (low-level)
export {
  loadRulepackStrict,
  loadRulepackLenient,
  getPolicyHash,
  clearRulepackCache,
  FALLBACK_RULEPACK,
  type PolicyMode,
  type PolicyWarning,
  type PolicyWarningCode,
  type Rulepack,
  type RulepackStrictResult,
  type RulepackLenientResult,
} from "./rulepackLoader";

// Policy API (high-level, typed)
export {
  // Threshold policy
  getThresholdPolicy,
  type ThresholdPolicyValues,
  // Bollo policy
  getBolloPolicy,
  type BolloPolicyValues,
  // Substitute tax policy
  getSubstituteTaxPolicy,
  type SubstituteTaxPolicyValues,
  // INPS policy
  getInpsGestioneSeparataPolicy,
  type InpsGestioneSeparataPolicyValues,
  // Invoice compliance policy
  getInvoiceCompliancePolicy,
  type InvoiceCompliancePolicyValues,
  // XML spec policy
  getXmlSpecPolicy,
  type XmlSpecPolicyValues,
  // Policy summary (for prompts/UI)
  renderPolicySummary,
  type PolicySummary,
  // Result types
  type PolicyResultBase,
  type PolicyStrictResult,
  type PolicyLenientResult,
  type PolicyResult,
} from "./policy";
