"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { isJsonString, formatKeyName } from "../utils";

// Render JSON response as a formatted card
function JsonResponseCard({ data }: { data: Record<string, unknown> }) {
  const summary = data.summary as unknown;

  // Filter out internal fields (starting with _), summary, and references
  const entries = Object.entries(data).filter(
    ([key]) => !key.startsWith("_") && key !== "summary" && key !== "references"
  );

  const isActionKey = (key: string) =>
    /^(action_required|next_steps|next_step|missing_data|missing_fields|warning|warnings)$/i.test(
      key
    );

  return (
    <div className="json-response-card">
      {summary !== undefined && summary !== null && (
        <div className="json-summary">
          {typeof summary === "string" ? (
            <p>{summary}</p>
          ) : (
            renderJsonValue(summary)
          )}
        </div>
      )}
      {entries.map(([key, value]) => (
        <div
          key={key}
          className={`json-section${
            isActionKey(key) ? " json-section--action" : ""
          }`}
        >
          <h4 className="json-section-title">{formatKeyName(key)}</h4>
          {renderJsonValue(value)}
        </div>
      ))}
    </div>
  );
}

// Render a JSON value recursively
function renderJsonValue(value: unknown): React.ReactNode {
  if (value === null || value === undefined) return null;

  if (typeof value === "string") {
    return (
      <div className="json-markdown">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            p: ({ children }) => <p className="md-paragraph">{children}</p>,
            strong: ({ children }) => (
              <strong className="md-strong">{children}</strong>
            ),
            em: ({ children }) => <em className="md-em">{children}</em>,
            code: ({ className, children, ...props }) => {
              const isInline = !className;
              if (isInline) {
                return <code className="md-inline-code">{children}</code>;
              }
              return (
                <code className={`md-code-block ${className || ""}`} {...props}>
                  {children}
                </code>
              );
            },
            pre: ({ children }) => <pre className="md-pre">{children}</pre>,
            ul: ({ children }) => <ul className="md-list">{children}</ul>,
            ol: ({ children }) => (
              <ol className="md-list md-list-ordered">{children}</ol>
            ),
            li: ({ children }) => <li className="md-list-item">{children}</li>,
            a: ({ href, children }) => (
              <a
                href={href}
                className="md-link"
                target="_blank"
                rel="noopener noreferrer"
              >
                {children}
              </a>
            ),
          }}
        >
          {value}
        </ReactMarkdown>
      </div>
    );
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return <span className="json-value">{String(value)}</span>;
  }

  if (Array.isArray(value)) {
    return (
      <ul className="json-list">
        {value.map((item, i) => (
          <li key={i} className="json-list-item">
            {typeof item === "object" && item !== null
              ? renderJsonObject(item as Record<string, unknown>)
              : renderJsonValue(item)}
          </li>
        ))}
      </ul>
    );
  }

  if (typeof value === "object") {
    return renderJsonObject(value as Record<string, unknown>);
  }

  return String(value);
}

// Render a JSON object as key-value pairs
function renderJsonObject(obj: Record<string, unknown>): React.ReactNode {
  // Filter out internal fields (starting with _)
  const entries = Object.entries(obj).filter(([key]) => !key.startsWith("_"));

  return (
    <div className="json-object">
      {entries.map(([key, val]) => (
        <div key={key} className="json-row">
          <span className="json-key">{formatKeyName(key)}</span>
          <span className="json-val">
            {typeof val === "object" ? renderJsonValue(val) : String(val)}
          </span>
        </div>
      ))}
    </div>
  );
}

// Message Text Component (uses react-markdown for proper rendering)
export function MessageText({ text }: { text: string }) {
  // Detect and parse JSON responses from the AI
  if (isJsonString(text)) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return <JsonResponseCard data={parsed as Record<string, unknown>} />;
      }
      return (
        <div className="json-response-card">
          <pre className="md-pre">{JSON.stringify(parsed, null, 2)}</pre>
        </div>
      );
    } catch {
      // Not valid JSON, fall through to markdown
    }
  }

  return (
    <div className="message-text">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // Custom styling for markdown elements
          p: ({ children }) => <p className="md-paragraph">{children}</p>,
          strong: ({ children }) => (
            <strong className="md-strong">{children}</strong>
          ),
          em: ({ children }) => <em className="md-em">{children}</em>,
          code: ({ className, children, ...props }) => {
            const isInline = !className;
            if (isInline) {
              return <code className="md-inline-code">{children}</code>;
            }
            return (
              <code className={`md-code-block ${className || ""}`} {...props}>
                {children}
              </code>
            );
          },
          pre: ({ children }) => <pre className="md-pre">{children}</pre>,
          ul: ({ children }) => <ul className="md-list">{children}</ul>,
          ol: ({ children }) => (
            <ol className="md-list md-list-ordered">{children}</ol>
          ),
          li: ({ children }) => <li className="md-list-item">{children}</li>,
          h1: ({ children }) => (
            <h1 className="md-heading md-h1">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="md-heading md-h2">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="md-heading md-h3">{children}</h3>
          ),
          blockquote: ({ children }) => (
            <blockquote className="md-blockquote">{children}</blockquote>
          ),
          table: ({ children }) => (
            <table className="md-table">{children}</table>
          ),
          th: ({ children }) => <th className="md-th">{children}</th>,
          td: ({ children }) => <td className="md-td">{children}</td>,
          a: ({ href, children }) => (
            <a
              href={href}
              className="md-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

