"use server";

import { redirect } from "next/navigation";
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


const memberKeys = z.object({
  workspaceId: z.string().uuid(),
  userId: z.string().uuid(),
});

export async function changeMemberRole(formData: FormData ): Promise<{ error?: string }> {
  const parsed = memberKeys
    .extend({ role: z.enum(["admin", "member"]) })
    .safeParse({
      workspaceId: formData.get("workspaceId"),
      userId: formData.get("userId"),
      role: formData.get("role"),
    });
  if (!parsed.success) return { error: "Invalid input" };
  const { workspaceId, userId, role } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("workspace_members")
    .update({ role })
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .select("user_id");

  if (error || !data?.length) return { error: "Could not change the role" };

  revalidatePath(`/w/${workspaceId}`);
  return {};
}

export async function removeMember(formData: FormData) {
  const parsed = memberKeys.safeParse({
    workspaceId: formData.get("workspaceId"),
    userId: formData.get("userId"),
  });
  if (!parsed.success) return;
  const { workspaceId, userId } = parsed.data;

  const supabase = await createClient();
  await supabase
    .from("workspace_members")
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId);

  revalidatePath(`/w/${workspaceId}`);
}

export async function leaveWorkspace(formData: FormData) {
  const parsed = z.string().uuid().safeParse(formData.get("workspaceId"));
  if (!parsed.success) return;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");

  await supabase
    .from("workspace_members")
    .delete()
    .eq("workspace_id", parsed.data)
    .eq("user_id", userId);

  redirect("/dashboard");
}

const boardSchema = z.object({
  workspaceId: z.string().uuid(),
  name: z
    .string()
    .trim()
    .min(1, "Enter a board name")
    .max(80, "Board name is too long"),
});

export async function createBoard(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = boardSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    name: formData.get("name"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { workspaceId, name } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("boards")
    .insert({ workspace_id: workspaceId, name })
    .select("id")
    .single();

  if (error || !data) {
    if (error?.code === "42501") {
      return { error: "You can't create boards here (admins only, and the Free plan allows 3 boards)" };
    }
    return { error: "Could not create the board" };
  }

  redirect(`/w/${workspaceId}/b/${data.id}`);
}