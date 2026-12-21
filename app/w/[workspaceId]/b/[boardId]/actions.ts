"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  createTaskCore,
  createTaskSchema,
  deleteTaskCore,
  deleteTaskSchema,
  updateTaskCore,
  updateTaskSchema,
} from "@/lib/tasks";

type FormState = { error?: string } | undefined;

export async function createTask(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = createTaskSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    boardId: formData.get("boardId"),
    title: formData.get("title"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await createTaskCore(supabase, parsed.data);
  if (error) return { error };

  revalidatePath(`/w/${parsed.data.workspaceId}/b/${parsed.data.boardId}`);
}

export async function updateTask(input: unknown): Promise<{ error?: string }> {
  const parsed = updateTaskSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input" };

  const supabase = await createClient();
  const { error } = await updateTaskCore(supabase, parsed.data);
  if (error) return { error };

  revalidatePath(`/w/${parsed.data.workspaceId}/b/${parsed.data.boardId}`);
  return {};
}

export async function deleteTask(input: unknown): Promise<{ error?: string }> {
  const parsed = deleteTaskSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input" };

  const supabase = await createClient();
  const { error } = await deleteTaskCore(supabase, parsed.data);
  if (error) return { error };

  revalidatePath(`/w/${parsed.data.workspaceId}/b/${parsed.data.boardId}`);
  return {};
}