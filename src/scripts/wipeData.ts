/**
 * Wipe local runtime data (for testing / open-source hygiene).
 *
 * Usage:
 *   bun run data:wipe         (uses --yes via package.json)
 *   tsx src/scripts/wipeData.ts --yes
 *   tsx src/scripts/wipeData.ts --all --yes
 *
 * Safety:
 * - Refuses to delete if DATA_DIR is outside the repo root unless --allow-outside-repo is set.
 * - Refuses to run without --yes (non-interactive guard).
 */

import path from "node:path";
import { existsSync, rmSync } from "node:fs";
import { parseArgs } from "node:util";
import { DATA_DIR, REPO_ROOT, dataPath } from "../config/paths";

type WipeTarget = { label: string; targetPath: string };

function isSubPath(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function rm(targetPath: string): boolean {
  if (!existsSync(targetPath)) return false;
  rmSync(targetPath, { recursive: true, force: true });
  return true;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      yes: { type: "boolean", default: false },
      all: { type: "boolean", default: false },
      "allow-outside-repo": { type: "boolean", default: false },
    },
    allowPositionals: false,
  });

  const yes = values.yes === true;
  const all = values.all === true;
  const allowOutsideRepo = values["allow-outside-repo"] === true;

  if (!yes) {
    console.error(
      "Refusing to wipe without --yes. Run: tsx src/scripts/wipeData.ts --yes"
    );
    process.exit(1);
  }

  const dataDirResolved = path.resolve(DATA_DIR);
  const repoRootResolved = path.resolve(REPO_ROOT);

  if (!allowOutsideRepo && !isSubPath(repoRootResolved, dataDirResolved)) {
    console.error(
      [
        "Refusing to wipe because DATA_DIR is outside the repo root.",
        `- REPO_ROOT: ${repoRootResolved}`,
        `- DATA_DIR:  ${dataDirResolved}`,
        "",
        "If you really intended this, re-run with:",
        "  tsx src/scripts/wipeData.ts --yes --allow-outside-repo",
      ].join("\n")
    );
    process.exit(1);
  }

  const targets: WipeTarget[] = [
    { label: "ledger", targetPath: dataPath("ledger") },
    { label: "state", targetPath: dataPath("state") },
    { label: "logs", targetPath: dataPath("logs") },
    { label: "drafts", targetPath: dataPath("drafts") },
    { label: "archive", targetPath: dataPath("archive") },
  ];

  if (all) {
    targets.push({ label: "config", targetPath: dataPath("config") });
  } else {
    targets.push({
      label: "clients.json",
      targetPath: dataPath("config", "clients.json"),
    });
  }

  console.log("Wiping Geminiano local data:");
  console.log(`- DATA_DIR: ${dataDirResolved}`);
  console.log(
    `- mode: ${
      all
        ? "--all (including config)"
        : "default (keep profile/rules if present)"
    }`
  );

  const deleted: string[] = [];
  for (const t of targets) {
    const did = rm(t.targetPath);
    if (did) deleted.push(`${t.label}: ${t.targetPath}`);
  }

  console.log("");
  if (deleted.length === 0) {
    console.log("Nothing to delete (already clean).");
  } else {
    console.log("Deleted:");
    for (const d of deleted) console.log(`- ${d}`);
  }

  console.log("");
  console.log("Next:");
  console.log(
    "- Rebuild derived state: import invoices via the UI (Import modal) or POST /api/import"
  );
  console.log(
    "- Import invoices:          UI → Import modal (or POST /api/import with action=preview/commit)"
  );
  console.log(
    "- Import clients:           UI → Import modal (clients) or use the clients API"
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
