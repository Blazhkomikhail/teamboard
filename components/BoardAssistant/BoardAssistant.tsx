"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from "ai";
import { Button } from "@/components/ui/button";
import { useSpeechRecognition, type SpeechLang } from "./useSpeechRecognition";

// After testing speech quality, flip this to true to send voice commands
// right after they are recognized. The checkbox in the UI still lets users
// change it for the current visit.
const AUTO_SEND_DEFAULT = false;
const MAX_INPUT_LENGTH = 500;
const SILENCE_BEFORE_SEND_MS = 2500;

const SPEECH_LANGUAGES: { value: SpeechLang; label: string }[] = [
  { value: "en-US", label: "English" },
  { value: "ru-RU", label: "Русский" },
  { value: "uk-UA", label: "Українська" },
];

type TaskRef = { id: string; title: string };

// Shape of a tool part inside an assistant message (typed loosely on purpose).
type ToolPart = {
  type: string;
  state: string;
  input?: Record<string, unknown>;
  output?: { error?: string; warning?: string };
  approval?: { id: string };
};

function isToolPart(part: { type: string }): part is ToolPart {
  return part.type.startsWith("tool-");
}

const HIDDEN_TOOLS = new Set(["tool-listTasks", "tool-listMembers"]);

const TOOL_LABELS: Record<string, string> = {
  "tool-listTasks": "Reading the board...",
  "tool-listMembers": "Reading members...",
  "tool-createTask": "Creating the task...",
  "tool-updateTask": "Updating the task...",
  "tool-bulkUpdateTasks": "Updating tasks...",
  "tool-deleteTask": "Deleting the task...",
};

function friendlyError(error: Error | undefined): string | null {
  if (!error) return null;
  try {
    const code = (JSON.parse(error.message) as { error?: string }).error;
    if (code === "limit_reached") return "Daily AI limit reached. Try again tomorrow.";
    if (code === "assistant_disabled") return "The assistant is temporarily unavailable.";
  } catch {
    // not JSON: fall through to the generic message
  }
  return "Something went wrong. Please try again.";
}

export function BoardAssistant({
  boardId,
  tasks,
}: {
  boardId: string;
  tasks: TaskRef[];
}) {
  const [input, setInput] = useState("");
  const [speechLang, setSpeechLang] = useState<SpeechLang>("en-US");
  const [autoSend, setAutoSend] = useState(AUTO_SEND_DEFAULT);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: `/api/boards/${boardId}/assistant`,
        // Also sent when the chat continues automatically after an approval.
        body: () => ({
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      }),
    [boardId],
  );

  const { messages, sendMessage, addToolApprovalResponse, status, error } = useChat({
    transport,
    sendAutomaticallyWhen: ({ messages }) => {
      if (!lastAssistantMessageIsCompleteWithApprovalResponses({ messages })) return false;
      const last = messages[messages.length - 1];
      // After a denial nothing is left to do. Do not let the model improvise
      // a confirmation of an action that did not happen.
      const denied = last.parts.some((part) => {
        const p = part as { state?: string; approval?: { approved?: boolean } };
        return p.state === "output-denied" || p.approval?.approved === false;
      });
      return !denied;
    },
  });

  const titleOf = (id: unknown) => tasks.find((t) => t.id === id)?.title ?? "a task";

  const busy = status === "submitted" || status === "streaming";
  const current = messages.at(-1)?.role === "assistant" ? messages.at(-1) : undefined;
  const toolParts = (current?.parts ?? []).filter((p) =>
    p.type.startsWith("tool-"),
  ) as unknown as ToolPart[];
  const lastTool = toolParts.at(-1);

  const activity = !lastTool
    ? "Thinking..."
    : lastTool.state === "output-available" || lastTool.state === "output-denied"
      ? "Writing the answer..."
      : (TOOL_LABELS[lastTool.type] ?? "Working...");
  const hasPendingApproval = messages.some((m) =>
    m.parts.some((p) => isToolPart(p) && p.state === "approval-requested"),
  );

  // Sends a message if the assistant is free. Returns false when it could not.
  function submit(text: string): boolean {
    const value = text.trim().slice(0, MAX_INPUT_LENGTH);
    if (!value || busy || hasPendingApproval) return false;
    sendMessage({ text: value });
    setInput("");
    return true;
  }

    const speech = useSpeechRecognition({
    lang: speechLang,
    onText: (text) => setInput(text.slice(0, MAX_INPUT_LENGTH)),
  });
  const { reset: resetSpeech } = speech;

  // Voice auto-send: send after the user has been silent long enough.
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });

  useEffect(() => {
    if (!autoSend || !speech.listening || !input.trim() || busy || hasPendingApproval) return;
    const timer = setTimeout(() => {
      if (submitRef.current(input)) resetSpeech();
    }, SILENCE_BEFORE_SEND_MS);
    return () => clearTimeout(timer);
  }, [autoSend, speech.listening, input, busy, hasPendingApproval, resetSpeech]);

  function describeApproval(part: ToolPart) {
    const data = part.input ?? {};
    if (part.type === "tool-deleteTask") {
      return `Delete "${titleOf(data.taskId)}"? This cannot be undone.`;
    }
    if (part.type === "tool-bulkUpdateTasks") {
      const ids = Array.isArray(data.taskIds) ? data.taskIds : [];
      const changes: string[] = [];
      if (data.status) changes.push(`status: ${String(data.status)}`);
      if (data.dueDate !== undefined) {
        changes.push(data.dueDate ? `due date: ${String(data.dueDate)}` : "clear due date");
      }
      if (data.assigneeId !== undefined) changes.push("assignee");
      return `Change ${ids.length} tasks (${changes.join(", ") || "no changes"}): ${ids
        .map((id) => titleOf(id))
        .join(", ")}`;
    }
    return "Confirm this action?";
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (speech.listening) speech.cancel();
    submit(input);
  }

  const inputDisabled = hasPendingApproval;

  return (
    <section className="flex flex-col gap-3 rounded-xl border p-4">
      <h2 className="text-lg font-medium">Assistant</h2>
      <p className="text-sm text-muted-foreground">
        Ask in plain words, e.g. &quot;create a task call mom due Friday&quot; or
        &quot;move all done tasks to todo&quot;.
      </p>

      <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
        {messages.map((message) => (
          <div
            key={message.id}
            className={
              message.role === "user"
                ? "self-end rounded-lg bg-muted px-3 py-2 text-sm"
                : "self-start text-sm"
            }
          >
            {message.parts.map((part, index) => {
              if (part.type === "text") {
                return (
                  <p key={index} className="whitespace-pre-wrap">
                    {part.text.replace(/\*\*|__|`/g, "")}
                  </p>
                );
              }
              if (!isToolPart(part) || HIDDEN_TOOLS.has(part.type)) return null;

              if (part.state === "approval-requested" && part.approval) {
                const approvalId = part.approval.id;
                return (
                  <div key={index} className="mt-1 flex flex-col gap-2 rounded-lg border p-3">
                    <p>{describeApproval(part)}</p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          addToolApprovalResponse({ id: approvalId, approved: true })
                        }
                      >
                        Confirm
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          addToolApprovalResponse({ id: approvalId, approved: false })
                        }
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                );
              }
              if (part.state === "output-denied") {
                return (
                  <p key={index} className="text-muted-foreground">
                    Cancelled.
                  </p>
                );
              }
              if (part.state === "output-available" && part.output?.error) {
                return (
                  <p key={index} className="text-red-600">
                    {part.output.error}
                  </p>
                );
              }
              return null; // reasoning and successful tool calls stay hidden
            })}
          </div>
        ))}
        {busy && <p className="text-sm text-muted-foreground">{activity}</p>}
        {error && <p className="text-red-600">{friendlyError(error)}</p>}
      </div>

      <form onSubmit={onSubmit} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            hasPendingApproval
              ? "Confirm or cancel first"
              : speech.listening
                ? "Listening..."
                : "Ask the assistant..."
          }
          disabled={inputDisabled}
          maxLength={MAX_INPUT_LENGTH}
          className="flex-1 rounded-lg border px-3 py-2 text-sm"
        />
        {speech.supported && (
          <Button
            type="button"
            variant={speech.listening ? "default" : "outline"}
            disabled={!speech.listening && (busy || inputDisabled)}
            aria-pressed={speech.listening}
            aria-label={speech.listening ? "Stop voice input" : "Start voice input"}
            onClick={speech.listening ? speech.stop : speech.start}
          >
            {speech.listening ? "Stop" : "Voice"}
          </Button>
        )}
        <Button type="submit" disabled={busy || hasPendingApproval || !input.trim()}>
          Send
        </Button>
      </form>

      {speech.supported && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <label className="flex items-center gap-2">
            Language
            <select
              value={speechLang}
              onChange={(e) => setSpeechLang(e.target.value as SpeechLang)}
              disabled={speech.listening}
              className="rounded-md border bg-background px-2 py-1 text-foreground"
            >
              {SPEECH_LANGUAGES.map((lang) => (
                <option key={lang.value} value={lang.value}>
                  {lang.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={autoSend}
              onChange={(e) => setAutoSend(e.target.checked)}
            />
            Send automatically after speaking
          </label>
          <span>Voice input uses your browser&apos;s speech service.</span>
        </div>
      )}
      {speech.error && <p className="text-sm text-red-600">{speech.error}</p>}
    </section>
  );
}