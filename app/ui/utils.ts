// Helper utilities for the UI components

// Helper to detect if text is JSON
export function isJsonString(str: string): boolean {
  const trimmed = str.trim();
  return (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  );
}

// Check if text is a tool summary JSON (should be hidden when tool parts exist)
export function isToolSummaryJson(text: string): boolean {
  if (!isJsonString(text)) return false;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    return (
      parsed &&
      typeof parsed === "object" &&
      ("invoice_preview" in parsed ||
        "threshold_check" in parsed ||
        "bollo_check" in parsed)
    );
  } catch {
    return false;
  }
}

// Format key names (snake_case → Title Case)
export function formatKeyName(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

