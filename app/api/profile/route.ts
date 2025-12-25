/**
 * Profile API Route
 *
 * GET: Returns current profile + validation status
 * PUT: Updates profile (merge or replace)
 *
 * Per plan: Power the UI profile setup panel with server-side validation.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Profile } from "@/types/index";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROFILE_PATH = "./data/config/profile.json";

interface ProfileCheckItem {
  id: string;
  label: string;
  status: "ok" | "missing" | "invalid";
  value: string | null;
  fix: string | null;
}

interface ProfileResponse {
  profile: Profile | null;
  exists: boolean;
  validation_errors: string[];
  checklist: ProfileCheckItem[];
  ready: boolean;
  error: string | null;
  timestamp: string;
}

/**
 * Validate profile fields
 */
function validateProfile(profile: Partial<Profile>): string[] {
  const errors: string[] = [];

  const requiredStrings: Array<{
    key: keyof Profile;
    label: string;
    pattern?: RegExp;
  }> = [
      { key: "partita_iva", label: "Partita IVA", pattern: /^\d{11}$/ },
      {
        key: "codice_fiscale",
        label: "Codice Fiscale",
        pattern: /^[A-Z0-9]{16}$/i,
      },
      { key: "denominazione", label: "Denominazione" },
      { key: "nome", label: "Nome" },
      { key: "cognome", label: "Cognome" },
      {
        key: "ateco_code",
        label: "Codice ATECO",
        pattern: /^\d{2}\.\d{2}\.\d{2}$/,
      },
      {
        key: "codice_destinatario",
        label: "Codice Destinatario SDI",
        pattern: /^[A-Z0-9]{7}$/i,
      },
    ];

  for (const field of requiredStrings) {
    const value = profile[field.key];
    if (!value || (typeof value === "string" && value.trim() === "")) {
      errors.push(`${field.label} is required`);
    } else if (
      field.pattern &&
      typeof value === "string" &&
      !field.pattern.test(value)
    ) {
      errors.push(`${field.label} has invalid format`);
    }
  }

  if (
    profile.coefficient === undefined ||
    profile.coefficient === null ||
    typeof profile.coefficient !== "number"
  ) {
    errors.push("Coefficient is required");
  } else if (profile.coefficient < 0 || profile.coefficient > 1) {
    errors.push("Coefficient must be between 0 and 1");
  }

  if (!profile.regime) {
    errors.push("Regime is required");
  } else if (!["forfettario", "ordinario"].includes(profile.regime)) {
    errors.push("Regime must be 'forfettario' or 'ordinario'");
  }

  if (!profile.tax_rate_type) {
    errors.push("Tax rate type is required");
  } else if (!["startup", "standard"].includes(profile.tax_rate_type)) {
    errors.push("Tax rate type must be 'startup' or 'standard'");
  }

  if (
    profile.activity_start_year === undefined ||
    profile.activity_start_year === null
  ) {
    errors.push("Activity start year is required");
  } else if (
    profile.activity_start_year < 1970 ||
    profile.activity_start_year > 2100
  ) {
    errors.push("Activity start year is out of valid range");
  }

  if (!profile.revenue_basis) {
    errors.push("Revenue basis is required");
  } else if (!["collected", "invoiced"].includes(profile.revenue_basis)) {
    errors.push("Revenue basis must be 'collected' or 'invoiced'");
  }

  // PEC is optional, but if provided it must look like an email
  if (typeof profile.pec === "string" && profile.pec.trim() !== "") {
    if (!profile.pec.includes("@")) {
      errors.push("PEC has invalid format");
    }
  }

  if (!profile.inps_scheme) {
    errors.push("INPS scheme is required");
  } else if (profile.inps_scheme !== "gestione_separata") {
    errors.push(
      "INPS scheme must be 'gestione_separata' (only supported scheme)"
    );
  }

  if (!profile.indirizzo) {
    errors.push("Address (indirizzo) is required");
  } else {
    const addr = profile.indirizzo;
    if (!addr.via) errors.push("Address: via is required");
    if (!addr.cap || !/^\d{5}$/.test(addr.cap))
      errors.push("Address: CAP must be 5 digits");
    if (!addr.comune) errors.push("Address: comune is required");
    if (!addr.provincia || !/^[A-Z]{2}$/i.test(addr.provincia))
      errors.push("Address: provincia must be 2 letters");
    if (!addr.nazione) errors.push("Address: nazione is required");
  }

  return errors;
}

/**
 * Generate readiness checklist
 */
function generateChecklist(
  profile: Partial<Profile> | null
): ProfileCheckItem[] {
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
        validate: (v) =>
          !v ? "missing" : /^[A-Z0-9]{16}$/i.test(v) ? "ok" : "invalid",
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
        id: "ateco_code",
        label: "ATECO Code",
        getValue: (p) => p?.ateco_code || null,
        validate: (v) =>
          !v ? "missing" : /^\d{2}\.\d{2}\.\d{2}$/.test(v) ? "ok" : "invalid",
        fix: "Provide your ATECO code (format: XX.XX.XX)",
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
        fix: "Set coefficient based on ATECO (0.40-0.86)",
      },
      {
        id: "regime",
        label: "Tax Regime",
        getValue: (p) => p?.regime || null,
        validate: (v) =>
          !v
            ? "missing"
            : ["forfettario", "ordinario"].includes(v)
              ? "ok"
              : "invalid",
        fix: "Set regime to 'forfettario' or 'ordinario'",
      },
      {
        id: "tax_rate_type",
        label: "Tax Rate",
        getValue: (p) => p?.tax_rate_type || null,
        validate: (v) =>
          !v ? "missing" : ["startup", "standard"].includes(v) ? "ok" : "invalid",
        fix: "Set tax rate: 'startup' (5%) or 'standard' (15%)",
      },
      {
        id: "revenue_basis",
        label: "Revenue Basis",
        getValue: (p) => p?.revenue_basis || null,
        validate: (v) =>
          !v
            ? "missing"
            : ["collected", "invoiced"].includes(v)
              ? "ok"
              : "invalid",
        fix: "Set revenue basis: 'collected' (cash basis) or 'invoiced'",
      },
      {
        id: "inps_scheme",
        label: "INPS Scheme",
        getValue: (p) => p?.inps_scheme || null,
        validate: (v) =>
          !v ? "missing" : v === "gestione_separata" ? "ok" : "invalid",
        fix: "Set INPS scheme to 'gestione_separata' (only supported scheme)",
      },
      {
        id: "codice_destinatario",
        label: "SDI Code",
        getValue: (p) => p?.codice_destinatario || null,
        validate: (v) =>
          !v ? "missing" : /^[A-Z0-9]{7}$/i.test(v) ? "ok" : "invalid",
        fix: "Set SDI code (7 characters, often '0000000')",
      },
      {
        id: "indirizzo",
        label: "Address",
        getValue: (p) => {
          if (!p?.indirizzo) return null;
          const a = p.indirizzo;
          if (!a.via || !a.cap || !a.comune || !a.provincia || !a.nazione)
            return null;
          return `${a.via}, ${a.cap} ${a.comune} (${a.provincia})`;
        },
        validate: (v) => (!v ? "missing" : v.length > 10 ? "ok" : "invalid"),
        fix: "Provide complete address",
      },
    ];

  return checks.map((check) => {
    const value = check.getValue(profile);
    const status = check.validate(value);
    return {
      id: check.id,
      label: check.label,
      status,
      value: status === "ok" ? value : null,
      fix: status !== "ok" ? check.fix : null,
    };
  });
}

export async function GET(): Promise<Response> {
  const response: ProfileResponse = {
    profile: null,
    exists: false,
    validation_errors: [],
    checklist: [],
    ready: false,
    error: null,
    timestamp: new Date().toISOString(),
  };

  try {
    if (existsSync(PROFILE_PATH)) {
      const content = readFileSync(PROFILE_PATH, "utf-8");
      response.profile = JSON.parse(content) as Profile;
      response.exists = true;
      response.validation_errors = validateProfile(response.profile);
    }

    response.checklist = generateChecklist(response.profile);
    response.ready = response.checklist.every((c) => c.status === "ok");
  } catch (err) {
    response.error = `Failed to read profile: ${err instanceof Error ? err.message : err
      }`;
  }

  return new Response(JSON.stringify(response), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

interface ProfileUpdateRequest {
  profile: Partial<Profile>;
  replace?: boolean;
}

export async function PUT(req: Request): Promise<Response> {
  try {
    const { profile: updates, replace = false }: ProfileUpdateRequest =
      await req.json();

    // Load existing profile
    let existingProfile: Partial<Profile> = {};
    if (existsSync(PROFILE_PATH) && !replace) {
      try {
        existingProfile = JSON.parse(
          readFileSync(PROFILE_PATH, "utf-8")
        ) as Partial<Profile>;
      } catch {
        existingProfile = {};
      }
    }

    // Merge or replace
    let newProfile: Partial<Profile>;
    if (replace) {
      newProfile = { ...updates };
    } else {
      const mergedIndirizzo = updates.indirizzo
        ? { ...existingProfile.indirizzo, ...updates.indirizzo }
        : existingProfile.indirizzo;

      newProfile = {
        ...existingProfile,
        ...updates,
        indirizzo: mergedIndirizzo,
      };
    }

    // Add schema reference (using object spread to avoid type errors)
    const profileWithSchema = {
      $schema: "./profile.schema.json",
      ...newProfile,
    };

    // Ensure directory exists
    const dir = dirname(PROFILE_PATH);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    // Save
    writeFileSync(PROFILE_PATH, JSON.stringify(profileWithSchema, null, 2));

    // Return updated profile with validation
    const validationErrors = validateProfile(newProfile as Profile);
    const checklist = generateChecklist(newProfile);

    return new Response(
      JSON.stringify({
        success: true,
        profile: newProfile,
        validation_errors: validationErrors,
        checklist,
        ready: checklist.every((c) => c.status === "ok"),
        timestamp: new Date().toISOString(),
      }),
      {
        headers: { "Content-Type": "application/json" },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        success: false,
        error: `Failed to update profile: ${err instanceof Error ? err.message : err
          }`,
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
}
