"use client";

// Status Item Component for header
export function StatusItem({
  label,
  value,
  highlight,
  warning,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  warning?: boolean;
}) {
  return (
    <div className="status-item">
      <span className="status-label">{label}</span>
      <span
        className={`status-value ${highlight ? "highlight" : ""} ${
          warning ? "warning" : ""
        }`}
      >
        {value}
      </span>
      <style jsx>{`
        .status-item {
          display: flex;
          flex-direction: row;
          align-items: baseline;
          gap: 0.4rem;
          white-space: nowrap;
        }

        .status-label {
          font-family: var(--font-mono);
          font-size: 0.65rem;
          color: var(--text-muted);
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }

        .status-value {
          font-family: var(--font-mono);
          font-size: 0.9rem;
          color: var(--text-primary);
          font-weight: 500;
        }

        .status-value.highlight {
          color: var(--accent-gold);
        }

        .status-value.warning {
          color: var(--warning);
        }

        @media (max-width: 600px) {
          .status-label {
            font-size: 0.6rem;
          }

          .status-value {
            font-size: 0.8rem;
          }
        }
      `}</style>
    </div>
  );
}

