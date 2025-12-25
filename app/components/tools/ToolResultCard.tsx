"use client";

import { useState, ReactNode } from "react";

interface ToolResultCardProps {
  toolName: string;
  icon?: string;
  state:
    | "input-streaming"
    | "input-available"
    | "output-available"
    | "output-error"
    ;
  children: ReactNode;
  defaultExpanded?: boolean;
}

/**
 * Base wrapper component for tool results.
 * Provides consistent header, collapsible behavior, and styling.
 */
export function ToolResultCard({
  toolName,
  icon,
  state,
  children,
  defaultExpanded = false,
}: ToolResultCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const isComplete = state === "output-available";
  const isLoading = state === "input-streaming" || state === "input-available";
  const isError = state === "output-error";

  return (
    <div className="tool-result-card">
      <div
        className="tool-result-header"
        onClick={() => setExpanded(!expanded)}
      >
        <span className="tool-result-icon">
          {icon || (isComplete ? "✓" : isError ? "⚠️" : isLoading ? "⏳" : "...")}
        </span>
        <span className="tool-result-name">{formatToolName(toolName)}</span>
        <span className="tool-result-expand">{expanded ? "▼" : "▶"}</span>
      </div>
      {expanded && <div className="tool-result-content">{children}</div>}
    </div>
  );
}

/**
 * Format tool name for display (snake_case → Title Case)
 */
export function formatToolName(name: string): string {
  return name
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Format currency for display (Italian locale)
 */
export function formatCurrency(value: string | number | undefined | null): string {
  if (value === undefined || value === null) {
    return "€—";
  }
  const num = typeof value === "string" ? parseFloat(value) : value;
  if (isNaN(num)) {
    return "€—";
  }
  return `€${num.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Format percentage for display
 */
export function formatPercent(value: number): string {
  return `${(value * 100).toFixed(0)}%`;
}

