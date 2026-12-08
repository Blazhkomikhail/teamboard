import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { CreateWorkspaceForm } from "@/components/CreateWorkspaceForm";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/(auth)/actions";

async function UserPanel() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  
  if (!data?.claims) {
    redirect("/login");
  }

  return (
    <div className="flex items-center gap-3">
      <p className="text-sm">Signed in as {String(data.claims.email)}</p>
      <form action={signOut}>
        <Button type="submit" variant="outline" size="sm">
          Sign out
        </Button>
      </form>
    </div>
  );
}

async function WorkspaceList() {
  const supabase = await createClient();
  // RLS returns only the workspaces the current user is a member of.
  const { data: workspaces, error } = await supabase
    .from("workspaces")
    .select("id, name, plan")
    .order("created_at", { ascending: false });
  if (error) throw error;

  if (workspaces.length === 0) {
    return <p className="text-sm text-muted-foreground">No workspaces yet. Create your first one below.</p>;
  }

  return (
    <ul className="flex w-full max-w-sm flex-col gap-2">
      {workspaces.map((w) => (
        <li key={w.id}>
          <Link href={`/w/${w.id}`} className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted">
            <span>{w.name}</span>
            <span className="text-xs uppercase text-muted-foreground">{w.plan}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function DashboardPage() {
  return (
    <main className="flex min-h-screen flex-col items-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <Suspense fallback={<p>Loading...</p>}>
        <UserPanel />
      </Suspense>
      <h2 className="text-lg font-medium">Your workspaces</h2>
      <Suspense fallback={<p>Loading workspaces...</p>}>
        <WorkspaceList />
      </Suspense>
      <CreateWorkspaceForm />
    </main>
  );
}