/**
 * Status API Route
 *
 * Returns the current derived state from state.json.
 * Used by the UI status bar and for quick status checks.
 */

import { readFileSync, existsSync } from "node:fs";
import type { DerivedState } from "@/types/index";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATE_PATH = "./data/state/state.json";
const DASHBOARD_PATH = "./data/state/dashboard.md";

interface StatusResponse {
  state: DerivedState | null;
  dashboard: string | null;
  error: string | null;
  timestamp: string;
}

export async function GET(): Promise<Response> {
  const response: StatusResponse = {
    state: null,
    dashboard: null,
    error: null,
    timestamp: new Date().toISOString(),
  };

  try {
    // Load state
    if (existsSync(STATE_PATH)) {
      const stateContent = readFileSync(STATE_PATH, "utf-8");
      response.state = JSON.parse(stateContent) as DerivedState;
    } else {
      response.error =
        "State file not found. Import at least one invoice/payment (this regenerates state) via the UI Import modal or POST `/api/import`.";
    }

    // Load dashboard
    if (existsSync(DASHBOARD_PATH)) {
      response.dashboard = readFileSync(DASHBOARD_PATH, "utf-8");
    }
  } catch (err) {
    response.error = `Failed to read state: ${
      err instanceof Error ? err.message : err
    }`;
  }

  return new Response(JSON.stringify(response), {
    headers: {
      "Content-Type": "application/json",
      // Ensure browsers and intermediaries don't cache stale state.
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
