"use client";

import { useMemo, useState } from "react";
import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from "ai";
import { Button } from "@/components/ui/button";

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

  const titleOf = (id: unknown) =>
    tasks.find((t) => t.id === id)?.title ?? "a task";

  const busy = status === "submitted" || status === "streaming";
  const current = messages.at(-1)?.role === "assistant" ? messages.at(-1) : undefined;
  const toolParts = (current?.parts ?? []).filter((p) => p.type.startsWith("tool-") ) as unknown as ToolPart[];
  const lastTool = toolParts.at(-1);
  
  const activity = !lastTool
    ? "Thinking..."
    : lastTool.state === "output-available" || lastTool.state === "output-denied"
      ? "Writing the answer..."
      : (TOOL_LABELS[lastTool.type] ?? "Working...");
  const hasPendingApproval = messages.some((m) =>
    m.parts.some((p) => isToolPart(p) && p.state === "approval-requested"),
  );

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
    const text = input.trim();
    if (!text || busy || hasPendingApproval) return;
    sendMessage({ text });
    setInput("");
  }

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
          placeholder={hasPendingApproval ? "Confirm or cancel first" : "Ask the assistant..."}
          disabled={hasPendingApproval}
          maxLength={500}
          className="flex-1 rounded-lg border px-3 py-2 text-sm"
        />
        <Button type="submit" disabled={busy || hasPendingApproval || !input.trim()}>
          Send
        </Button>
      </form>
    </section>
  );
}