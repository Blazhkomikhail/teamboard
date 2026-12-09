import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { InviteForm } from "@/components/InviteForm";
import { CopyInviteLink } from "@/components/CopyInviteLink";
import { createClient } from "@/lib/supabase/server";
import { leaveWorkspace, removeMember, revokeInvitation } from "./actions";
import { MemberRoleSelect } from "@/components/MemberRoleSelect";
import { CreateBoardForm } from "@/components/CreateBoardForm";
import { BillingButton } from "@/components/BillingButton";
import { openBillingPortal, startCheckout } from "./billing/actions";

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
  await connection();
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

  const { data: boards } = await supabase
  .from("boards")
  .select("id, name")
  .eq("workspace_id", workspaceId)
  .order("created_at");

  const isOwner = myRole === "owner";
  const boardLimitReached = workspace.plan === "free" && (boards?.length ?? 0) >= 3;
  const { data: billing } = isOwner
    ? await supabase
        .from("workspace_billing")
        .select("status, current_period_end")
        .eq("workspace_id", workspaceId)
        .maybeSingle()
    : { data: null };

  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{workspace.name}</h1>
        <p className="text-sm text-muted-foreground">
          Plan: {workspace.plan} · your role: {myRole}
        </p>
      </div>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-medium">Boards</h2>
        {boards?.length ? (
          <ul className="flex flex-col gap-2">
            {boards.map((b) => (
              <li key={b.id}>
                <Link
                  href={`/w/${workspaceId}/b/${b.id}`}
                  className="block rounded-lg border p-3 text-sm hover:bg-muted"
                >
                  {b.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No boards yet.</p>
        )}
        {canInvite && !boardLimitReached && <CreateBoardForm workspaceId={workspaceId} />}
        {canInvite && boardLimitReached && (
          <p className="text-sm text-muted-foreground">
            Free plan limit reached (3 boards).{" "}
            {isOwner
              ? "Upgrade to Pro for unlimited boards."
              : "Ask the workspace owner to upgrade."}
          </p>
        )}
      </section>

      {isOwner && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-medium">Billing</h2>
          <p className="text-sm text-muted-foreground">
            {workspace.plan === "pro"
              ? `Pro plan${billing?.status ? ` · ${billing.status}` : ""}${
                  billing?.current_period_end
                    ? ` · current period ends ${billing.current_period_end.slice(0, 10)}`
                    : ""
                }`
              : "Free plan: up to 3 boards."}
          </p>
          <div className="flex gap-2">
            {workspace.plan === "free" && (
              <BillingButton
                action={startCheckout}
                workspaceId={workspaceId}
                label="Upgrade to Pro"
                pendingLabel="Redirecting..."
              />
            )}
            {billing && (
              <BillingButton
                action={openBillingPortal}
                workspaceId={workspaceId}
                label="Manage billing"
                pendingLabel="Opening..."
                variant="outline"
              />
            )}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-medium">Members ({members?.length ?? 0})</h2>
        <ul className="flex flex-col gap-2">
          {members?.map((m) => {
            const isMe = m.user_id === userId;
            const canChangeRole = myRole === "owner" && m.role !== "owner";
            const canRemove =
              !isMe &&
              m.role !== "owner" &&
              (myRole === "owner" || (myRole === "admin" && m.role === "member"));
            const canLeave = isMe && m.role !== "owner";
            const profile = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;

            return (
              <li
                key={m.user_id}
                className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm"
              >
                <span>
                  {profile?.display_name ?? "Unknown"}
                  {isMe && " (you)"}
                </span>
                <div className="flex items-center gap-2">
                  {canChangeRole ? (
                    <MemberRoleSelect workspaceId={workspaceId} userId={m.user_id} role={m.role} />
                  ) : (
                    <span className="text-xs uppercase text-muted-foreground">{m.role}</span>
                  )}
                  {canRemove && (
                    <form action={removeMember}>
                      <input type="hidden" name="workspaceId" value={workspaceId} />
                      <input type="hidden" name="userId" value={m.user_id} />
                      <Button type="submit" variant="ghost" size="sm">Remove</Button>
                    </form>
                  )}
                  {canLeave && (
                    <form action={leaveWorkspace}>
                      <input type="hidden" name="workspaceId" value={workspaceId} />
                      <Button type="submit" variant="ghost" size="sm">Leave</Button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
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