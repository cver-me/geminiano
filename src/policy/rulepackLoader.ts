/**
 * Rulepack Loader
 *
 * Single entry point for loading the rulepack with strict vs lenient modes.
 *
 * - Strict mode: Returns parsed rulepack or error (for writes)
 * - Lenient mode: Returns rulepack or fallback with warnings (for reads/previews)
 *
 * This is the ONLY place in the codebase allowed to read RULEPACK_PATH directly.
 * All other layers must consume policy through the Policy API.
 */

import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { RULEPACK_PATH } from "../config/paths";

// ============================================================================
// Rulepack Types (derived from rulepack.schema.json)
// ============================================================================

export interface RulepackFreshness {
  validated_on: string;
  sources_checked: string[];
  max_age_days_recommended: number;
  next_review_trigger: string;
}

export interface RulepackThresholds {
  revenue_basis: { default: string; description: string };
  soft_cap: { amount: number; currency: string; effect: string };
  hard_cap: { amount: number; currency: string; effect: string };
  warning_threshold: { amount: number; currency: string; effect: string };
}

export interface RulepackBollo {
  threshold: number;
  currency: string;
  implementation: string;
  xml_element: string;
  xml_structure: {
    BolloVirtuale: string;
    ImportoBollo: string;
  };
}

export interface RulepackLegalWording {
  required: boolean;
  templates: Array<{ id: string; text: string; note?: string }>;
  default_template: string;
  placement: { preferred: string; alternative: string };
}

export interface RulepackInvoiceRules {
  regime_fiscale: { code: string; description: string };
  vat: { aliquota: string; natura: string; natura_description: string };
  ritenuta: { required: boolean; omit_block: boolean };
  bollo: RulepackBollo;
  legal_wording: RulepackLegalWording;
  numbering: {
    scope: string;
    assignment_timing: string;
    gaps_allowed: boolean;
    year_reset: boolean;
  };
}

export interface RulepackXmlSpec {
  format: string;
  format_version: string;
  transmission_format: string;
  required_nodes_forfettario: {
    RegimeFiscale: string;
    Natura: string;
    Aliquota: string;
    Imposta: string;
  };
  conditional_nodes: {
    DatiBollo: {
      condition: string;
      content: { BolloVirtuale: string; ImportoBollo: string };
    };
  };
}

export interface RulepackSubstituteTaxRates {
  startup: { rate: number; percentage?: string; duration_years?: number };
  standard: { rate: number; percentage?: string };
}

export interface RulepackSubstituteTaxScheduleItem {
  id: string;
  month: number;
  day: number;
  description: string;
  portion?: number;
  base?: string;
  calculation?: string;
}

export interface RulepackSubstituteTaxPayments {
  minimum_for_acconti: number;
  schedule_storico: RulepackSubstituteTaxScheduleItem[];
}

export interface RulepackInpsDeadlineItem {
  month: number;
  day: number;
  description: string;
  portion: number;
  year_offset?: number;
}

export interface RulepackGestioneSeparata {
  description: string;
  rates_by_year: Record<string, { rate: number }>;
  deadlines: {
    type: string;
    schedule: RulepackInpsDeadlineItem[];
  };
}

export interface RulepackTaxCalculation {
  substitute_tax: {
    rates: RulepackSubstituteTaxRates;
    base: string;
    payments: RulepackSubstituteTaxPayments;
  };
  inps: {
    note: string;
    gestione_separata: RulepackGestioneSeparata;
  };
  coefficient: {
    note: string;
    examples: Record<string, number>;
  };
}

export interface Rulepack {
  rulepack_id: string;
  version: string;
  effective_from: string;
  regime: string;
  source_authority: string;
  freshness: RulepackFreshness;
  thresholds: RulepackThresholds;
  invoice_rules: RulepackInvoiceRules;
  xml_spec: RulepackXmlSpec;
  tax_calculation: RulepackTaxCalculation;
  error_codes: Record<string, { severity: string; message: string }>;
}

// ============================================================================
// Load Modes
// ============================================================================

export type PolicyMode = "strict" | "lenient";

export type PolicyWarningCode =
  | "RULEPACK_MISSING"
  | "RULEPACK_PARSE_ERROR"
  | "RULEPACK_STALE"
  | "USING_FALLBACK";

export interface PolicyWarning {
  code: PolicyWarningCode;
  message: string;
}

// ============================================================================
// Strict Load Result
// ============================================================================

export interface RulepackStrictSuccess {
  ok: true;
  rulepack: Rulepack;
  hash: string;
  warnings: PolicyWarning[]; // Can still have warnings (e.g., stale)
}

export interface RulepackStrictError {
  ok: false;
  error: string;
  errorCode: PolicyWarningCode;
}

export type RulepackStrictResult = RulepackStrictSuccess | RulepackStrictError;

// ============================================================================
// Lenient Load Result
// ============================================================================

export interface RulepackLenientResult {
  rulepack: Rulepack;
  hash: string;
  usingFallback: boolean;
  warnings: PolicyWarning[];
}

// ============================================================================
// Freshness Check
// ============================================================================

function daysSince(dateStr: string): number {
  const date = new Date(dateStr);
  const now = new Date();
  return Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
}

function checkFreshness(rulepack: Rulepack): PolicyWarning | null {
  const freshness = rulepack.freshness;
  if (!freshness?.validated_on) return null;

  const ageDays = daysSince(freshness.validated_on);
  const maxAgeDays = freshness.max_age_days_recommended ?? 90;

  if (ageDays > maxAgeDays) {
    return {
      code: "RULEPACK_STALE",
      message: `Rulepack validated ${ageDays} days ago (max recommended: ${maxAgeDays}). Verify rules are current.`,
    };
  }
  return null;
}

// ============================================================================
// Hash Computation
// ============================================================================

function computeHash(content: string): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

// ============================================================================
// Fallback Rulepack (centralized defaults)
// ============================================================================

/**
 * Centralized fallback rulepack - the ONLY place defaults exist.
 * These are based on 2024/2025 legal values but should be treated
 * as "emergency fallback" only.
 */
export const FALLBACK_RULEPACK: Rulepack = {
  rulepack_id: "fallback_v1",
  version: "0.0.0-fallback",
  effective_from: "2024-01-01",
  regime: "forfettario",
  source_authority: "Fallback defaults",
  freshness: {
    validated_on: "1970-01-01",
    sources_checked: [],
    max_age_days_recommended: 0,
    next_review_trigger: "IMMEDIATE - using fallback",
  },
  thresholds: {
    revenue_basis: {
      default: "collected",
      description: "Forfettario thresholds based on compensi percepiti",
    },
    soft_cap: { amount: 85000, currency: "EUR", effect: "exit_next_year" },
    hard_cap: {
      amount: 100000,
      currency: "EUR",
      effect: "immediate_cessation",
    },
    warning_threshold: {
      amount: 80000,
      currency: "EUR",
      effect: "warning_only",
    },
  },
  invoice_rules: {
    regime_fiscale: { code: "RF19", description: "Regime forfettario" },
    vat: {
      aliquota: "0.00",
      natura: "N2.2",
      natura_description: "Non soggette - altri casi",
    },
    ritenuta: { required: false, omit_block: true },
    bollo: {
      threshold: 77.47,
      currency: "EUR",
      implementation: "bollo_virtuale",
      xml_element: "DatiBollo",
      xml_structure: { BolloVirtuale: "SI", ImportoBollo: "2.00" },
    },
    legal_wording: {
      required: true,
      templates: [
        {
          id: "standard",
          text: "Operazione effettuata ai sensi dell'articolo 1, commi da 54 a 89, della Legge n. 190/2014 e successive modificazioni.",
        },
        {
          id: "with_ritenuta_exemption",
          text: "Operazione effettuata ai sensi dell'articolo 1, commi da 54 a 89, della Legge n. 190/2014 e successive modificazioni. Si richiede la non applicazione della ritenuta alla fonte a titolo d'acconto ai sensi del comma 67.",
        },
      ],
      default_template: "with_ritenuta_exemption",
      placement: { preferred: "Causale", alternative: "AltriDatiGestionali" },
    },
    numbering: {
      scope: "per_year_per_series",
      assignment_timing: "on_finalization",
      gaps_allowed: false,
      year_reset: true,
    },
  },
  xml_spec: {
    format: "FatturaPA",
    format_version: "1.2.2",
    transmission_format: "FPR12",
    required_nodes_forfettario: {
      RegimeFiscale: "RF19",
      Natura: "N2.2",
      Aliquota: "0.00",
      Imposta: "0.00",
    },
    conditional_nodes: {
      DatiBollo: {
        condition: "invoice_total > 77.47",
        content: { BolloVirtuale: "SI", ImportoBollo: "2.00" },
      },
    },
  },
  tax_calculation: {
    substitute_tax: {
      rates: {
        startup: { rate: 0.05, percentage: "5%", duration_years: 5 },
        standard: { rate: 0.15, percentage: "15%" },
      },
      base: "taxable_income_after_coefficient_and_inps",
      payments: {
        minimum_for_acconti: 257.52,
        schedule_storico: [
          {
            id: "saldo_prev_year",
            month: 6,
            day: 30,
            description: "Saldo imposta anno precedente",
            calculation: "prior_year_tax_due - prior_year_acconti_paid",
          },
          {
            id: "acconto_1",
            month: 6,
            day: 30,
            description: "Acconto imposta 1° rata (50%)",
            portion: 0.5,
            base: "prior_year_tax",
          },
          {
            id: "acconto_2",
            month: 11,
            day: 30,
            description: "Acconto imposta 2° rata (50%)",
            portion: 0.5,
            base: "prior_year_tax",
          },
        ],
      },
    },
    inps: {
      note: "INPS contribution rates by scheme",
      gestione_separata: {
        description: "For freelancers/consultants",
        rates_by_year: {
          "2024": { rate: 0.2607 },
          "2025": { rate: 0.2614 },
        },
        deadlines: {
          type: "acconto_saldo",
          schedule: [
            {
              month: 6,
              day: 30,
              description: "Acconto 1° rata (40%)",
              portion: 0.4,
            },
            {
              month: 11,
              day: 30,
              description: "Acconto 2° rata (40%)",
              portion: 0.4,
            },
            {
              month: 6,
              day: 30,
              description: "Saldo anno precedente (20%)",
              portion: 0.2,
              year_offset: 1,
            },
          ],
        },
      },
    },
    coefficient: {
      note: "Determined by ATECO code",
      examples: { "62.01.00": 0.67, "70.22.09": 0.78 },
    },
  },
  error_codes: {
    THRESHOLD_HARD_CAP: {
      severity: "block",
      message: "Invoice would exceed €100,000 hard cap",
    },
    THRESHOLD_SOFT_CAP: {
      severity: "requires_acknowledgement",
      message: "Invoice would exceed €85,000 soft cap",
    },
    MISSING_BOLLO: {
      severity: "reject",
      message: "Invoice > €77.47 requires DatiBollo",
    },
  },
};

const FALLBACK_HASH = computeHash(JSON.stringify(FALLBACK_RULEPACK));

// ============================================================================
// Loader Functions
// ============================================================================

let cachedRulepack: { rulepack: Rulepack; hash: string; raw: string } | null =
  null;

/**
 * Load rulepack in STRICT mode (for writes).
 *
 * Returns error if rulepack is missing or invalid.
 * Write operations MUST use this and fail on error.
 */
export function loadRulepackStrict(): RulepackStrictResult {
  if (!existsSync(RULEPACK_PATH)) {
    return {
      ok: false,
      error: `Rulepack not found at ${RULEPACK_PATH}. Write operations require a valid rulepack.`,
      errorCode: "RULEPACK_MISSING",
    };
  }

  try {
    const raw = readFileSync(RULEPACK_PATH, "utf-8");
    const rulepack = JSON.parse(raw) as Rulepack;
    const hash = computeHash(raw);

    // Cache for subsequent calls
    cachedRulepack = { rulepack, hash, raw };

    const freshnessWarning = checkFreshness(rulepack);
    if (freshnessWarning) {
      // Strict mode is for write operations: fail-closed if rulepack is stale.
      return {
        ok: false,
        error: freshnessWarning.message,
        errorCode: "RULEPACK_STALE",
      };
    }

    return { ok: true, rulepack, hash, warnings: [] };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to parse rulepack: ${err}`,
      errorCode: "RULEPACK_PARSE_ERROR",
    };
  }
}

/**
 * Load rulepack in LENIENT mode (for reads/previews).
 *
 * Returns rulepack (or fallback) with warnings.
 * Read/preview operations can continue with fallback.
 */
export function loadRulepackLenient(): RulepackLenientResult {
  const warnings: PolicyWarning[] = [];

  if (!existsSync(RULEPACK_PATH)) {
    warnings.push({
      code: "RULEPACK_MISSING",
      message: `Rulepack not found at ${RULEPACK_PATH}. Using fallback defaults.`,
    });
    warnings.push({
      code: "USING_FALLBACK",
      message:
        "Policy values may not reflect current legislation. Verify before year-end operations.",
    });
    return {
      rulepack: FALLBACK_RULEPACK,
      hash: FALLBACK_HASH,
      usingFallback: true,
      warnings,
    };
  }

  try {
    const raw = readFileSync(RULEPACK_PATH, "utf-8");
    const rulepack = JSON.parse(raw) as Rulepack;
    const hash = computeHash(raw);

    // Cache for subsequent calls
    cachedRulepack = { rulepack, hash, raw };

    const freshnessWarning = checkFreshness(rulepack);
    if (freshnessWarning) {
      warnings.push(freshnessWarning);
    }

    return { rulepack, hash, usingFallback: false, warnings };
  } catch (err) {
    warnings.push({
      code: "RULEPACK_PARSE_ERROR",
      message: `Failed to parse rulepack: ${err}. Using fallback defaults.`,
    });
    warnings.push({
      code: "USING_FALLBACK",
      message: "Policy values may not reflect current legislation.",
    });
    return {
      rulepack: FALLBACK_RULEPACK,
      hash: FALLBACK_HASH,
      usingFallback: true,
      warnings,
    };
  }
}

/**
 * Get the current policy hash (for audit trails).
 * Uses cached value if available, otherwise loads lenient.
 */
export function getPolicyHash(): string {
  if (cachedRulepack) {
    return cachedRulepack.hash;
  }
  return loadRulepackLenient().hash;
}

/**
 * Clear the cached rulepack (useful for testing).
 */
export function clearRulepackCache(): void {
  cachedRulepack = null;
}
