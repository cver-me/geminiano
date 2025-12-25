"use client";

import { formatToolName } from "../../components/tools";

// Tool Approval Card Component
export function ToolApprovalCard({
  toolName,
  input,
  onApprove,
  onDeny,
}: {
  toolName: string;
  input: Record<string, unknown>;
  approvalId: string;
  onApprove: () => void;
  onDeny: () => void;
}) {
  // Extract preview data from input
  const changes = (input.changes as string[]) || [];
  const preview = input.preview as Record<string, unknown> | undefined;
  const warning = input.warning as string | undefined;

  return (
    <div className="approval-card">
      <div className="approval-header">
        <span className="approval-icon">⚠️</span>
        <span className="approval-title">
          Approvare {formatToolName(toolName)}?
        </span>
      </div>

      {/* Show what will change */}
      {changes.length > 0 && (
        <div className="approval-changes">
          <div className="changes-label">Cosa cambierà:</div>
          <ul className="changes-list">
            {changes.map((change, i) => (
              <li key={i}>{change}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Show preview data */}
      {preview && (
        <div className="approval-preview">
          <div className="preview-label">Anteprima:</div>
          <pre className="preview-data">{JSON.stringify(preview, null, 2)}</pre>
        </div>
      )}

      {/* Show warning if any */}
      {warning && <div className="approval-warning">{warning}</div>}

      {/* Action buttons */}
      <div className="approval-actions">
        <button className="approve-btn" onClick={onApprove}>
          Approva
        </button>
        <button className="deny-btn" onClick={onDeny}>
          Rifiuta
        </button>
      </div>

      <style jsx>{`
        .approval-card {
          background: var(--bg-tertiary);
          border: 2px solid var(--accent-gold);
          border-radius: 8px;
          padding: 1rem;
          margin: 0.75rem 0;
        }

        .approval-header {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          margin-bottom: 0.75rem;
        }

        .approval-icon {
          font-size: 1.2rem;
        }

        .approval-title {
          font-family: var(--font-mono);
          font-weight: 600;
          color: var(--accent-gold);
        }

        .approval-changes {
          margin-bottom: 0.75rem;
        }

        .changes-label,
        .preview-label {
          font-family: var(--font-mono);
          font-size: 0.75rem;
          color: var(--text-muted);
          text-transform: uppercase;
          letter-spacing: 0.05em;
          margin-bottom: 0.25rem;
        }

        .changes-list {
          margin: 0;
          padding-left: 1.25rem;
          color: var(--text-secondary);
        }

        .changes-list li {
          margin-bottom: 0.25rem;
        }

        .approval-preview {
          margin-bottom: 0.75rem;
        }

        .preview-data {
          background: var(--bg-primary);
          border: 1px solid var(--border-default);
          border-radius: 4px;
          padding: 0.5rem;
          margin: 0;
          font-family: var(--font-mono);
          font-size: 0.8rem;
          color: var(--text-secondary);
          overflow-x: auto;
          max-height: 150px;
          overflow-y: auto;
        }

        .approval-warning {
          background: rgba(166, 124, 0, 0.1);
          border: 1px solid var(--accent-gold-dim);
          border-radius: 4px;
          padding: 0.5rem 0.75rem;
          margin-bottom: 0.75rem;
          font-size: 0.85rem;
          color: var(--accent-gold);
        }

        .approval-actions {
          display: flex;
          gap: 0.5rem;
        }

        .approve-btn,
        .deny-btn {
          flex: 1;
          font-family: var(--font-mono);
          font-size: 0.85rem;
          padding: 0.5rem 1rem;
          border-radius: 6px;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .approve-btn {
          background: var(--accent-gold);
          border: none;
          color: var(--bg-primary);
        }

        .approve-btn:hover {
          background: var(--accent-gold-bright);
        }

        .deny-btn {
          background: transparent;
          border: 1px solid var(--border-default);
          color: var(--text-secondary);
        }

        .deny-btn:hover {
          border-color: var(--error);
          color: var(--error);
        }
      `}</style>
    </div>
  );
}

