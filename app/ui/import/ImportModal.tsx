"use client";

import type { ImportPreview } from "../types";

interface ImportModalProps {
  isOpen: boolean;
  loading: boolean;
  previews: ImportPreview[];
  onClose: () => void;
  onImportAll: () => void;
}

export function ImportModal({
  isOpen,
  loading,
  previews,
  onClose,
  onImportAll,
}: ImportModalProps) {
  if (!isOpen) return null;

  const successCount = previews.filter((p) => p.success).length;
  const errorCount = previews.filter((p) => !p.success).length;

  return (
    <div className="import-modal-overlay">
      <div className="import-modal">
        <div className="import-modal-header">
          <h3>Importa Fatture XML</h3>
          <button className="close-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="import-modal-content">
          {loading && previews.length === 0 ? (
            <div className="import-loading">Analisi in corso...</div>
          ) : (
            <>
              <div className="import-summary">
                {successCount} fatture pronte per l&apos;importazione
                {errorCount > 0 && (
                  <span className="import-errors">
                    , {errorCount} con errori
                  </span>
                )}
              </div>

              <div className="import-previews">
                {previews.map((preview) => (
                  <div
                    key={preview.id}
                    className={`import-preview-card ${
                      preview.success ? "" : "error"
                    }`}
                  >
                    <div className="preview-header">
                      <span className="preview-status">
                        {preview.success ? "✓" : "✗"}
                      </span>
                      <span className="preview-filename">
                        {preview.fileName}
                      </span>
                    </div>

                    {preview.success && preview.preview ? (
                      <div className="preview-details">
                        <div className="preview-row">
                          <span className="preview-label">Numero:</span>
                          <span>
                            {preview.preview.invoice_number}/
                            {preview.preview.year}
                          </span>
                        </div>
                        <div className="preview-row">
                          <span className="preview-label">Data:</span>
                          <span>{preview.preview.issue_date}</span>
                        </div>
                        <div className="preview-row">
                          <span className="preview-label">Importo:</span>
                          <span className="preview-amount">
                            {preview.preview.total}
                          </span>
                        </div>
                        <div className="preview-row">
                          <span className="preview-label">Cliente:</span>
                          <span>{preview.preview.client_name}</span>
                        </div>
                        {preview.validation_warnings.length > 0 && (
                          <div className="preview-warnings">
                            ⚠️ {preview.validation_warnings.join(", ")}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="preview-error">{preview.error}</div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="import-modal-footer">
          <button
            className="import-cancel-btn"
            onClick={onClose}
            disabled={loading}
          >
            Annulla
          </button>
          <button
            className="import-confirm-btn"
            onClick={onImportAll}
            disabled={loading || successCount === 0}
          >
            {loading ? "Importazione..." : `Importa ${successCount} fatture`}
          </button>
        </div>
      </div>

      <style jsx>{`
        .import-modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: rgba(0, 0, 0, 0.7);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
        }

        .import-modal {
          background: var(--bg-secondary);
          border: 1px solid var(--border-default);
          border-radius: 12px;
          width: 90%;
          max-width: 600px;
          max-height: 80vh;
          display: flex;
          flex-direction: column;
        }

        .import-modal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 1rem 1.5rem;
          border-bottom: 1px solid var(--border-default);
        }

        .import-modal-header h3 {
          font-family: var(--font-serif);
          font-size: 1.25rem;
          color: var(--accent-gold);
          margin: 0;
        }

        .close-btn {
          background: none;
          border: none;
          font-size: 1.5rem;
          color: var(--text-muted);
          cursor: pointer;
        }

        .close-btn:hover {
          color: var(--text-primary);
        }

        .import-modal-content {
          padding: 1rem 1.5rem;
          overflow-y: auto;
          flex: 1;
        }

        .import-loading {
          text-align: center;
          padding: 2rem;
          color: var(--text-secondary);
        }

        .import-summary {
          font-family: var(--font-mono);
          font-size: 0.9rem;
          color: var(--text-secondary);
          margin-bottom: 1rem;
        }

        .import-errors {
          color: var(--error);
        }

        .import-previews {
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }

        .import-preview-card {
          background: var(--bg-tertiary);
          border: 1px solid var(--border-default);
          border-radius: 8px;
          padding: 0.75rem 1rem;
        }

        .import-preview-card.error {
          border-color: var(--error);
          background: rgba(207, 34, 46, 0.1);
        }

        .preview-header {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          margin-bottom: 0.5rem;
        }

        .preview-status {
          font-size: 1rem;
        }

        .import-preview-card.error .preview-status {
          color: var(--error);
        }

        .preview-filename {
          font-family: var(--font-mono);
          font-size: 0.85rem;
          color: var(--text-primary);
        }

        .preview-details {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 0.25rem 1rem;
          font-size: 0.85rem;
        }

        .preview-row {
          display: flex;
          gap: 0.5rem;
        }

        .preview-label {
          color: var(--text-muted);
        }

        .preview-amount {
          color: var(--accent-gold);
          font-weight: 500;
        }

        .preview-warnings {
          grid-column: 1 / -1;
          margin-top: 0.5rem;
          font-size: 0.8rem;
          color: var(--warning);
        }

        .preview-error {
          color: var(--error);
          font-size: 0.85rem;
        }

        .import-modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 0.75rem;
          padding: 1rem 1.5rem;
          border-top: 1px solid var(--border-default);
        }

        .import-cancel-btn,
        .import-confirm-btn {
          font-family: var(--font-mono);
          font-size: 0.9rem;
          padding: 0.6rem 1.25rem;
          border-radius: 6px;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .import-cancel-btn {
          background: transparent;
          border: 1px solid var(--border-default);
          color: var(--text-secondary);
        }

        .import-cancel-btn:hover:not(:disabled) {
          border-color: var(--text-muted);
        }

        .import-confirm-btn {
          background: var(--accent-gold);
          border: none;
          color: var(--bg-primary);
        }

        .import-confirm-btn:hover:not(:disabled) {
          background: var(--accent-gold-bright);
        }

        .import-confirm-btn:disabled,
        .import-cancel-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
      `}</style>
    </div>
  );
}

