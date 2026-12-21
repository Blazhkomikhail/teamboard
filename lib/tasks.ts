import "server-only";
import { z } from "zod";
import type { TablesUpdate } from "@/lib/database.types";
import type { createClient } from "@/lib/supabase/server";

// Same client type the server actions use (RLS applies as the signed-in user).
type Db = Awaited<ReturnType<typeof createClient>>;

export const TASK_STATUSES = ["todo", "in_progress", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

// YYYY-MM-DD that is also a real calendar date.
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the YYYY-MM-DD format")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "That date does not exist");

export const createTaskSchema = z.object({
  workspaceId: z.string().uuid(),
  boardId: z.string().uuid(),
  title: z
    .string()
    .trim()
    .min(1, "Enter a task title")
    .max(200, "Task title is too long"),
});

export const updateTaskSchema = z.object({
  workspaceId: z.string().uuid(),
  boardId: z.string().uuid(),
  taskId: z.string().uuid(),
  status: z.enum(TASK_STATUSES).optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  dueDate: isoDateSchema.nullable().optional(),
});

export const deleteTaskSchema = z.object({
  workspaceId: z.string().uuid(),
  boardId: z.string().uuid(),
  taskId: z.string().uuid(),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type DeleteTaskInput = z.infer<typeof deleteTaskSchema>;

export type TaskRow = {
  id: string;
  title: string;
  status: TaskStatus;
  assignee_id: string | null;
  due_date: string | null;
};

export async function createTaskCore(
  supabase: Db,
  input: CreateTaskInput,
): Promise<{ error?: string; task?: { id: string; title: string } }> {
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      workspace_id: input.workspaceId,
      board_id: input.boardId,
      title: input.title,
      position: Date.now(), // new tasks go to the end of their column
    })
    .select("id, title")
    .single();

  if (error) {
    if (error.code === "23503") return { error: "This board no longer exists" };
    if (error.code === "42501") return { error: "You don't have permission to add tasks" };
    return { error: "Could not create the task" };
  }
  return { task: data };
}

export async function updateTaskCore(
  supabase: Db,
  input: UpdateTaskInput,
): Promise<{ error?: string }> {
  const patch: TablesUpdate<"tasks"> = {};
  if (input.status !== undefined) {
    patch.status = input.status;
    patch.position = Date.now(); // moves the task to the end of its new column
  }
  if (input.assigneeId !== undefined) patch.assignee_id = input.assigneeId;
  if (input.dueDate !== undefined) patch.due_date = input.dueDate;
  if (Object.keys(patch).length === 0) return {};

  const { data, error } = await supabase
    .from("tasks")
    .update(patch)
    .eq("id", input.taskId)
    .eq("board_id", input.boardId)
    .select("id");

  if (error?.code === "23503") {
    return { error: "That person is not a member of this workspace" };
  }
  if (error || !data?.length) return { error: "Could not update the task" };
  return {};
}

export async function deleteTaskCore(
  supabase: Db,
  input: DeleteTaskInput,
): Promise<{ error?: string }> {
  const { data, error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", input.taskId)
    .eq("board_id", input.boardId)
    .select("id");

  if (error || !data?.length) {
    return { error: "Only the author or an admin can delete this task" };
  }
  return {};
}

export async function listBoardTasks(
  supabase: Db,
  boardId: string,
): Promise<{ error?: string; tasks?: TaskRow[] }> {
  const { data, error } = await supabase
    .from("tasks")
    .select("id, title, status, assignee_id, due_date")
    .eq("board_id", boardId)
    .order("position", { ascending: true })
    .limit(200);

  if (error) return { error: "Could not load tasks" };
  return { tasks: data as TaskRow[] };
}