"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type FormState = { error?: string } | undefined;

const nameSchema = z
  .string()
  .trim()
  .min(1, "Workspace name is required")
  .max(80, "Workspace name must be at most 80 characters");

export async function createWorkspace(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = nameSchema.safeParse(formData.get("name"));
  
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_workspace", {
    _name: parsed.data,
  });
  
  if (error) return { error: error.message };

  revalidatePath("/dashboard");
  redirect(`/w/${data}`);
}