import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

async function WorkspaceContent({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  if (!z.string().uuid().safeParse(workspaceId).success) notFound();

  const supabase = await createClient();
  const { data: workspace } = await supabase
    .from("workspaces")
    .select("id, name, plan")
    .eq("id", workspaceId)
    .maybeSingle();
  if (!workspace) notFound(); // not found or not a member: RLS hides it

  const { data: members } = await supabase
    .from("workspace_members")
    .select("user_id, role")
    .eq("workspace_id", workspaceId);

  return (
    <>
      <h1 className="text-2xl font-semibold">{workspace.name}</h1>
      <p className="text-sm text-muted-foreground">
        Plan: {workspace.plan} · {members?.length ?? 0} member(s)
      </p>
    </>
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