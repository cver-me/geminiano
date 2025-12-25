"use client";

import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from "ai";
import {
  useState,
  useEffect,
  useRef,
  useMemo,
  FormEvent,
  ChangeEvent,
} from "react";

import type {
  StatusData,
  ProfileData,
  ImportPreview,
  ToolUIPartLike,
} from "./types";
import { HeaderStatusBar } from "./header/HeaderStatusBar";
import { ChatPane } from "./chat/ChatPane";
import { ImportModal } from "./import/ImportModal";
import { ProfilePanel } from "./profile/ProfilePanel";

export function GeminianoApp() {
  // ─────────────────────────────────────────────────────────────────────────────
  // STATE
  // ─────────────────────────────────────────────────────────────────────────────

  const [status, setStatus] = useState<StatusData | null>(null);
  const [input, setInput] = useState("");
  const [attachedFile, setAttachedFile] = useState<{
    name: string;
    content: string;
  } | null>(null);

  // Batch import state
  const [importPreviews, setImportPreviews] = useState<ImportPreview[]>([]);
  const [importLoading, setImportLoading] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);

  // Profile setup state
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [showProfilePanel, setShowProfilePanel] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);

  const batchFileInputRef = useRef<HTMLInputElement>(null);

  // ─────────────────────────────────────────────────────────────────────────────
  // AI SDK v6: useChat with approval flow
  // ─────────────────────────────────────────────────────────────────────────────

  const transport = useMemo(
    () => new DefaultChatTransport({ api: "/api/chat" }),
    []
  );

  const {
    messages,
    sendMessage,
    status: chatStatus,
    error,
    addToolApprovalResponse,
  } = useChat({
    transport,
    // Auto-submit after approval response is added to continue the agent loop
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });

  const isLoading = chatStatus === "streaming" || chatStatus === "submitted";

  // ─────────────────────────────────────────────────────────────────────────────
  // FILE HANDLERS
  // ─────────────────────────────────────────────────────────────────────────────

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Only allow XML files
    if (!file.name.toLowerCase().endsWith(".xml")) {
      alert("Solo file XML sono supportati");
      return;
    }

    const content = await file.text();
    setAttachedFile({ name: file.name, content });

    // Clear the file input so the same file can be re-selected
    e.target.value = "";
  };

  const handleRemoveFile = () => {
    setAttachedFile(null);
  };

  // Batch XML import handlers
  const handleBatchFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const xmlFiles: Array<{ name: string; content: string }> = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.name.toLowerCase().endsWith(".xml")) {
        const content = await file.text();
        xmlFiles.push({ name: file.name, content });
      }
    }

    if (xmlFiles.length === 0) {
      alert("Nessun file XML selezionato");
      return;
    }

    // Clear file input
    if (batchFileInputRef.current) {
      batchFileInputRef.current.value = "";
    }

    // Send to API for parsing
    setImportLoading(true);
    setShowImportModal(true);

    try {
      const response = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "preview", files: xmlFiles }),
      });

      const data = await response.json();
      setImportPreviews(data.previews || []);
    } catch (error) {
      console.error("Import preview failed:", error);
      alert("Errore durante l'analisi dei file XML");
    } finally {
      setImportLoading(false);
    }
  };

  const handleImportAll = async () => {
    const successfulPreviews = importPreviews.filter((p) => p.success);
    if (successfulPreviews.length === 0) return;

    setImportLoading(true);

    try {
      const response = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "commit",
          previews: successfulPreviews,
          approved_ids: successfulPreviews.map((p) => p.id),
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Refresh status
        const statusRes = await fetch("/api/status");
        const statusData = await statusRes.json();
        setStatus(statusData);

        // Close modal and show success
        setShowImportModal(false);
        setImportPreviews([]);
        alert(`✓ ${data.imported} fatture importate con successo!`);
      }
    } catch (error) {
      console.error("Import commit failed:", error);
      alert("Errore durante l'importazione");
    } finally {
      setImportLoading(false);
    }
  };

  const handleCloseImportModal = () => {
    setShowImportModal(false);
    setImportPreviews([]);
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // CHAT SUBMIT
  // ─────────────────────────────────────────────────────────────────────────────

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && !attachedFile) || isLoading) return;

    // Build message with optional file content
    let message = input.trim();
    if (attachedFile) {
      // Strip <Allegati> tags (base64 PDF attachments) to reduce token usage
      let cleanedXml = attachedFile.content;
      cleanedXml = cleanedXml.replace(
        /<Allegati>[\s\S]*?<\/Allegati>/gi,
        "<!-- Allegati removed -->"
      );

      // Send the cleaned XML content for import
      const fileMessage = `[XML File: ${attachedFile.name}]\n\n\`\`\`xml\n${cleanedXml}\n\`\`\``;
      message = message ? `${message}\n\n${fileMessage}` : fileMessage;
    }

    setInput("");
    setAttachedFile(null);
    await sendMessage({ text: message });
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // APPROVAL HANDLERS
  // ─────────────────────────────────────────────────────────────────────────────

  const handleApprove = (id: string) => {
    addToolApprovalResponse({ id, approved: true });
  };

  const handleDeny = (id: string) => {
    addToolApprovalResponse({ id, approved: false });
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // PROFILE HANDLERS
  // ─────────────────────────────────────────────────────────────────────────────

  const handleProfileUpdate = async (updates: Record<string, unknown>) => {
    setProfileLoading(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: updates }),
      });
      const data = await response.json();
      if (data.success) {
        setProfileData({
          profile: data.profile,
          exists: true,
          checklist: data.checklist,
          ready: data.ready,
          error: null,
        });
      }
    } catch (error) {
      console.error("Profile update failed:", error);
    } finally {
      setProfileLoading(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // EFFECTS
  // ─────────────────────────────────────────────────────────────────────────────

  // Fetch status and profile on mount
  useEffect(() => {
    fetch("/api/status")
      .then((res) => res.json())
      .then(setStatus)
      .catch(console.error);

    fetch("/api/profile")
      .then((res) => res.json())
      .then(setProfileData)
      .catch(console.error);
  }, []);

  // Refetch status when state-mutating tools complete
  const lastStatusRefreshRef = useRef<string | null>(null);
  const lastProfileRefreshRef = useRef<string | null>(null);
  useEffect(() => {
    const lastAssistant = [...messages]
      .reverse()
      .find((m) => m.role === "assistant");
    if (!lastAssistant) return;

    // Best practice: refresh status based on explicit tool output effects (not tool names).
    // Fallback: allowlist of known mutating tools (for older outputs without effects).
    const statusMutatingToolsFallback = new Set([
      "tool-invoice_issue",
      "tool-import_invoice_xml",
      "tool-record_payment",
      "tool-record_tax_payment",
      "tool-record_inps_payment",
      "tool-void_number",
      "tool-credit_note_create",
    ]);

    const stateMutatingTool = (lastAssistant.parts || []).find((p) => {
      const part = p as unknown as ToolUIPartLike;
      const effects = (part.output as Record<string, unknown> | undefined)?.effects as
        | { invalidate_status?: boolean; invalidate_profile?: boolean }
        | undefined;
      return (
        typeof part?.type === "string" &&
        (effects?.invalidate_status === true ||
          effects?.invalidate_profile === true ||
          statusMutatingToolsFallback.has(part.type)) &&
        part.state === "output-available"
      );
    }) as unknown as ToolUIPartLike | undefined;

    if (!stateMutatingTool) return;

    const refreshKey = `${lastAssistant.id}:${stateMutatingTool.toolCallId ?? "no-call-id"
      }`;
    const output = stateMutatingTool.output as Record<string, unknown> | undefined;
    const effects = output?.effects as
      | { invalidate_status?: boolean; invalidate_profile?: boolean }
      | undefined;

    const shouldRefreshStatus =
      effects?.invalidate_status === true ||
      statusMutatingToolsFallback.has(stateMutatingTool.type);
    const shouldRefreshProfile = effects?.invalidate_profile === true;

    if (shouldRefreshStatus && lastStatusRefreshRef.current !== refreshKey) {
      lastStatusRefreshRef.current = refreshKey;
      fetch("/api/status")
        .then((res) => res.json())
        .then((next) => {
          setStatus(next);
        })
        .catch(console.error);
    }

    if (shouldRefreshProfile && lastProfileRefreshRef.current !== refreshKey) {
      lastProfileRefreshRef.current = refreshKey;
      fetch("/api/profile")
        .then((res) => res.json())
        .then(setProfileData)
        .catch(console.error);
    }
  }, [messages]);

  // ─────────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────────

  return (
    <div className="app-container">
      <HeaderStatusBar
        status={status}
        profileData={profileData}
        onOpenProfile={() => setShowProfilePanel(true)}
      />

      <ChatPane
        messages={messages}
        input={input}
        setInput={setInput}
        isLoading={isLoading}
        error={error}
        attachedFile={attachedFile}
        onSubmit={handleSubmit}
        onFileSelect={handleFileSelect}
        onRemoveFile={handleRemoveFile}
        onApprove={handleApprove}
        onDeny={handleDeny}
        batchFileInputRef={batchFileInputRef}
        onBatchFileSelect={handleBatchFileSelect}
      />

      <ImportModal
        isOpen={showImportModal}
        loading={importLoading}
        previews={importPreviews}
        onClose={handleCloseImportModal}
        onImportAll={handleImportAll}
      />

      {showProfilePanel && (
        <ProfilePanel
          profileData={profileData}
          loading={profileLoading}
          onUpdate={handleProfileUpdate}
          onClose={() => setShowProfilePanel(false)}
        />
      )}

      <style jsx>{`
        .app-container {
          display: flex;
          flex-direction: column;
          height: 100vh;
          background: var(--bg-primary);
        }
      `}</style>
    </div>
  );
}
