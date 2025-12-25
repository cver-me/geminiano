"use client";

import { useState, useEffect } from "react";
import type { ProfileData } from "../types";

interface ProfilePanelProps {
  profileData: ProfileData | null;
  loading: boolean;
  onUpdate: (updates: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}

export function ProfilePanel({
  profileData,
  loading,
  onUpdate,
  onClose,
}: ProfilePanelProps) {
  const [formData, setFormData] = useState<Record<string, unknown>>({});

  // Initialize form with profile data
  useEffect(() => {
    const base: Record<string, unknown> = {
      regime: "forfettario",
      tax_rate_type: "standard",
      inps_scheme: "gestione_separata",
      codice_destinatario: "0000000",
      activity_start_year: new Date().getFullYear(),
      revenue_basis: "collected",
      indirizzo: { nazione: "IT" },
    };

    if (!profileData?.profile) {
      setFormData(base);
      return;
    }

    const p = profileData.profile as Record<string, unknown>;
    const mergedIndirizzo = {
      ...(base.indirizzo as Record<string, unknown>),
      ...(p.indirizzo as Record<string, unknown>),
    };

    setFormData({
      ...base,
      ...p,
      indirizzo: mergedIndirizzo,
    });
  }, [profileData]);

  const handleInputChange = (field: string, value: string | number) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleAddressChange = (field: string, value: string) => {
    setFormData((prev) => ({
      ...prev,
      indirizzo: {
        ...(prev.indirizzo as Record<string, string>),
        [field]: value,
      },
    }));
  };

  const handleSave = async () => {
    await onUpdate(formData);
  };

  const checklist = profileData?.checklist || [];
  const ready = profileData?.ready ?? false;
  const issuesCount = checklist.filter((c) => c.status !== "ok").length;
  const checklistById = new Map(checklist.map((c) => [c.id, c]));
  const fieldStatus = (id: string) => checklistById.get(id)?.status;
  const fieldFix = (id: string) => checklistById.get(id)?.fix;

  return (
    <div className="profile-panel-overlay" onClick={onClose}>
      <div className="profile-panel" onClick={(e) => e.stopPropagation()}>
        <div className="profile-panel-header">
          <h3>⚙️ Impostazioni Profilo</h3>
          <button className="close-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="profile-panel-content">
          {/* Status indicator */}
          <div className={`profile-status ${ready ? "ready" : "incomplete"}`}>
            <span className="profile-status-icon">{ready ? "✓" : "⚠️"}</span>
            <span className="profile-status-text">
              {ready
                ? "Profilo completo e pronto all'uso"
                : `${issuesCount} campi da completare`}
            </span>
          </div>

          {/* Single setup form (always editable) */}
            <div className="profile-edit-form">
            <h4>Setup Profilo</h4>
              <div className="profile-form-grid">
                <div className="profile-form-group">
                  <label className="profile-form-label">Partita IVA</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("partita_iva") || ""}`}
                    value={(formData.partita_iva as string) || ""}
                  onChange={(e) => handleInputChange("partita_iva", e.target.value)}
                    placeholder="11 cifre"
                    maxLength={11}
                  />
                {fieldFix("partita_iva") && fieldStatus("partita_iva") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("partita_iva")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Codice Fiscale</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("codice_fiscale") || ""}`}
                    value={(formData.codice_fiscale as string) || ""}
                    onChange={(e) =>
                    handleInputChange("codice_fiscale", e.target.value.toUpperCase())
                    }
                    placeholder="16 caratteri"
                    maxLength={16}
                  />
                {fieldFix("codice_fiscale") &&
                  fieldStatus("codice_fiscale") !== "ok" && (
                    <div className="profile-form-hint">
                      {fieldFix("codice_fiscale")}
                    </div>
                  )}
                </div>
                <div className="profile-form-group full-width">
                  <label className="profile-form-label">Denominazione</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("denominazione") || ""}`}
                    value={(formData.denominazione as string) || ""}
                  onChange={(e) => handleInputChange("denominazione", e.target.value)}
                    placeholder="Nome attività"
                  />
                {fieldFix("denominazione") &&
                  fieldStatus("denominazione") !== "ok" && (
                    <div className="profile-form-hint">{fieldFix("denominazione")}</div>
                  )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Nome</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("nome") || ""}`}
                    value={(formData.nome as string) || ""}
                    onChange={(e) => handleInputChange("nome", e.target.value)}
                  />
                {fieldFix("nome") && fieldStatus("nome") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("nome")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Cognome</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("cognome") || ""}`}
                    value={(formData.cognome as string) || ""}
                  onChange={(e) => handleInputChange("cognome", e.target.value)}
                  />
                {fieldFix("cognome") && fieldStatus("cognome") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("cognome")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Codice ATECO</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("ateco_code") || ""}`}
                    value={(formData.ateco_code as string) || ""}
                  onChange={(e) => handleInputChange("ateco_code", e.target.value)}
                    placeholder="XX.XX.XX"
                  />
                {fieldFix("ateco_code") && fieldStatus("ateco_code") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("ateco_code")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Coefficiente</label>
                  <input
                    type="number"
                  className={`profile-form-input ${fieldStatus("coefficient") || ""}`}
                    value={(formData.coefficient as number) || ""}
                    onChange={(e) =>
                    handleInputChange("coefficient", parseFloat(e.target.value) || 0)
                    }
                    step="0.01"
                    min="0"
                    max="1"
                    placeholder="0.67"
                  />
                {fieldFix("coefficient") && fieldStatus("coefficient") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("coefficient")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Regime</label>
                  <select
                  className={`profile-form-select ${fieldStatus("regime") || ""}`}
                    value={(formData.regime as string) || "forfettario"}
                  onChange={(e) => handleInputChange("regime", e.target.value)}
                  >
                    <option value="forfettario">Forfettario</option>
                    <option value="ordinario">Ordinario</option>
                  </select>
                {fieldFix("regime") && fieldStatus("regime") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("regime")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Aliquota</label>
                  <select
                  className={`profile-form-select ${fieldStatus("tax_rate_type") || ""}`}
                    value={(formData.tax_rate_type as string) || "standard"}
                  onChange={(e) => handleInputChange("tax_rate_type", e.target.value)}
                  >
                    <option value="startup">Startup (5%)</option>
                    <option value="standard">Standard (15%)</option>
                  </select>
                {fieldFix("tax_rate_type") && fieldStatus("tax_rate_type") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("tax_rate_type")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Anno Inizio</label>
                  <input
                    type="number"
                  className={`profile-form-input ${fieldStatus("activity_start_year") || ""}`}
                  value={(formData.activity_start_year as number) || new Date().getFullYear()}
                    onChange={(e) =>
                    handleInputChange("activity_start_year", parseInt(e.target.value) || 2024)
                  }
                />
                {fieldFix("activity_start_year") &&
                  fieldStatus("activity_start_year") !== "ok" && (
                    <div className="profile-form-hint">
                      {fieldFix("activity_start_year")}
                    </div>
                  )}
              </div>
              <div className="profile-form-group">
                <label className="profile-form-label">Base Ricavi</label>
                <select
                  className={`profile-form-select ${fieldStatus("revenue_basis") || ""}`}
                  value={(formData.revenue_basis as string) || "collected"}
                  onChange={(e) => handleInputChange("revenue_basis", e.target.value)}
                >
                  <option value="collected">Incassato (cassa)</option>
                  <option value="invoiced">Fatturato (competenza)</option>
                </select>
                {fieldFix("revenue_basis") && fieldStatus("revenue_basis") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("revenue_basis")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Schema INPS</label>
                  <select
                  className={`profile-form-select ${fieldStatus("inps_scheme") || ""}`}
                  value={(formData.inps_scheme as string) || "gestione_separata"}
                  onChange={(e) => handleInputChange("inps_scheme", e.target.value)}
                  >
                    <option value="gestione_separata">Gestione Separata</option>
                  </select>
                {fieldFix("inps_scheme") && fieldStatus("inps_scheme") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("inps_scheme")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">PEC</label>
                  <input
                    type="email"
                  className={`profile-form-input ${fieldStatus("pec") || ""}`}
                    value={(formData.pec as string) || ""}
                    onChange={(e) => handleInputChange("pec", e.target.value)}
                    placeholder="email@pec.it"
                  />
                {fieldFix("pec") && fieldStatus("pec") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("pec")}</div>
                )}
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Codice SDI</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("codice_destinatario") || ""}`}
                  value={(formData.codice_destinatario as string) || "0000000"}
                    onChange={(e) =>
                    handleInputChange("codice_destinatario", e.target.value.toUpperCase())
                    }
                    placeholder="0000000"
                    maxLength={7}
                  />
                {fieldFix("codice_destinatario") &&
                  fieldStatus("codice_destinatario") !== "ok" && (
                    <div className="profile-form-hint">
                      {fieldFix("codice_destinatario")}
                    </div>
                  )}
                </div>
                <div className="profile-form-group full-width">
                  <label className="profile-form-label">Via</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("indirizzo") || ""}`}
                  value={(formData.indirizzo as Record<string, string>)?.via || ""}
                    onChange={(e) => handleAddressChange("via", e.target.value)}
                    placeholder="Via Roma 1"
                  />
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">CAP</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("indirizzo") || ""}`}
                  value={(formData.indirizzo as Record<string, string>)?.cap || ""}
                    onChange={(e) => handleAddressChange("cap", e.target.value)}
                    placeholder="00100"
                    maxLength={5}
                  />
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Comune</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("indirizzo") || ""}`}
                  value={(formData.indirizzo as Record<string, string>)?.comune || ""}
                  onChange={(e) => handleAddressChange("comune", e.target.value)}
                  />
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Provincia</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("indirizzo") || ""}`}
                  value={(formData.indirizzo as Record<string, string>)?.provincia || ""}
                    onChange={(e) =>
                    handleAddressChange("provincia", e.target.value.toUpperCase())
                    }
                    placeholder="RM"
                    maxLength={2}
                  />
                </div>
                <div className="profile-form-group">
                  <label className="profile-form-label">Nazione</label>
                  <input
                    type="text"
                  className={`profile-form-input ${fieldStatus("indirizzo") || ""}`}
                  value={(formData.indirizzo as Record<string, string>)?.nazione || "IT"}
                    onChange={(e) =>
                    handleAddressChange("nazione", e.target.value.toUpperCase())
                    }
                    placeholder="IT"
                    maxLength={2}
                  />
                {fieldFix("indirizzo") && fieldStatus("indirizzo") !== "ok" && (
                  <div className="profile-form-hint">{fieldFix("indirizzo")}</div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="profile-panel-footer">
          <button className="import-cancel-btn" onClick={onClose} disabled={loading}>
            Chiudi
              </button>
          <button className="profile-save-btn" onClick={handleSave} disabled={loading}>
                {loading ? "Salvataggio..." : "Salva"}
              </button>
        </div>
      </div>

      <style jsx>{`
        .profile-panel-overlay {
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

        .profile-panel {
          background: var(--bg-secondary);
          border: 1px solid var(--border-default);
          border-radius: 12px;
          width: 90%;
          max-width: 700px;
          max-height: 85vh;
          display: flex;
          flex-direction: column;
        }

        .profile-panel-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 1rem 1.5rem;
          border-bottom: 1px solid var(--border-default);
        }

        .profile-panel-header h3 {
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

        .profile-panel-content {
          padding: 1.5rem;
          overflow-y: auto;
          flex: 1;
        }

        .profile-status {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          padding: 0.75rem 1rem;
          border-radius: 8px;
          margin-bottom: 1.5rem;
        }

        .profile-status.ready {
          background: rgba(34, 197, 94, 0.1);
          border: 1px solid rgba(34, 197, 94, 0.3);
        }

        .profile-status.incomplete {
          background: rgba(220, 53, 69, 0.1);
          border: 1px solid rgba(220, 53, 69, 0.3);
        }

        .profile-status-icon {
          font-size: 1.25rem;
        }

        .profile-status-text {
          font-family: var(--font-mono);
          font-size: 0.9rem;
        }

        .profile-edit-form {
          margin-top: 1rem;
        }

        .profile-edit-form h4 {
          font-family: var(--font-serif);
          font-size: 1rem;
          color: var(--text-primary);
          margin: 0 0 1rem 0;
        }

        .profile-form-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 1rem;
        }

        .profile-form-group {
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
        }

        .profile-form-group.full-width {
          grid-column: 1 / -1;
        }

        .profile-form-label {
          font-family: var(--font-mono);
          font-size: 0.75rem;
          color: var(--text-muted);
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }

        .profile-form-input {
          font-family: var(--font-mono);
          font-size: 0.9rem;
          padding: 0.5rem 0.75rem;
          background: var(--bg-tertiary);
          border: 1px solid var(--border-default);
          border-radius: 6px;
          color: var(--text-primary);
        }

        .profile-form-input.missing,
        .profile-form-input.invalid,
        .profile-form-select.missing,
        .profile-form-select.invalid {
          border-color: rgba(220, 53, 69, 0.6);
        }

        .profile-form-input:focus {
          outline: none;
          border-color: var(--accent-gold);
        }

        .profile-form-select {
          font-family: var(--font-mono);
          font-size: 0.9rem;
          padding: 0.5rem 0.75rem;
          background: var(--bg-tertiary);
          border: 1px solid var(--border-default);
          border-radius: 6px;
          color: var(--text-primary);
        }

        .profile-form-select:focus {
          outline: none;
          border-color: var(--accent-gold);
        }

        .profile-form-hint {
          font-size: 0.75rem;
          color: var(--warning);
          margin-top: 0.15rem;
        }

        .profile-panel-footer {
          display: flex;
          justify-content: flex-end;
          gap: 0.75rem;
          padding: 1rem 1.5rem;
          border-top: 1px solid var(--border-default);
        }

        .import-cancel-btn {
          font-family: var(--font-mono);
          font-size: 0.9rem;
          padding: 0.6rem 1.25rem;
          border-radius: 6px;
          cursor: pointer;
          transition: all 0.2s ease;
          background: transparent;
          border: 1px solid var(--border-default);
          color: var(--text-secondary);
        }

        .import-cancel-btn:hover:not(:disabled) {
          border-color: var(--text-muted);
        }

        .import-cancel-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .profile-save-btn {
          font-family: var(--font-mono);
          font-size: 0.9rem;
          padding: 0.6rem 1.25rem;
          background: var(--accent-gold);
          border: none;
          border-radius: 6px;
          color: var(--bg-primary);
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .profile-save-btn:hover:not(:disabled) {
          background: var(--accent-gold-bright);
        }

        .profile-save-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
      `}</style>
    </div>
  );
}

