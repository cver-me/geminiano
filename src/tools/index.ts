/**
 * Tools Index
 * 
 * Exports all tools organized by category per PROJECT_FORFETTARIO.md §4.5:
 * - Read Tools: Safe, no approval needed
 * - Compute Tools: Deterministic calculations, no side effects
 * - Write Tools: Dangerous, require approval tokens
 */

// Read tools (safe)
export * from "./read/index";

// Compute tools (deterministic, logged)
export * from "./compute/index";

// Write tools (dangerous, token-gated)
export * from "./write/index";

