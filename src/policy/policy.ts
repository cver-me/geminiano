/**
 * Policy API
 *
 * Typed helpers for accessing policy values from the rulepack.
 * This is the canonical interface for all layers to consume policy.
 *
 * Usage:
 * - Compute tools (reads): use lenient mode
 * - Write tools (mutations): use strict mode
 * - Prompts: use lenient mode with renderPolicySummary()
 */

import {
  loadRulepackStrict,
  loadRulepackLenient,
  getPolicyHash,
  type PolicyMode,
  type PolicyWarning,
} from "./rulepackLoader";

// ============================================================================
// Policy Result Types (typed per domain)
// ============================================================================

/** Base result for all policy accessors */
export interface PolicyResultBase {
  policyHash: string;
  warnings: PolicyWarning[];
}

/** Strict mode returns error or value */
export type PolicyStrictResult<T> =
  | ({ ok: true } & T & PolicyResultBase)
  | { ok: false; error: string; errorCode: string };

/** Lenient mode always returns value (possibly from fallback) */
export type PolicyLenientResult<T> = T &
  PolicyResultBase & {
    usingFallback: boolean;
  };

/** Combined result type based on mode */
export type PolicyResult<T, M extends PolicyMode> = M extends "strict"
  ? PolicyStrictResult<T>
  : PolicyLenientResult<T>;

// ============================================================================
// Threshold Policy
// ============================================================================

export interface ThresholdPolicyValues {
  softCap: number;
  hardCap: number;
  warningThreshold: number;
  revenueBasis: "collected" | "invoiced";
}

export function getThresholdPolicy(
  mode: "strict"
): PolicyStrictResult<ThresholdPolicyValues>;
export function getThresholdPolicy(
  mode: "lenient"
): PolicyLenientResult<ThresholdPolicyValues>;
export function getThresholdPolicy(
  mode: PolicyMode
): PolicyResult<ThresholdPolicyValues, typeof mode> {
  if (mode === "strict") {
    const result = loadRulepackStrict();
    if (!result.ok) {
      return { ok: false, error: result.error, errorCode: result.errorCode };
    }
    return {
      ok: true,
      softCap: result.rulepack.thresholds.soft_cap.amount,
      hardCap: result.rulepack.thresholds.hard_cap.amount,
      warningThreshold: result.rulepack.thresholds.warning_threshold.amount,
      revenueBasis: result.rulepack.thresholds.revenue_basis.default as
        | "collected"
        | "invoiced",
      policyHash: result.hash,
      warnings: result.warnings,
    };
  } else {
    const result = loadRulepackLenient();
    return {
      softCap: result.rulepack.thresholds.soft_cap.amount,
      hardCap: result.rulepack.thresholds.hard_cap.amount,
      warningThreshold: result.rulepack.thresholds.warning_threshold.amount,
      revenueBasis: result.rulepack.thresholds.revenue_basis.default as
        | "collected"
        | "invoiced",
      policyHash: result.hash,
      warnings: result.warnings,
      usingFallback: result.usingFallback,
    };
  }
}

// ============================================================================
// Bollo Policy
// ============================================================================

export interface BolloPolicyValues {
  threshold: number;
  bolloVirtuale: string;
  importoBollo: string;
}

export function getBolloPolicy(
  mode: "strict"
): PolicyStrictResult<BolloPolicyValues>;
export function getBolloPolicy(
  mode: "lenient"
): PolicyLenientResult<BolloPolicyValues>;
export function getBolloPolicy(
  mode: PolicyMode
): PolicyResult<BolloPolicyValues, typeof mode> {
  if (mode === "strict") {
    const result = loadRulepackStrict();
    if (!result.ok) {
      return { ok: false, error: result.error, errorCode: result.errorCode };
    }
    const bollo = result.rulepack.invoice_rules.bollo;
    return {
      ok: true,
      threshold: bollo.threshold,
      bolloVirtuale: bollo.xml_structure.BolloVirtuale,
      importoBollo: bollo.xml_structure.ImportoBollo,
      policyHash: result.hash,
      warnings: result.warnings,
    };
  } else {
    const result = loadRulepackLenient();
    const bollo = result.rulepack.invoice_rules.bollo;
    return {
      threshold: bollo.threshold,
      bolloVirtuale: bollo.xml_structure.BolloVirtuale,
      importoBollo: bollo.xml_structure.ImportoBollo,
      policyHash: result.hash,
      warnings: result.warnings,
      usingFallback: result.usingFallback,
    };
  }
}

// ============================================================================
// Substitute Tax Policy
// ============================================================================

export interface SubstituteTaxPolicyValues {
  rates: {
    startup: number;
    standard: number;
  };
  minimumForAcconti: number;
  scheduleStorico: Array<{
    id: string;
    month: number;
    day: number;
    description: string;
    portion?: number;
    base?: string;
    calculation?: string;
  }>;
}

export function getSubstituteTaxPolicy(
  mode: "strict"
): PolicyStrictResult<SubstituteTaxPolicyValues>;
export function getSubstituteTaxPolicy(
  mode: "lenient"
): PolicyLenientResult<SubstituteTaxPolicyValues>;
export function getSubstituteTaxPolicy(
  mode: PolicyMode
): PolicyResult<SubstituteTaxPolicyValues, typeof mode> {
  if (mode === "strict") {
    const result = loadRulepackStrict();
    if (!result.ok) {
      return { ok: false, error: result.error, errorCode: result.errorCode };
    }
    const subTax = result.rulepack.tax_calculation.substitute_tax;
    return {
      ok: true,
      rates: {
        startup: subTax.rates.startup.rate,
        standard: subTax.rates.standard.rate,
      },
      minimumForAcconti: subTax.payments.minimum_for_acconti,
      scheduleStorico: subTax.payments.schedule_storico,
      policyHash: result.hash,
      warnings: result.warnings,
    };
  } else {
    const result = loadRulepackLenient();
    const subTax = result.rulepack.tax_calculation.substitute_tax;
    return {
      rates: {
        startup: subTax.rates.startup.rate,
        standard: subTax.rates.standard.rate,
      },
      minimumForAcconti: subTax.payments.minimum_for_acconti,
      scheduleStorico: subTax.payments.schedule_storico,
      policyHash: result.hash,
      warnings: result.warnings,
      usingFallback: result.usingFallback,
    };
  }
}

// ============================================================================
// INPS Gestione Separata Policy
// ============================================================================

export interface InpsGestioneSeparataPolicyValues {
  ratesByYear: Record<string, number>;
  deadlines: Array<{
    month: number;
    day: number;
    description: string;
    portion: number;
    yearOffset?: number;
  }>;
}

export function getInpsGestioneSeparataPolicy(
  mode: "strict"
): PolicyStrictResult<InpsGestioneSeparataPolicyValues>;
export function getInpsGestioneSeparataPolicy(
  mode: "lenient"
): PolicyLenientResult<InpsGestioneSeparataPolicyValues>;
export function getInpsGestioneSeparataPolicy(
  mode: PolicyMode
): PolicyResult<InpsGestioneSeparataPolicyValues, typeof mode> {
  if (mode === "strict") {
    const result = loadRulepackStrict();
    if (!result.ok) {
      return { ok: false, error: result.error, errorCode: result.errorCode };
    }
    const gs = result.rulepack.tax_calculation.inps.gestione_separata;
    const ratesByYear: Record<string, number> = {};
    for (const [year, data] of Object.entries(gs.rates_by_year)) {
      ratesByYear[year] = data.rate;
    }
    return {
      ok: true,
      ratesByYear,
      deadlines: gs.deadlines.schedule.map((d) => ({
        month: d.month,
        day: d.day,
        description: d.description,
        portion: d.portion,
        yearOffset: d.year_offset,
      })),
      policyHash: result.hash,
      warnings: result.warnings,
    };
  } else {
    const result = loadRulepackLenient();
    const gs = result.rulepack.tax_calculation.inps.gestione_separata;
    const ratesByYear: Record<string, number> = {};
    for (const [year, data] of Object.entries(gs.rates_by_year)) {
      ratesByYear[year] = data.rate;
    }
    return {
      ratesByYear,
      deadlines: gs.deadlines.schedule.map((d) => ({
        month: d.month,
        day: d.day,
        description: d.description,
        portion: d.portion,
        yearOffset: d.year_offset,
      })),
      policyHash: result.hash,
      warnings: result.warnings,
      usingFallback: result.usingFallback,
    };
  }
}

// ============================================================================
// Invoice Compliance Policy (RF code, Natura, legal wording)
// ============================================================================

export interface InvoiceCompliancePolicyValues {
  regimeFiscale: string;
  vatNatura: string;
  vatAliquota: string;
  ritenuteRequired: boolean;
  legalWordingDefault: string;
  legalWordingTemplates: Array<{ id: string; text: string }>;
}

export function getInvoiceCompliancePolicy(
  mode: "strict"
): PolicyStrictResult<InvoiceCompliancePolicyValues>;
export function getInvoiceCompliancePolicy(
  mode: "lenient"
): PolicyLenientResult<InvoiceCompliancePolicyValues>;
export function getInvoiceCompliancePolicy(
  mode: PolicyMode
): PolicyResult<InvoiceCompliancePolicyValues, typeof mode> {
  if (mode === "strict") {
    const result = loadRulepackStrict();
    if (!result.ok) {
      return { ok: false, error: result.error, errorCode: result.errorCode };
    }
    const ir = result.rulepack.invoice_rules;
    const defaultTemplateId = ir.legal_wording.default_template;
    const defaultTemplate = ir.legal_wording.templates.find(
      (t) => t.id === defaultTemplateId
    );
    return {
      ok: true,
      regimeFiscale: ir.regime_fiscale.code,
      vatNatura: ir.vat.natura,
      vatAliquota: ir.vat.aliquota,
      ritenuteRequired: ir.ritenuta.required,
      legalWordingDefault:
        defaultTemplate?.text ?? ir.legal_wording.templates[0]?.text ?? "",
      legalWordingTemplates: ir.legal_wording.templates.map((t) => ({
        id: t.id,
        text: t.text,
      })),
      policyHash: result.hash,
      warnings: result.warnings,
    };
  } else {
    const result = loadRulepackLenient();
    const ir = result.rulepack.invoice_rules;
    const defaultTemplateId = ir.legal_wording.default_template;
    const defaultTemplate = ir.legal_wording.templates.find(
      (t) => t.id === defaultTemplateId
    );
    return {
      regimeFiscale: ir.regime_fiscale.code,
      vatNatura: ir.vat.natura,
      vatAliquota: ir.vat.aliquota,
      ritenuteRequired: ir.ritenuta.required,
      legalWordingDefault:
        defaultTemplate?.text ?? ir.legal_wording.templates[0]?.text ?? "",
      legalWordingTemplates: ir.legal_wording.templates.map((t) => ({
        id: t.id,
        text: t.text,
      })),
      policyHash: result.hash,
      warnings: result.warnings,
      usingFallback: result.usingFallback,
    };
  }
}

// ============================================================================
// XML Spec Policy
// ============================================================================

export interface XmlSpecPolicyValues {
  format: string;
  formatVersion: string;
  transmissionFormat: string;
  requiredNodes: {
    regimeFiscale: string;
    natura: string;
    aliquota: string;
    imposta: string;
  };
  bolloCondition: {
    threshold: number;
    bolloVirtuale: string;
    importoBollo: string;
  };
}

export function getXmlSpecPolicy(
  mode: "strict"
): PolicyStrictResult<XmlSpecPolicyValues>;
export function getXmlSpecPolicy(
  mode: "lenient"
): PolicyLenientResult<XmlSpecPolicyValues>;
export function getXmlSpecPolicy(
  mode: PolicyMode
): PolicyResult<XmlSpecPolicyValues, typeof mode> {
  if (mode === "strict") {
    const result = loadRulepackStrict();
    if (!result.ok) {
      return { ok: false, error: result.error, errorCode: result.errorCode };
    }
    const xs = result.rulepack.xml_spec;
    const bollo = result.rulepack.invoice_rules.bollo;
    return {
      ok: true,
      format: xs.format,
      formatVersion: xs.format_version,
      transmissionFormat: xs.transmission_format,
      requiredNodes: {
        regimeFiscale: xs.required_nodes_forfettario.RegimeFiscale,
        natura: xs.required_nodes_forfettario.Natura,
        aliquota: xs.required_nodes_forfettario.Aliquota,
        imposta: xs.required_nodes_forfettario.Imposta,
      },
      bolloCondition: {
        threshold: bollo.threshold,
        bolloVirtuale: xs.conditional_nodes.DatiBollo.content.BolloVirtuale,
        importoBollo: xs.conditional_nodes.DatiBollo.content.ImportoBollo,
      },
      policyHash: result.hash,
      warnings: result.warnings,
    };
  } else {
    const result = loadRulepackLenient();
    const xs = result.rulepack.xml_spec;
    const bollo = result.rulepack.invoice_rules.bollo;
    return {
      format: xs.format,
      formatVersion: xs.format_version,
      transmissionFormat: xs.transmission_format,
      requiredNodes: {
        regimeFiscale: xs.required_nodes_forfettario.RegimeFiscale,
        natura: xs.required_nodes_forfettario.Natura,
        aliquota: xs.required_nodes_forfettario.Aliquota,
        imposta: xs.required_nodes_forfettario.Imposta,
      },
      bolloCondition: {
        threshold: bollo.threshold,
        bolloVirtuale: xs.conditional_nodes.DatiBollo.content.BolloVirtuale,
        importoBollo: xs.conditional_nodes.DatiBollo.content.ImportoBollo,
      },
      policyHash: result.hash,
      warnings: result.warnings,
      usingFallback: result.usingFallback,
    };
  }
}

// ============================================================================
// Policy Summary (for prompts/UI)
// ============================================================================

export interface PolicySummary {
  regime: string;
  version: string;
  effectiveFrom: string;
  thresholds: {
    softCap: string;
    hardCap: string;
    warning: string;
  };
  bollo: {
    threshold: string;
    amount: string;
  };
  taxRates: {
    startup: string;
    standard: string;
  };
  compliance: {
    regimeFiscale: string;
    vatNatura: string;
  };
  freshness: {
    validatedOn: string;
    isStale: boolean;
  };
  policyHash: string;
  usingFallback: boolean;
  warnings: string[];
}

/**
 * Render a human-readable policy summary for prompts/UI.
 * Always uses lenient mode (suitable for display purposes).
 */
export function renderPolicySummary(): PolicySummary {
  const result = loadRulepackLenient();
  const rp = result.rulepack;

  return {
    regime: rp.regime,
    version: rp.version,
    effectiveFrom: rp.effective_from,
    thresholds: {
      softCap: `€${rp.thresholds.soft_cap.amount.toLocaleString()}`,
      hardCap: `€${rp.thresholds.hard_cap.amount.toLocaleString()}`,
      warning: `€${rp.thresholds.warning_threshold.amount.toLocaleString()}`,
    },
    bollo: {
      threshold: `€${rp.invoice_rules.bollo.threshold}`,
      amount: `€${rp.invoice_rules.bollo.xml_structure.ImportoBollo}`,
    },
    taxRates: {
      startup: `${(
        rp.tax_calculation.substitute_tax.rates.startup.rate * 100
      ).toFixed(0)}%`,
      standard: `${(
        rp.tax_calculation.substitute_tax.rates.standard.rate * 100
      ).toFixed(0)}%`,
    },
    compliance: {
      regimeFiscale: rp.invoice_rules.regime_fiscale.code,
      vatNatura: rp.invoice_rules.vat.natura,
    },
    freshness: {
      validatedOn: rp.freshness.validated_on,
      isStale: result.warnings.some((w) => w.code === "RULEPACK_STALE"),
    },
    policyHash: result.hash,
    usingFallback: result.usingFallback,
    warnings: result.warnings.map((w) => w.message),
  };
}

// ============================================================================
// Re-exports
// ============================================================================

export {
  getPolicyHash,
  type PolicyMode,
  type PolicyWarning,
} from "./rulepackLoader";
