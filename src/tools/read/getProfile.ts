/**
 * Get Profile Tool
 *
 * Returns the current profile from profile.json with validation status.
 *
 * Per plan:
 * - Read tool (safe, no approval needed)
 * - Returns Profile + validation status
 */

import { readFileSync, existsSync } from "node:fs";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { Profile, ToolOutput } from "../../types/index";
import { PROFILE_PATH } from "../../config/paths";

export interface GetProfileResult extends ToolOutput {
  profile: Profile | null;
  exists: boolean;
  validation_errors: string[];
  error: string | null;
}

/**
 * Validate profile against required fields
 */
function validateProfile(profile: Partial<Profile>): string[] {
  const errors: string[] = [];

  // Required string fields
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

  // Coefficient
  if (
    profile.coefficient === undefined ||
    profile.coefficient === null ||
    typeof profile.coefficient !== "number"
  ) {
    errors.push("Coefficient is required");
  } else if (profile.coefficient < 0 || profile.coefficient > 1) {
    errors.push("Coefficient must be between 0 and 1");
  }

  // Regime
  if (!profile.regime) {
    errors.push("Regime is required");
  } else if (!["forfettario", "ordinario"].includes(profile.regime)) {
    errors.push("Regime must be 'forfettario' or 'ordinario'");
  }

  // Tax rate type
  if (!profile.tax_rate_type) {
    errors.push("Tax rate type is required");
  } else if (!["startup", "standard"].includes(profile.tax_rate_type)) {
    errors.push("Tax rate type must be 'startup' or 'standard'");
  }

  // Activity start year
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

  // Revenue basis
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

  // INPS scheme
  if (!profile.inps_scheme) {
    errors.push("INPS scheme is required");
  } else if (profile.inps_scheme !== "gestione_separata") {
    errors.push("INPS scheme must be 'gestione_separata' (only supported scheme)");
  }

  // Address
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
 * Get the current profile
 *
 * Returns the full profile.json contents with validation status.
 */
export function getProfile(): GetProfileResult {
  if (!existsSync(PROFILE_PATH)) {
    const result = {
      profile: null,
      exists: false,
      validation_errors: ["Profile file does not exist"],
      error: null,
    };
    return wrapToolOutput("get_profile", {}, result);
  }

  try {
    const content = readFileSync(PROFILE_PATH, "utf-8");
    const profile = JSON.parse(content) as Profile;
    const validationErrors = validateProfile(profile);

    const result = {
      profile,
      exists: true,
      validation_errors: validationErrors,
      error: null,
    };
    return wrapToolOutput("get_profile", {}, result);
  } catch (err) {
    const result = {
      profile: null,
      exists: true,
      validation_errors: [],
      error: `Failed to read profile: ${err}`,
    };
    return wrapToolOutput("get_profile", {}, result);
  }
}

export { validateProfile };

