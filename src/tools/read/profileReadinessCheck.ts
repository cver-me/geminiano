/**
 * Profile Readiness Check Tool
 *
 * Returns a checklist of profile completeness with actionable fixes.
 *
 * Per plan:
 * - Read tool (safe, no approval needed)
 * - Returns checklist + actionable fixes
 */

import { readFileSync, existsSync } from "node:fs";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { Profile, ToolOutput } from "../../types/index";
import { PROFILE_PATH } from "../../config/paths";

export interface ProfileCheckItem {
  id: string;
  label: string;
  status: "ok" | "missing" | "invalid";
  value: string | null;
  fix: string | null;
}

export interface ProfileReadinessResult extends ToolOutput {
  ready: boolean;
  checklist: ProfileCheckItem[];
  missing_count: number;
  invalid_count: number;
  summary: string;
}

/**
 * Check profile readiness and generate actionable checklist
 */
export function profileReadinessCheck(): ProfileReadinessResult {
  const checklist: ProfileCheckItem[] = [];

  // Try to load profile
  let profile: Partial<Profile> | null = null;
  if (existsSync(PROFILE_PATH)) {
    try {
      profile = JSON.parse(readFileSync(PROFILE_PATH, "utf-8")) as Partial<Profile>;
    } catch {
      profile = null;
    }
  }

  // Define all checks
  const checks: Array<{
    id: string;
    label: string;
    getValue: (p: Partial<Profile> | null) => string | null;
    validate: (value: string | null) => "ok" | "missing" | "invalid";
    fix: string;
  }> = [
    {
      id: "partita_iva",
      label: "Partita IVA",
      getValue: (p) => p?.partita_iva || null,
      validate: (v) => (!v ? "missing" : /^\d{11}$/.test(v) ? "ok" : "invalid"),
      fix: "Provide your 11-digit Partita IVA",
    },
    {
      id: "codice_fiscale",
      label: "Codice Fiscale",
      getValue: (p) => p?.codice_fiscale || null,
      validate: (v) => (!v ? "missing" : /^[A-Z0-9]{16}$/i.test(v) ? "ok" : "invalid"),
      fix: "Provide your 16-character Codice Fiscale",
    },
    {
      id: "denominazione",
      label: "Business Name",
      getValue: (p) => p?.denominazione || null,
      validate: (v) => (!v ? "missing" : "ok"),
      fix: "Provide your business or professional name",
    },
    {
      id: "nome",
      label: "First Name",
      getValue: (p) => p?.nome || null,
      validate: (v) => (!v ? "missing" : "ok"),
      fix: "Provide your first name",
    },
    {
      id: "cognome",
      label: "Last Name",
      getValue: (p) => p?.cognome || null,
      validate: (v) => (!v ? "missing" : "ok"),
      fix: "Provide your last name",
    },
    {
      id: "ateco_code",
      label: "ATECO Code",
      getValue: (p) => p?.ateco_code || null,
      validate: (v) => (!v ? "missing" : /^\d{2}\.\d{2}\.\d{2}$/.test(v) ? "ok" : "invalid"),
      fix: "Provide your ATECO code (format: XX.XX.XX, e.g., 62.01.00)",
    },
    {
      id: "coefficient",
      label: "Profitability Coefficient",
      getValue: (p) => p?.coefficient?.toString() || null,
      validate: (v) => {
        if (!v) return "missing";
        const n = parseFloat(v);
        return n >= 0 && n <= 1 ? "ok" : "invalid";
      },
      fix: "Set coefficient based on ATECO (0.40-0.86, e.g., 0.67 for software)",
    },
    {
      id: "regime",
      label: "Tax Regime",
      getValue: (p) => p?.regime || null,
      validate: (v) => (!v ? "missing" : ["forfettario", "ordinario"].includes(v) ? "ok" : "invalid"),
      fix: "Set regime to 'forfettario' or 'ordinario'",
    },
    {
      id: "tax_rate_type",
      label: "Tax Rate Type",
      getValue: (p) => p?.tax_rate_type || null,
      validate: (v) => (!v ? "missing" : ["startup", "standard"].includes(v) ? "ok" : "invalid"),
      fix: "Set tax rate type: 'startup' (5% for first 5 years) or 'standard' (15%)",
    },
    {
      id: "activity_start_year",
      label: "Activity Start Year",
      getValue: (p) => p?.activity_start_year?.toString() || null,
      validate: (v) => {
        if (!v) return "missing";
        const y = parseInt(v, 10);
        return y >= 1970 && y <= 2100 ? "ok" : "invalid";
      },
      fix: "Provide the year your activity started",
    },
    {
      id: "revenue_basis",
      label: "Revenue Basis",
      getValue: (p) => p?.revenue_basis || null,
      validate: (v) => (!v ? "missing" : ["collected", "invoiced"].includes(v) ? "ok" : "invalid"),
      fix: "Set revenue basis: 'collected' (cash basis) or 'invoiced'",
    },
    {
      id: "pec",
      label: "PEC Email",
      getValue: (p) => p?.pec || null,
      validate: (v) => (!v ? "ok" : v.includes("@") ? "ok" : "invalid"),
      fix: "PEC is optional, but if provided it must be a valid email address",
    },
    {
      id: "codice_destinatario",
      label: "SDI Code",
      getValue: (p) => p?.codice_destinatario || null,
      validate: (v) => (!v ? "missing" : /^[A-Z0-9]{7}$/i.test(v) ? "ok" : "invalid"),
      fix: "Set SDI code (7 characters, usually '0000000' if using PEC)",
    },
    {
      id: "inps_scheme",
      label: "INPS Scheme",
      getValue: (p) => p?.inps_scheme || null,
      validate: (v) =>
        !v
          ? "missing"
          : v === "gestione_separata"
            ? "ok"
            : "invalid",
      fix: "Set INPS scheme: 'gestione_separata' (only supported scheme)",
    },
    {
      id: "indirizzo",
      label: "Address",
      getValue: (p) => {
        if (!p?.indirizzo) return null;
        const a = p.indirizzo;
        if (!a.via || !a.cap || !a.comune || !a.provincia || !a.nazione) return null;
        return `${a.via}, ${a.cap} ${a.comune} (${a.provincia}), ${a.nazione}`;
      },
      validate: (v) => {
        if (!v) return "missing";
        // Basic check that address looks complete
        return v.length > 10 ? "ok" : "invalid";
      },
      fix: "Provide complete address: via, CAP, comune, provincia, nazione",
    },
  ];

  // Run all checks
  let missingCount = 0;
  let invalidCount = 0;

  for (const check of checks) {
    const value = check.getValue(profile);
    const status = check.validate(value);

    if (status === "missing") missingCount++;
    if (status === "invalid") invalidCount++;

    checklist.push({
      id: check.id,
      label: check.label,
      status,
      value: status === "ok" ? value : null,
      fix: status !== "ok" ? check.fix : null,
    });
  }

  const ready = missingCount === 0 && invalidCount === 0;

  let summary: string;
  if (ready) {
    summary = "Profile is complete and ready to use.";
  } else if (!profile) {
    summary = `Profile not found. ${checks.length} fields need to be configured.`;
  } else {
    const issues: string[] = [];
    if (missingCount > 0) issues.push(`${missingCount} missing`);
    if (invalidCount > 0) issues.push(`${invalidCount} invalid`);
    summary = `Profile incomplete: ${issues.join(", ")} field(s).`;
  }

  const result = {
    ready,
    checklist,
    missing_count: missingCount,
    invalid_count: invalidCount,
    summary,
  };

  return wrapToolOutput("profile_readiness_check", {}, result);
}

