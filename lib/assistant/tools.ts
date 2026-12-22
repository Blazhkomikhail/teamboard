import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { dueSchema, resolveDue } from "@/lib/assistant/dates";
import type { createClient } from "@/lib/supabase/server";
import {
  TASK_STATUSES,
  createTaskCore,
  createTaskSchema,
  deleteTaskCore,
  listBoardTasks,
  updateTaskCore,
} from "@/lib/tasks";

type Db = Awaited<ReturnType<typeof createClient>>;

const statusSchema = z.enum(TASK_STATUSES);
const assigneeField = z
  .string()
  .uuid()
  .nullable()
  .optional()
  .describe(
    "Member id from listMembers. Set it only if the user named that person. Null to unassign.",
  );

// Every tool runs as the signed-in user, so RLS decides what is allowed.
export function createBoardTools(ctx: {
  supabase: Db;
  workspaceId: string;
  boardId: string;
  timeZone: string;
  // Text of the user's last message, used to verify assignees.
  userText: string;
}) {
  const { supabase, workspaceId, boardId, timeZone, userText } = ctx;

  // Server-side guard: the model may not split a mass edit into many single
  // updates to skip the approval that bulkUpdateTasks requires.
  const MAX_SINGLE_UPDATES = 2;
  const MAX_CREATES = 10;
  let singleUpdates = 0;
  let creates = 0;

  const mentionsDate =
    /\d|today|tonight|tomorrow|week|month|day|due|deadline|monday|tuesday|wednesday|thursday|friday|saturday|sunday|сегодн|завтра|недел|месяц|день|дн[яе]й|срок|дедлайн|понедел|вторник|сред|четверг|пятниц|пятн|суббот|воскрес/i.test(
      userText,
    );

  async function loadMembers(): Promise<
    { members: { id: string; name: string }[] } | { error: string }
  > {
    const { data, error } = await supabase
      .from("workspace_members")
      .select("user_id, profiles(display_name)")
      .eq("workspace_id", workspaceId);
    if (error) return { error: "Could not load members" };
    return {
      members: (data ?? []).map((m) => {
        const profile = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        return { id: m.user_id, name: profile?.display_name ?? "Unknown" };
      }),
    };
  }

  // The model sometimes invents an assignee nobody asked for. Apply an
  // assignee only when the user's last message names that member.
  // undefined = leave unchanged, null = unassign, string = member id.
  async function checkedAssignee(
    assigneeId: string | null | undefined,
  ): Promise<{ value: string | null | undefined; ignored: boolean }> {
    if (assigneeId === undefined || assigneeId === null) {
      return { value: assigneeId, ignored: false };
    }
    const loaded = await loadMembers();
    if ("error" in loaded) return { value: undefined, ignored: true };
    const member = loaded.members.find((m) => m.id === assigneeId);
    const named =
      member !== undefined &&
      member.name !== "Unknown" &&
      userText.toLowerCase().includes(member.name.toLowerCase());
    return named
      ? { value: assigneeId, ignored: false }
      : { value: undefined, ignored: true };
  }

  const IGNORED_ASSIGNEE_NOTE =
    "The assignee was not applied because the user did not name that member.";

  return {
    listTasks: tool({
      description: "List all tasks on this board: id, title, status, assignee id, due date.",
      inputSchema: z.object({}),
      execute: async () => {
        const { error, tasks } = await listBoardTasks(supabase, boardId);
        return error ? { error } : { tasks };
      },
    }),

    listMembers: tool({
      description:
        "List the members of this workspace with their ids and names. Call it only when the user asks to assign someone.",
      inputSchema: z.object({}),
      execute: async () => loadMembers(),
    }),

    createTask: tool({
      description:
        "Create a new task. The title is the user's own words for the task. Optionally set status, due date and assignee.",
      inputSchema: z.object({
        title: z.string().describe("Task title, in the user's own words"),
        status: statusSchema.optional(),
        due: dueSchema,
        assigneeId: assigneeField,
      }),
      execute: async ({ title, status, due, assigneeId }) => {
        creates += 1;
        if (creates > MAX_CREATES) {
          return { error: "Too many tasks created at once. Ask the user to split the request." };
        }
        const parsed = createTaskSchema.safeParse({ workspaceId, boardId, title });
        if (!parsed.success) return { error: parsed.error.issues[0].message };
        const resolved = resolveDue(mentionsDate ? due : undefined, new Date(), timeZone);
        if (resolved.error) return { error: resolved.error };
        const assignee = await checkedAssignee(assigneeId);

        const created = await createTaskCore(supabase, parsed.data);
        if (created.error || !created.task) {
          return { error: created.error ?? "Could not create the task" };
        }

        if (status || resolved.value || assignee.value) {
          const patched = await updateTaskCore(supabase, {
            workspaceId,
            boardId,
            taskId: created.task.id,
            status,
            dueDate: resolved.value,
            assigneeId: assignee.value,
          });
          if (patched.error) return { created: created.task, warning: patched.error };
        }

        const dueText = resolved.value ? `, due ${resolved.value}` : "";
        return {
          created: created.task,
          dueDate: resolved.value ?? null,
          ...(assignee.ignored ? { note: IGNORED_ASSIGNEE_NOTE } : {}),
          message: `Created "${created.task.title}"${dueText}.`,
        };
      },
    }),

    updateTask: tool({
      description:
        "Change one task: status, due date and/or assignee. Omit fields that must stay unchanged.",
      inputSchema: z.object({
        taskId: z.string().uuid(),
        status: statusSchema.optional(),
        due: dueSchema,
        assigneeId: assigneeField,
      }),
      execute: async ({ taskId, status, due, assigneeId }) => {
        singleUpdates += 1;
        if (singleUpdates > MAX_SINGLE_UPDATES) {
          return {
            error:
              "Too many separate changes. Use bulkUpdateTasks with all task ids so the user can confirm.",
          };
        }
        const resolved = resolveDue(mentionsDate ? due : undefined, new Date(), timeZone);
        if (resolved.error) return { error: resolved.error };
        const assignee = await checkedAssignee(assigneeId);

        const { error } = await updateTaskCore(supabase, {
          workspaceId,
          boardId,
          taskId,
          status,
          dueDate: resolved.value,
          assigneeId: assignee.value,
        });
        if (error) return { error };

        const changes: string[] = [];
        if (status) changes.push(`status ${status}`);
        if (resolved.value !== undefined) {
          changes.push(resolved.value ? `due ${resolved.value}` : "due date cleared");
        }
        if (assignee.value !== undefined) {
          changes.push(assignee.value ? "assignee set" : "assignee cleared");
        }
        return {
          ok: true,
          dueDate: resolved.value,
          ...(assignee.ignored ? { note: IGNORED_ASSIGNEE_NOTE } : {}),
          message: changes.length ? `Updated: ${changes.join(", ")}.` : "Nothing to change.",
        };
      },
    }),

    // Needs the user's approval when it touches more than one task (see route).
    bulkUpdateTasks: tool({
      description:
        "Apply the same change (status, due date and/or assignee) to several tasks at once.",
      inputSchema: z.object({
        taskIds: z.array(z.string().uuid()).min(1).max(20),
        status: statusSchema.optional(),
        due: dueSchema,
        assigneeId: assigneeField,
      }),
      execute: async ({ taskIds, status, due, assigneeId }) => {
        const resolved = resolveDue(mentionsDate ? due : undefined, new Date(), timeZone);
        if (resolved.error) return { error: resolved.error };
        const assignee = await checkedAssignee(assigneeId);

        const failed: { taskId: string; error: string }[] = [];
        let updated = 0;
        for (const taskId of taskIds) {
          const { error } = await updateTaskCore(supabase, {
            workspaceId,
            boardId,
            taskId,
            status,
            dueDate: resolved.value,
            assigneeId: assignee.value,
          });
          if (error) failed.push({ taskId, error });
          else updated += 1;
        }
        return {
          updated,
          failed,
          dueDate: resolved.value,
          ...(assignee.ignored ? { note: IGNORED_ASSIGNEE_NOTE } : {}),
          message:
            failed.length === 0
              ? `Updated ${updated} tasks.`
              : `Updated ${updated} of ${taskIds.length} tasks.`,
        };
      },
    }),

    // Always requires the user's approval (see route).
    deleteTask: tool({
      description: "Permanently delete one task.",
      inputSchema: z.object({ taskId: z.string().uuid() }),
      execute: async ({ taskId }) => {
        const { error } = await deleteTaskCore(supabase, { workspaceId, boardId, taskId });
        return error ? { error } : { ok: true, message: "Task deleted." };
      },
    }),
  };
}