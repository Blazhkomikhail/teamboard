"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { deleteTask, updateTask } from "@/app/w/[workspaceId]/b/[boardId]/actions";
import { TaskAttachments } from "@/components/TaskAttachments";

type Task = {
  id: string;
  title: string;
  status: string;
  due_date: string | null;
  assignee_id: string | null;
};

type Member = { userId: string; name: string };

const selectClass = "rounded-md border bg-background px-2 py-1 text-xs";

export function TaskCard({
  task,
  workspaceId,
  boardId,
  members,
  canDelete,
}: {
  task: Task;
  workspaceId: string;
  boardId: string;
  members: Member[];
  canDelete: boolean;
}) {
  const [status, setStatus] = useState(task.status);
  const [assignee, setAssignee] = useState(task.assignee_id ?? "");
  const [dueDate, setDueDate] = useState(task.due_date ?? "");
  const [synced, setSynced] = useState(task);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [showFiles, setShowFiles] = useState(false);

  // Follow the server values whenever they actually change.
  if (
    task.status !== synced.status ||
    task.assignee_id !== synced.assignee_id ||
    task.due_date !== synced.due_date
  ) {
    setSynced(task);
    setStatus(task.status);
    setAssignee(task.assignee_id ?? "");
    setDueDate(task.due_date ?? "");
  }

  function save(
    patch: { status?: string; assigneeId?: string | null; dueDate?: string | null },
    revert: () => void,
  ) {
    setError(null);
    startTransition(async () => {
      const result = await updateTask({
        workspaceId,
        boardId,
        taskId: task.id,
        ...patch,
      });
      if (result.error) {
        revert();
        setError(result.error);
      }
    });
  }

  return (
    <li className="flex flex-col gap-2 rounded-md border bg-background p-3 text-sm">
      <p>{task.title}</p>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={status}
          disabled={pending}
          className={selectClass}
          onChange={(e) => {
            const previous = status;
            setStatus(e.target.value);
            save({ status: e.target.value }, () => setStatus(previous));
          }}
        >
          <option value="todo">To do</option>
          <option value="in_progress">In progress</option>
          <option value="done">Done</option>
        </select>

        <select
          value={assignee}
          disabled={pending}
          className={selectClass}
          onChange={(e) => {
            const previous = assignee;
            setAssignee(e.target.value);
            save({ assigneeId: e.target.value || null }, () => setAssignee(previous));
          }}
        >
          <option value="">Unassigned</option>
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </select>

        <input
          type="date"
          value={dueDate}
          disabled={pending}
          className={selectClass}
          onChange={(e) => {
            const previous = dueDate;
            setDueDate(e.target.value);
            save({ dueDate: e.target.value || null }, () => setDueDate(previous));
          }}
        />

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowFiles((v) => !v)}
        >
          {showFiles ? "Hide files" : "Files"}
        </Button>

        {canDelete && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              setError(null);
              startTransition(async () => {
                const result = await deleteTask({
                  workspaceId,
                  boardId,
                  taskId: task.id,
                });
                if (result.error) setError(result.error);
              });
            }}
          >
            Delete
          </Button>
        )}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}
      {showFiles && <TaskAttachments workspaceId={workspaceId} taskId={task.id} />}
    </li>
  );
}