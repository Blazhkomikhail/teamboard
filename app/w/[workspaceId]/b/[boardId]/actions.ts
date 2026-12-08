"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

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