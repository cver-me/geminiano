"use client";

import { ToolResultCard, formatCurrency } from "./ToolResultCard";

interface StateData {
  ytd_invoiced: string;
  ytd_collected: string;
  current_year: number;
  invoices_count: number;
  total_pending: string;
  inps_paid_ytd: string;
  last_invoice_number: number;
  _result_id?: string;
}

interface StatePolicyData {
  thresholds: {
    soft_cap: number;
    hard_cap: number;
    warning_threshold: number;
    revenue_basis: "collected" | "invoiced";
  };
  policy_hash: string;
  using_fallback: boolean;
  warnings: string[];
}

interface StateResultProps {
  data: StateData;
  state:
    | "input-streaming"
    | "input-available"
    | "output-available"
    | "output-error";
}

/**
 * Semantic display for get_state tool results.
 * Shows financial state as a dashboard-style card.
 */
export function StateResult({ data, state }: StateResultProps) {
  const dataRecord = data as unknown as Record<string, unknown>;

  // Handle nested structure: AI SDK v6 wraps result under output.state for get_state tool
  const actualData =
    dataRecord?.state &&
    typeof dataRecord.state === "object" &&
    dataRecord.state !== null
      ? (dataRecord.state as StateData)
      : data;

  const policy =
    dataRecord?.policy &&
    typeof dataRecord.policy === "object" &&
    dataRecord.policy !== null
      ? (dataRecord.policy as StatePolicyData)
      : null;

  const isComplete = state === "output-available";
  if (!isComplete) {
    return (
      <ToolResultCard toolName="get_state" state={state} icon="📋">
        <div className="tool-loading">Loading state...</div>
      </ToolResultCard>
    );
  }

  const pending = parseFloat(actualData?.total_pending || "0");
  const hasPending = pending > 0;

  const basis = policy?.thresholds?.revenue_basis;
  const softCap = policy?.thresholds?.soft_cap;
  const ytdForBasis =
    basis === "invoiced"
      ? parseFloat(actualData?.ytd_invoiced || "0")
      : parseFloat(actualData?.ytd_collected || "0");
  const softRemaining =
    typeof softCap === "number" && !Number.isNaN(ytdForBasis)
      ? softCap - ytdForBasis
      : null;

  return (
    <ToolResultCard toolName="get_state" state={state} icon="📋">
      <div className="state-result">
        <div className="state-grid">
          {/* Revenue Section */}
          <div className="state-section">
            <h4 className="section-title">
              Revenue {actualData?.current_year || new Date().getFullYear()}
            </h4>
            <div className="state-row primary">
              <span className="state-label">YTD Collected</span>
              <span className="state-value highlight">
                {formatCurrency(actualData?.ytd_collected)}
              </span>
            </div>
            <div className="state-row">
              <span className="state-label">YTD Invoiced</span>
              <span className="state-value">
                {formatCurrency(actualData?.ytd_invoiced)}
              </span>
            </div>
            <div className={`state-row ${hasPending ? "warning" : ""}`}>
              <span className="state-label">Pending</span>
              <span className={`state-value ${hasPending ? "pending" : ""}`}>
                {formatCurrency(actualData?.total_pending)}
              </span>
            </div>
          </div>

          {/* Activity Section */}
          <div className="state-section">
            <h4 className="section-title">Activity</h4>
            <div className="state-row">
              <span className="state-label">Invoices</span>
              <span className="state-value">
                {actualData?.invoices_count ?? "—"}
              </span>
            </div>
            <div className="state-row">
              <span className="state-label">Last Invoice #</span>
              <span className="state-value mono">
                {actualData?.last_invoice_number ?? "—"}
              </span>
            </div>
            <div className="state-row">
              <span className="state-label">INPS Paid</span>
              <span className="state-value">
                {formatCurrency(actualData?.inps_paid_ytd)}
              </span>
            </div>
          </div>
        </div>

        {/* Threshold Quick Check */}
        <div className="state-threshold-hint">
          <span className="hint-label">Soft Cap Remaining:</span>
          <span className="hint-value">
            {softRemaining === null
              ? "—"
              : softRemaining <= 0
              ? "⚠️ EXCEEDED"
              : formatCurrency(softRemaining)}
          </span>
        </div>
      </div>
    </ToolResultCard>
  );
}
