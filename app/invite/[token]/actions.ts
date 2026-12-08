"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type FormState = { error?: string } | undefined;

export async function acceptInvitation(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = z.string().uuid().safeParse(formData.get("token"));
  if (!parsed.success) {
    return { error: "Invalid invitation link" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invitation", {
    _token: parsed.data,
  });

  if (error || !data) {
    return {
      error:
        error?.code === "P0001"
          ? error.message
          : "Could not accept the invitation",
    };
  }

  redirect(`/w/${data}`);
}