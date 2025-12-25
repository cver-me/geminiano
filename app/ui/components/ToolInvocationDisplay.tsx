"use client";

import {
  TaxCalcResult,
  StateResult,
  GenericToolResult,
  DashboardResult,
} from "../../components/tools";

// Tool Invocation Display Component - Routes to semantic components
export function ToolInvocationDisplay({
  toolName,
  state,
  result,
}: {
  toolName: string;
  state:
    | "input-streaming"
    | "input-available"
    | "output-available"
    | "output-error";
  result?: Record<string, unknown>;
}) {
  // Route to semantic component based on tool name
  // Type assertions use unknown intermediate to satisfy TypeScript
  switch (toolName) {
    case "tax_calc_forfettario":
      return (
        <TaxCalcResult
          data={
            result as unknown as Parameters<typeof TaxCalcResult>[0]["data"]
          }
          state={state}
        />
      );
    case "get_state":
      return (
        <StateResult
          data={result as unknown as Parameters<typeof StateResult>[0]["data"]}
          state={state}
        />
      );
    case "get_dashboard":
      return <DashboardResult data={result || {}} state={state} />;
    default:
      // Fallback to generic JSON display for unknown tools
      return (
        <GenericToolResult
          toolName={toolName}
          data={result || {}}
          state={state}
        />
      );
  }
}

