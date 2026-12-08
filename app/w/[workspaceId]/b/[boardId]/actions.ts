"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { TablesUpdate } from "@/lib/database.types";

type FormState = { error?: string } | undefined;

const taskSchema = z.object({
  workspaceId: z.string().uuid(),
  boardId: z.string().uuid(),
  title: z
    .string()
    .trim()
    .min(1, "Enter a task title")
    .max(200, "Task title is too long"),
});

export async function createTask(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = taskSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    boardId: formData.get("boardId"),
    title: formData.get("title"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { workspaceId, boardId, title } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("tasks").insert({
    workspace_id: workspaceId,
    board_id: boardId,
    title,
    position: Date.now(), // new tasks go to the end of their column
  });

  if (error) {
    if (error.code === "23503") return { error: "This board no longer exists" };
    if (error.code === "42501") return { error: "You don't have permission to add tasks" };
    return { error: "Could not create the task" };
  }

  revalidatePath(`/w/${workspaceId}/b/${boardId}`);
}

const updateSchema = z.object({
  workspaceId: z.string().uuid(),
  boardId: z.string().uuid(),
  taskId: z.string().uuid(),
  status: z.enum(["todo", "in_progress", "done"]).optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

export async function updateTask(input: unknown): Promise<{ error?: string }> {
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input" };
  const { workspaceId, boardId, taskId, status, assigneeId, dueDate } = parsed.data;

  const patch: TablesUpdate<"tasks"> = {};
  if (status !== undefined) {
    patch.status = status;
    patch.position = Date.now(); // moves the task to the end of its new column
  }
  if (assigneeId !== undefined) patch.assignee_id = assigneeId;
  if (dueDate !== undefined) patch.due_date = dueDate;
  if (Object.keys(patch).length === 0) return {};

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update(patch)
    .eq("id", taskId)
    .eq("board_id", boardId)
    .select("id");

  if (error?.code === "23503") {
    return { error: "That person is not a member of this workspace" };
  }
  if (error || !data?.length) return { error: "Could not update the task" };

  revalidatePath(`/w/${workspaceId}/b/${boardId}`);
  return {};
}

const deleteSchema = z.object({
  workspaceId: z.string().uuid(),
  boardId: z.string().uuid(),
  taskId: z.string().uuid(),
});

export async function deleteTask(input: unknown): Promise<{ error?: string }> {
  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input" };
  const { workspaceId, boardId, taskId } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", taskId)
    .eq("board_id", boardId)
    .select("id");

  if (error || !data?.length) {
    return { error: "Only the author or an admin can delete this task" };
  }

  revalidatePath(`/w/${workspaceId}/b/${boardId}`);
  return {};
}