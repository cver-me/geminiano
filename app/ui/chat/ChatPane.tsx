"use client";

import { useRef, FormEvent, ChangeEvent, RefObject } from "react";
import type { UIMessage } from "ai";

// AI Elements components
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputTextarea,
  PromptInputSubmit,
  PromptInputFooter,
  PromptInputTools,
  PromptInputButton,
} from "@/components/ai-elements/prompt-input";
import {
  Confirmation,
  ConfirmationRequest,
  ConfirmationAccepted,
  ConfirmationRejected,
  ConfirmationActions,
  ConfirmationAction,
} from "@/components/ai-elements/confirmation";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { Loader } from "@/components/ai-elements/loader";

// Existing components (preserved for tool results)
import { MessageText } from "../components/MessageText";
import { ToolInvocationDisplay } from "../components/ToolInvocationDisplay";
import { isToolSummaryJson } from "../utils";
import type { ToolUIPartLike, ToolUIPartState } from "../types";
import { formatToolName } from "../../components/tools";
import { cn } from "@/lib/utils";
import { PaperclipIcon } from "lucide-react";

interface ChatPaneProps {
  messages: UIMessage[];
  input: string;
  setInput: (value: string) => void;
  isLoading: boolean;
  error: Error | undefined;
  attachedFile: { name: string; content: string } | null;
  onSubmit: (e: FormEvent) => void;
  onFileSelect: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemoveFile: () => void;
  onApprove: (id: string) => void;
  onDeny: (id: string) => void;
  batchFileInputRef: RefObject<HTMLInputElement | null>;
  onBatchFileSelect: (e: ChangeEvent<HTMLInputElement>) => void;
}

export function ChatPane({
  messages,
  input,
  setInput,
  isLoading,
  error,
  attachedFile,
  onSubmit,
  onFileSelect,
  onRemoveFile,
  onApprove,
  onDeny,
  batchFileInputRef,
  onBatchFileSelect,
}: ChatPaneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Filter out internal empty approval trigger messages
  const visibleMessages = messages.filter((message) => {
    if (message.role !== "user") return true;
    if (message.parts.length === 0) return true;
    return !message.parts.every(
      (p) =>
        p.type === "text" &&
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (!(p as any).text || String((p as any).text).trim() === ""),
    );
  });

  // Suggestions for empty state
  const suggestions = [
    {
      text: "Quante tasse dovrò pagare per il 2025?",
      label: "Calcola le tasse",
    },
    {
      text: "Qual è il mio stato finanziario attuale?",
      label: "Verifica stato",
    },
    {
      text: "Quanto posso ancora fatturare prima del soft cap?",
      label: "Verifica soglie",
    },
  ];

  const chatStatus = isLoading ? "streaming" : "ready";

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Chat Area using AI Elements Conversation */}
      <Conversation className="flex-1">
        <ConversationContent className="max-w-[800px] mx-auto px-4 py-6">
          {visibleMessages.length === 0 ? (
            <ConversationEmptyState
              icon={<span className="text-4xl">🇮🇹</span>}
              title="Benvenuto dal commercialista Geminiano"
              description="Il tuo assistente autonomo per Partita IVA Forfettaria."
              className="py-12"
            >
              {/* Custom suggestions in empty state */}
              <div className="mt-6">
                <Suggestions className="justify-center">
                  <Suggestion
                    suggestion="📎 Importa fatture XML"
                    onClick={() => batchFileInputRef.current?.click()}
                  />
                  {suggestions.map((s) => (
                    <Suggestion
                      key={s.label}
                      suggestion={s.label}
                      onClick={() => setInput(s.text)}
                    />
                  ))}
                </Suggestions>
              </div>
            </ConversationEmptyState>
          ) : (
            visibleMessages.map((message) => (
              <Message
                key={message.id}
                from={message.role}
                className={cn("mb-6", message.role === "user" && "ml-auto")}
              >
                <MessageContent
                  className={cn(
                    message.role === "user" &&
                      "bg-(--bg-tertiary) border border-(--accent-gold-dim)",
                  )}
                >
                  {/* Message header */}
                  <div className="font-mono text-xs text-(--text-muted) uppercase tracking-wide mb-2">
                    {message.role === "user" ? "Tu" : "Geminiano"}
                  </div>

                  {/* Message parts */}
                  {message.parts.map((part, i) => {
                    if (part.type === "text") {
                      const hasToolParts = message.parts.some(
                        (p) => typeof p.type === "string" && p.type.startsWith("tool-"),
                      );
                      if (hasToolParts && isToolSummaryJson(part.text)) {
                        return null;
                      }
                      return <MessageText key={i} text={part.text} />;
                    }

                    // Handle tool invocations
                    if (part.type.startsWith("tool-")) {
                      const toolPart = part as unknown as ToolUIPartLike;
                      const toolName = toolPart.type.replace("tool-", "");
                      const state: ToolUIPartState = toolPart.state || "input-available";

                      // Show AI Elements Confirmation for tools waiting for approval
                      if (state === "approval-requested" && toolPart.approval) {
                        const changes = (toolPart.input?.changes as string[]) || [];
                        const preview = toolPart.input?.preview as
                          | Record<string, unknown>
                          | undefined;
                        const warning = toolPart.input?.warning as string | undefined;

                        return (
                          <Confirmation
                            key={i}
                            // eslint-disable-next-line @typescript-eslint/no-explicit-any
                            approval={toolPart.approval as any}
                            state={state}
                            className="my-3 border-2 border-(--accent-gold) rounded-lg p-4 bg-(--bg-tertiary)"
                          >
                            <ConfirmationRequest>
                              <div className="flex items-center gap-2 mb-3">
                                <span className="text-xl">⚠️</span>
                                <span className="font-mono font-semibold text-(--accent-gold)">
                                  Approvare {formatToolName(toolName)}?
                                </span>
                              </div>

                              {/* Show what will change */}
                              {changes.length > 0 && (
                                <div className="mb-3">
                                  <div className="font-mono text-xs text-(--text-muted) uppercase tracking-wide mb-1">
                                    Cosa cambierà:
                                  </div>
                                  <ul className="list-disc pl-5 text-(--text-secondary)">
                                    {changes.map((change, idx) => (
                                      <li key={idx}>{change}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {/* Show preview data */}
                              {preview && (
                                <div className="mb-3">
                                  <div className="font-mono text-xs text-(--text-muted) uppercase tracking-wide mb-1">
                                    Anteprima:
                                  </div>
                                  <pre className="bg-(--bg-primary) border border-(--border-default) rounded p-2 font-mono text-sm text-(--text-secondary) overflow-auto max-h-36">
                                    {JSON.stringify(preview, null, 2)}
                                  </pre>
                                </div>
                              )}

                              {/* Show warning if any */}
                              {warning && (
                                <div className="bg-[rgba(166,124,0,0.1)] border border-(--accent-gold-dim) rounded p-2 mb-3 text-sm text-(--accent-gold)">
                                  {warning}
                                </div>
                              )}
                            </ConfirmationRequest>

                            <ConfirmationAccepted>
                              <div className="text-(--success) flex items-center gap-2">
                                <span>✓</span>
                                <span>Approvato</span>
                              </div>
                            </ConfirmationAccepted>

                            <ConfirmationRejected>
                              <div className="text-(--error) flex items-center gap-2">
                                <span>✗</span>
                                <span>Rifiutato</span>
                              </div>
                            </ConfirmationRejected>

                            <ConfirmationActions className="flex gap-2 mt-3">
                              <ConfirmationAction
                                variant="outline"
                                onClick={() => onDeny(toolPart.approval!.id)}
                                className="flex-1 font-mono text-sm py-2 border-(--border-default) hover:border-(--error) hover:text-(--error)"
                              >
                                Rifiuta
                              </ConfirmationAction>
                              <ConfirmationAction
                                variant="default"
                                onClick={() => onApprove(toolPart.approval!.id)}
                                className="flex-1 font-mono text-sm py-2 bg-(--accent-gold) hover:bg-(--accent-gold-bright) text-white"
                              >
                                Approva
                              </ConfirmationAction>
                            </ConfirmationActions>
                          </Confirmation>
                        );
                      }

                      // If approval has been responded, show loading
                      if (state === "approval-responded") {
                        return (
                          <ToolInvocationDisplay
                            key={i}
                            toolName={toolName}
                            state="input-available"
                            result={{}}
                          />
                        );
                      }

                      // Show completed or pending tool invocations
                      if (
                        state === "output-available" ||
                        state === "output-error" ||
                        state === "input-streaming" ||
                        state === "input-available"
                      ) {
                        return (
                          <ToolInvocationDisplay
                            key={i}
                            toolName={toolName}
                            state={state}
                            result={
                              state === "output-error"
                                ? { errorText: toolPart.errorText }
                                : toolPart.output
                            }
                          />
                        );
                      }

                      return null;
                    }

                    return null;
                  })}
                </MessageContent>
              </Message>
            ))
          )}

          {/* Loading indicator using AI Elements Loader */}
          {isLoading && visibleMessages.length > 0 && (
            <Message from="assistant" className="mb-6">
              <MessageContent>
                <div className="font-mono text-xs text-(--text-muted) uppercase tracking-wide mb-2">
                  Geminiano
                </div>
                <div className="flex items-center gap-2 text-(--text-secondary)">
                  <Loader className="size-4" />
                  <span className="italic">Analizzando...</span>
                </div>
              </MessageContent>
            </Message>
          )}

          {/* Error display */}
          {error && (
            <div className="bg-[rgba(207,34,46,0.1)] border border-(--error) rounded-lg p-4 text-(--error) mb-4">
              Errore: {error.message}
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      {/* Input Area using AI Elements PromptInput */}
      <div className="border-t border-(--border-default) bg-(--bg-secondary) p-3 sm:p-4">
        {/* Attached file indicator */}
        {attachedFile && (
          <div className="max-w-[800px] mx-auto mb-2 flex items-center gap-2 bg-(--bg-tertiary) border border-(--accent-gold-dim) rounded-md px-3 py-2 text-sm">
            <span>📎</span>
            <span className="flex-1 font-mono text-(--text-secondary) truncate">
              {attachedFile.name}
            </span>
            <button
              type="button"
              className="text-(--text-muted) hover:text-(--error) text-xl leading-none"
              onClick={onRemoveFile}
              title="Rimuovi file"
            >
              ×
            </button>
          </div>
        )}

        {/* Hidden file inputs */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={onFileSelect}
          accept=".xml"
          style={{ display: "none" }}
        />
        <input
          type="file"
          ref={batchFileInputRef}
          onChange={onBatchFileSelect}
          accept=".xml"
          multiple
          style={{ display: "none" }}
        />

        {/* AI Elements PromptInput */}
        <PromptInput
          className="max-w-[800px] mx-auto"
          onSubmit={(_, event) => onSubmit(event as unknown as FormEvent)}
        >
          <PromptInputTextarea
            value={input}
            onChange={(e) => setInput(e.currentTarget.value)}
            placeholder={
              attachedFile
                ? "Aggiungi un messaggio (opzionale)..."
                : "Chiedi di tasse, fatture o situazione finanziaria..."
            }
            disabled={isLoading}
            className="font-serif text-base min-h-12 sm:min-h-16"
          />

          <PromptInputFooter className="border-t border-border flex-row flex-wrap items-center justify-between gap-2">
            <PromptInputTools className="justify-start">
              <PromptInputButton
                onClick={() => fileInputRef.current?.click()}
                disabled={isLoading}
                aria-label="Allega fattura XML"
              >
                <PaperclipIcon className="size-4" />
                <span className="hidden sm:inline">Allega XML</span>
              </PromptInputButton>
            </PromptInputTools>

            <PromptInputSubmit
              status={chatStatus}
              disabled={isLoading || (!input.trim() && !attachedFile)}
              aria-label="Invia messaggio"
            />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  );
}
