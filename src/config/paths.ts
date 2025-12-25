/**
 * Centralized paths for runtime data and committed config.
 *
 * Open-source goal:
 * - `data/` is runtime/private and should be gitignored
 * - `config/` is committed/public defaults (e.g. rulepack)
 */

import path from "node:path";

/**
 * Repo root for path resolution.
 *
 * NOTE: We assume the process is launched from repo root (Next dev/build, tsx CLI).
 */
export const REPO_ROOT = process.cwd();

/**
 * Runtime/private data directory.
 */
export const DATA_DIR = path.resolve(REPO_ROOT, "data");

export function dataPath(...parts: string[]): string {
  return path.join(DATA_DIR, ...parts);
}

export function repoPath(...parts: string[]): string {
  return path.resolve(REPO_ROOT, ...parts);
}

// Runtime data files
export const CLIENTS_PATH = dataPath("config", "clients.json");
export const PROFILE_PATH = dataPath("config", "profile.json");
export const LEDGER_PATH = dataPath("ledger", "journal.csv");
export const STATE_PATH = dataPath("state", "state.json");
export const DASHBOARD_PATH = dataPath("state", "dashboard.md");
export const DECISIONS_LOG_PATH = dataPath("logs", "decisions.ndjson");
export const DRAFTS_PENDING_DIR = dataPath("drafts", "pending");
export const DRAFTS_FINAL_DIR = dataPath("drafts", "final");

// Rulepack: use committed config/ by default, allow explicit override via env
export const RULEPACK_COMMITTED_PATH = repoPath(
  "config",
  "rules",
  "forfettario.rulepack.json"
);

// Always use the committed rulepack (single source of truth).
export const RULEPACK_PATH = RULEPACK_COMMITTED_PATH;
