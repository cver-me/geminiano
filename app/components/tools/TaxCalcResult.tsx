"use client";

import { ToolResultCard, formatCurrency, formatPercent } from "./ToolResultCard";

interface TaxCalcData {
  gross_revenue: string;
  coefficient: number;
  tax_rate: number;
  inps_paid: string;
  taxable_base_before_inps: string;
  inps_deductible: string;
  taxable_base: string;
  substitute_tax: string;
  net_after_tax: string;
  effective_tax_rate: string;
  _result_id?: string;
}

interface TaxCalcResultProps {
  data: TaxCalcData;
  state:
    | "input-streaming"
    | "input-available"
    | "output-available"
    | "output-error"
    ;
}

/**
 * Semantic display for tax_calc_forfettario tool results.
 * Shows a breakdown table with the forfettario tax calculation.
 */
export function TaxCalcResult({ data, state }: TaxCalcResultProps) {
  const isComplete = state === "output-available";
  if (!isComplete) {
    return (
      <ToolResultCard toolName="tax_calc_forfettario" state={state} icon="🧮">
        <div className="tool-loading">Calculating taxes...</div>
      </ToolResultCard>
    );
  }

  return (
    <ToolResultCard toolName="tax_calc_forfettario" state={state} icon="🧮">
      <div className="tax-calc-result">
        <table className="tax-table">
          <tbody>
            <tr className="tax-row">
              <td className="tax-label">Gross Revenue</td>
              <td className="tax-value">{formatCurrency(data.gross_revenue)}</td>
            </tr>
            <tr className="tax-row">
              <td className="tax-label">Coefficient</td>
              <td className="tax-value coefficient">{formatPercent(data.coefficient)}</td>
            </tr>
            <tr className="tax-row">
              <td className="tax-label">Taxable Base (before INPS)</td>
              <td className="tax-value">{formatCurrency(data.taxable_base_before_inps)}</td>
            </tr>
            <tr className="tax-row deduction">
              <td className="tax-label">INPS Deductible</td>
              <td className="tax-value negative">−{formatCurrency(data.inps_deductible)}</td>
            </tr>
            <tr className="tax-row">
              <td className="tax-label">Taxable Base</td>
              <td className="tax-value">{formatCurrency(data.taxable_base)}</td>
            </tr>
            <tr className="tax-row separator">
              <td colSpan={2}></td>
            </tr>
            <tr className="tax-row highlight">
              <td className="tax-label">Substitute Tax ({formatPercent(data.tax_rate)})</td>
              <td className="tax-value tax-amount">{formatCurrency(data.substitute_tax)}</td>
            </tr>
            <tr className="tax-row">
              <td className="tax-label">Effective Rate</td>
              <td className="tax-value">{data.effective_tax_rate}</td>
            </tr>
            <tr className="tax-row total">
              <td className="tax-label">Net After Tax</td>
              <td className="tax-value net">{formatCurrency(data.net_after_tax)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </ToolResultCard>
  );
}

