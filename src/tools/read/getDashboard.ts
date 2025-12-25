/**
 * Get Dashboard Tool
 *
 * Returns the human-readable dashboard markdown.
 *
 * Per PROJECT_FORFETTARIO.md §4.1:
 * - Dashboard is auto-generated from state (read-only)
 * - Provides human/LLM-friendly view of status
 */

import { readFileSync, existsSync } from "node:fs";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { ToolOutput } from "../../types/index";
import { DASHBOARD_PATH } from "../../config/paths";

export interface GetDashboardResult extends ToolOutput {
  dashboard: string | null;
  error: string | null;
}

/**
 * Get the current dashboard markdown
 *
 * Returns the dashboard.md contents for display or context.
 */
export function getDashboard(): GetDashboardResult {
  if (!existsSync(DASHBOARD_PATH)) {
    const result = {
      dashboard: null,
      error:
        "Dashboard file not found. Import at least one invoice/payment (this regenerates state/dashboard) via the UI Import modal or POST `/api/import`.",
    };
    return wrapToolOutput("get_dashboard", {}, result);
  }

  try {
    const dashboard = readFileSync(DASHBOARD_PATH, "utf-8");

    const result = {
      dashboard,
      error: null,
    };
    return wrapToolOutput("get_dashboard", {}, result);
  } catch (err) {
    const result = {
      dashboard: null,
      error: `Failed to read dashboard: ${err}`,
    };
    return wrapToolOutput("get_dashboard", {}, result);
  }
}
