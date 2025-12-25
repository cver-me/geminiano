/**
 * Validators Module
 * 
 * Deterministic validation for operations that modify state.
 * 
 * This is the server-side correctness gate that runs AFTER user approval
 * (needsApproval) but BEFORE any write operations are committed.
 */

export {
  validateWriteOperation,
  validateReadOperation,
  requiresValidation,
  type ValidationResult,
  type ValidatableAction,
} from "./writeValidator";

