/**
 * Write Operation Validator
 *
 * Deterministic server-side validation for write operations used by ingest flows.
 *
 * NOTE: This is intentionally narrow. Invoice creation is validated inside
 * src/tools/write/invoiceIssue.ts (strict policy + deterministic checks).
 *
 * This validator currently supports commit_ingest actions:
 * - INGEST_INVOICE
 * - INGEST_PAYMENT
 * - INGEST_INPS
 */

import { findToolExecution } from "../harness/toolLogger";
import { loadRulepackStrict } from "../policy/rulepackLoader";

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  verifiedRefs: string[];
  constraintsChecked: string[];
}

export type ValidatableAction = "INGEST_INVOICE" | "INGEST_PAYMENT" | "INGEST_INPS";

type ActionPayload = Record<string, unknown>;

export function validateWriteOperation(
  toolResultRefs: string[],
  payload: ActionPayload,
  actionType: ValidatableAction
): ValidationResult {
  const errors: string[] = [];
  const verifiedRefs: string[] = [];
  const constraintsChecked: string[] = [];

  // 1) Verify refs exist (traceability)
  for (const refId of toolResultRefs) {
    const execution = findToolExecution(refId);
    if (!execution) {
      errors.push(`Tool result ref '${refId}' not found in execution log`);
    } else {
      verifiedRefs.push(refId);
    }
  }
  constraintsChecked.push("tool_refs_exist");

  // 2) Load policy strictly (writes fail closed)
  const policy = loadRulepackStrict();
  if (!policy.ok) {
    errors.push(`RULEPACK_REQUIRED: ${policy.error}`);
    return {
      valid: false,
      errors,
      verifiedRefs,
      constraintsChecked: [...constraintsChecked, "rulepack_strict"],
    };
  }
  constraintsChecked.push("rulepack_strict");

  // 3) Minimal per-action payload checks
  if (actionType === "INGEST_INVOICE") {
    // Parse tool passes preview.total, client info, etc.
    const total = payload.total;
    if (typeof total !== "string" || total.trim().length === 0) {
      errors.push("INGEST_MISSING_TOTAL: Invoice total is required");
    }
    constraintsChecked.push("ingest_invoice_required_fields");
  }

  if (actionType === "INGEST_PAYMENT") {
    const invoiceId = payload.invoice_id;
    const amount = payload.amount;
    const paymentDate = payload.payment_date;

    if (typeof invoiceId !== "string" || invoiceId.trim().length === 0) {
      errors.push("INGEST_PAYMENT_MISSING_INVOICE_ID: invoice_id is required");
    }
    if (typeof amount !== "string" || amount.trim().length === 0) {
      errors.push("INGEST_PAYMENT_MISSING_AMOUNT: amount is required");
    }
    if (typeof paymentDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      errors.push("INGEST_PAYMENT_INVALID_DATE: payment_date must be YYYY-MM-DD");
    }
    constraintsChecked.push("ingest_payment_required_fields");
  }

  if (actionType === "INGEST_INPS") {
    const amount = payload.amount;
    const paymentDate = payload.payment_date;
    const period = payload.period;

    if (typeof amount !== "string" || amount.trim().length === 0) {
      errors.push("INGEST_INPS_MISSING_AMOUNT: INPS payment amount is required");
    }
    if (typeof paymentDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      errors.push("INGEST_INPS_INVALID_DATE: payment_date must be YYYY-MM-DD");
    }
    if (typeof period !== "string" || period.trim().length === 0) {
      errors.push("INGEST_INPS_MISSING_PERIOD: period is required");
    }
    constraintsChecked.push("ingest_inps_required_fields");
  }

  return {
    valid: errors.length === 0,
    errors,
    verifiedRefs,
    constraintsChecked,
  };
}

export function validateReadOperation(toolResultRefs: string[]): ValidationResult {
  const errors: string[] = [];
  const verifiedRefs: string[] = [];

  for (const refId of toolResultRefs) {
    const execution = findToolExecution(refId);
    if (!execution) errors.push(`Tool result ref '${refId}' not found in execution log`);
    else verifiedRefs.push(refId);
  }

  return {
    valid: errors.length === 0,
    errors,
    verifiedRefs,
    constraintsChecked: ["read_only"],
  };
}

export function requiresValidation(actionType: string): actionType is ValidatableAction {
  return actionType === "INGEST_INVOICE" || actionType === "INGEST_PAYMENT" || actionType === "INGEST_INPS";
}


