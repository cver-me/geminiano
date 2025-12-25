"use client";

import { StatusItem } from "../components/StatusItem";
import type { StatusData, ProfileData } from "../types";

interface HeaderStatusBarProps {
  status: StatusData | null;
  profileData: ProfileData | null;
  onOpenProfile: () => void;
}

export function HeaderStatusBar({
  status,
  profileData,
  onOpenProfile,
}: HeaderStatusBarProps) {
  return (
    <header className="header">
      <div className="header-content">
        <div className="logo">
          <h1>Geminiano</h1>
          {profileData && !profileData.ready && (
            <span className="setup-badge" onClick={onOpenProfile}>
              Setup richiesto
            </span>
          )}
        </div>
        <div className="header-actions">
          {status?.state && (
            <div className="header-status">
              <StatusItem
                label="In Sospeso"
                value={`€${parseFloat(
                  status.state.total_pending
                ).toLocaleString("it-IT")}`}
                warning={parseFloat(status.state.total_pending) > 0}
              />
              <StatusItem
                label="Prossima FT"
                value={`#${status.state.last_invoice_number + 1}`}
              />
            </div>
          )}
          <button
            className="settings-btn"
            onClick={onOpenProfile}
            title="Impostazioni profilo"
          >
            ⚙️
          </button>
        </div>
      </div>

      <style jsx>{`
        .header {
          background: var(--bg-secondary);
          border-bottom: 1px solid var(--border-default);
          padding: 0.75rem 1.5rem;
        }

        .header-content {
          max-width: 1200px;
          margin: 0 auto;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1rem;
        }

        .logo {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          flex-shrink: 0;
        }

        .logo h1 {
          font-family: var(--font-serif);
          font-size: 1.25rem;
          font-weight: 700;
          color: var(--text-primary);
          margin: 0;
        }

        .header-status {
          display: flex;
          gap: 1.5rem;
          align-items: center;
          flex-shrink: 0;
        }

        .header-actions {
          display: flex;
          align-items: center;
          gap: 1rem;
        }

        .setup-badge {
          font-family: var(--font-mono);
          font-size: 0.65rem;
          background: rgba(220, 53, 69, 0.2);
          color: #dc3545;
          padding: 0.2rem 0.5rem;
          border-radius: 4px;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          cursor: pointer;
          transition: all 0.2s;
        }

        .setup-badge:hover {
          background: rgba(220, 53, 69, 0.3);
        }

        .settings-btn {
          background: transparent;
          border: 1px solid var(--border-default);
          border-radius: 6px;
          padding: 0.4rem 0.6rem;
          cursor: pointer;
          font-size: 1rem;
          transition: all 0.2s;
        }

        .settings-btn:hover {
          border-color: var(--accent-gold);
          background: var(--bg-tertiary);
        }

        @media (max-width: 600px) {
          .header {
            padding: 0.5rem 1rem;
          }

          .header-content {
            flex-direction: column;
            gap: 0.5rem;
          }

          .header-status {
            gap: 1rem;
          }

          .logo h1 {
            font-size: 1.1rem;
          }
        }
      `}</style>
    </header>
  );
}

