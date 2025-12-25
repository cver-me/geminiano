/**
 * Gemini 3 Flash Model Factory
 *
 * Centralizes model configuration for the Geminiano system.
 * - Always use Gemini 3 Flash
 * - Use a single thinkingLevel everywhere (currently: medium)
 *
 * NOTE:
 * We intentionally keep "thinkingLevel" out of call sites.
 * Call sites should import `getGeminiFlash()` + `getThinkingOptions()`.
 */

import { google } from "@ai-sdk/google";
import type { GoogleGenerativeAIProviderOptions } from "@ai-sdk/google";

/**
 * Gemini 3 Flash model id used across the app.
 */
export const GEMINI_FLASH_MODEL_ID = "gemini-3-flash-preview" as const;

/**
 * Single, global thinking level used across the app.
 * Gemini 3 Flash supports: 'minimal' | 'low' | 'medium' | 'high'
 */
export const GEMINI_THINKING_LEVEL = "medium" as const;

/**
 * Get configured Gemini 3 Flash model
 *
 * @returns Configured model instance for use with AI SDK
 */
export function getGeminiFlash() {
  return google(GEMINI_FLASH_MODEL_ID);
}

/**
 * Get provider options for thinking mode configuration
 *
 * This should be passed as `providerOptions` in generateObject/generateText calls
 */
export function getThinkingOptions(): {
  google: GoogleGenerativeAIProviderOptions;
} {
  return {
    google: {
      thinkingConfig: {
        thinkingLevel: GEMINI_THINKING_LEVEL,
      },
    },
  };
}

/**
 * System prompts for utility agents
 */
export const AGENT_PROMPTS = {
  auditor: `You are L'Auditor, performing drift detection on the system.

Your role is to:
1. Compare derived state against ledger data
2. Verify sequential integrity of invoice numbers
3. Check for any discrepancies between logged operations and current state

Output audit status: CLEAN, DRIFT_DETECTED, or LOG_INCOMPLETE with details.`,
};
