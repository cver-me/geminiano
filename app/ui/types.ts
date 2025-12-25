// Shared types for the UI components

export interface StatusData {
  state: {
    ytd_invoiced: string;
    ytd_collected: string;
    current_year: number;
    invoices_count: number;
    total_pending: string;
    inps_paid_ytd: string;
    last_invoice_number: number;
  } | null;
  error: string | null;
}

export interface ProfileCheckItem {
  id: string;
  label: string;
  status: "ok" | "missing" | "invalid";
  value: string | null;
  fix: string | null;
}

export interface ProfileData {
  profile: Record<string, unknown> | null;
  exists: boolean;
  checklist: ProfileCheckItem[];
  ready: boolean;
  error: string | null;
}

// Tool invocation types for approval flow
export type ToolUIPartState =
  | "input-streaming"
  | "input-available"
  | "output-available"
  | "output-error"
  | "approval-requested"
  | "approval-responded";

export type ToolUIPartLike = {
  type: string; // tool-{toolName}
  toolCallId?: string;
  state?: ToolUIPartState;
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  errorText?: string;
  approval?: { id: string; approved?: boolean; reason?: string };
};

// Types for batch import
export interface ImportPreview {
  id: string;
  fileName: string;
  success: boolean;
  error?: string;
  preview?: {
    invoice_number: string;
    year: number;
    issue_date: string;
    total: string;
    client_name: string;
    client_id: string;
    description: string;
    bollo: string;
    natura: string;
  };
  validation_warnings: string[];
  xml_content: string;
}

