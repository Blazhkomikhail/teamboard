"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type FormState = { error?: string; success?: string } | undefined;

const inviteSchema = z.object({
  workspaceId: z.string().uuid(),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  role: z.enum(["admin", "member"]),
});

export async function createInvitation(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = inviteSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    email: formData.get("email"),
    role: formData.get("role"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { workspaceId, email, role } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase
    .from("invitations")
    .insert({ workspace_id: workspaceId, email, role });

  if (error) {
    if (error.code === "23505") return { error: "This email already has a pending invitation" };
    if (error.code === "42501") return { error: "You don't have permission to invite with this role" };
    return { error: "Could not create the invitation" };
  }

  revalidatePath(`/w/${workspaceId}`);
  return { success: "Invitation created. Copy the link below and send it to the invitee." };
}

export async function revokeInvitation(formData: FormData) {
  const id = z.string().uuid().parse(formData.get("id"));
  const workspaceId = z.string().uuid().parse(formData.get("workspaceId"));

  const supabase = await createClient();
  await supabase.from("invitations").delete().eq("id", id);

  revalidatePath(`/w/${workspaceId}`);
}