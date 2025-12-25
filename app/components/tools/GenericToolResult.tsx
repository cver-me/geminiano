"use client";

import { ToolResultCard } from "./ToolResultCard";

type ToolState =
  | "input-streaming"
  | "input-available"
  | "output-available"
  | "output-error";

function isComplete(state: ToolState): boolean {
  return state === "output-available";
}

interface GenericToolResultProps {
  toolName: string;
  data: Record<string, unknown>;
  state: ToolState;
}

/**
 * Fallback display for tools without a custom renderer.
 * Shows a collapsible JSON view with syntax highlighting.
 */
export function GenericToolResult({ toolName, data, state }: GenericToolResultProps) {
  if (!isComplete(state)) {
    return (
      <ToolResultCard toolName={toolName} state={state}>
        <div className="tool-loading">Processing...</div>
      </ToolResultCard>
    );
  }

  // Remove internal fields from display
  const displayData = Object.fromEntries(
    Object.entries(data).filter(([key]) => !key.startsWith("_"))
  );

  return (
    <ToolResultCard toolName={toolName} state={state} defaultExpanded={false}>
      <div className="generic-result">
        <pre className="json-display">
          {JSON.stringify(displayData, null, 2)}
        </pre>
      </div>
    </ToolResultCard>
  );
}

/**
 * Display for get_dashboard tool results (markdown content)
 */
export function DashboardResult({ data, state }: { data: Record<string, unknown>; state: ToolState }) {
  if (!isComplete(state)) {
    return (
      <ToolResultCard toolName="get_dashboard" state={state} icon="📊">
        <div className="tool-loading">Loading dashboard...</div>
      </ToolResultCard>
    );
  }

  const content = data.dashboard as string;

  return (
    <ToolResultCard toolName="get_dashboard" state={state} icon="📊">
      <div className="dashboard-result">
        <pre className="dashboard-content">{content}</pre>
      </div>
    </ToolResultCard>
  );
}
