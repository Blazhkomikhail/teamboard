import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { InviteForm } from "@/components/InviteForm";
import { CopyInviteLink } from "@/components/CopyInviteLink";
import { createClient } from "@/lib/supabase/server";
import { revokeInvitation } from "./actions";

async function PendingInvitations({ workspaceId }: { workspaceId: string }) {
  const supabase = await createClient();
  const { data: invitations } = await supabase
    .from("invitations")
    .select("id, email, role, token, expires_at")
    .eq("workspace_id", workspaceId)
    .is("accepted_at", null)
    .order("created_at", { ascending: false });

  if (!invitations?.length) return null;

  return (
    <section className="flex w-full flex-col gap-2">
      <h2 className="text-lg font-medium">Pending invitations</h2>
      <ul className="flex flex-col gap-2">
        {invitations.map((inv) => (
          <li key={inv.id} className="flex items-center justify-between gap-2 rounded-lg border p-3">
            <div className="text-sm">
              <p>{inv.email}</p>
              <p className="text-xs text-muted-foreground">
                {inv.role} · expires {inv.expires_at.slice(0, 10)}
              </p>
            </div>
            <div className="flex gap-2">
              <CopyInviteLink token={inv.token} />
              <form action={revokeInvitation}>
                <input type="hidden" name="id" value={inv.id} />
                <input type="hidden" name="workspaceId" value={workspaceId} />
                <Button type="submit" variant="ghost" size="sm">
                  Revoke
                </Button>
              </form>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function WorkspaceContent({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  if (!z.string().uuid().safeParse(workspaceId).success) notFound();

  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) redirect("/login");

  const { data: workspace } = await supabase
    .from("workspaces")
    .select("id, name, plan")
    .eq("id", workspaceId)
    .maybeSingle();
  if (!workspace) notFound(); // not found or not a member: RLS hides it

  const { data: members } = await supabase
    .from("workspace_members")
    .select("user_id, role, profiles(display_name)")
    .eq("workspace_id", workspaceId)
    .order("created_at");

  const myRole = members?.find((m) => m.user_id === userId)?.role;
  const canInvite = myRole === "owner" || myRole === "admin";

  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{workspace.name}</h1>
        <p className="text-sm text-muted-foreground">
          Plan: {workspace.plan} · your role: {myRole}
        </p>
      </div>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-medium">Members ({members?.length ?? 0})</h2>
        <ul className="flex flex-col gap-2">
          {members?.map((m) => {
            const profile = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;

            return (
            <li key={m.user_id} className="flex items-center justify-between rounded-lg border p-3 text-sm">
              <span>{profile?.display_name ?? "Unknown"}</span>
              <span className="text-xs uppercase text-muted-foreground">{m.role}</span>
            </li>
          )})}
        </ul>
      </section>

      {canInvite && (
        <>
          <InviteForm workspaceId={workspaceId} canInviteAdmin={myRole === "owner"} />
          <PendingInvitations workspaceId={workspaceId} />
        </>
      )}
    </div>
  );
}

export default function WorkspacePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  return (
    <main className="flex min-h-screen flex-col items-center gap-4 p-6">
      <Link href="/dashboard" className="self-start text-sm underline">
        ← Dashboard
      </Link>
      <Suspense fallback={<p>Loading...</p>}>
        <WorkspaceContent params={params} />
      </Suspense>
    </main>
  );
}