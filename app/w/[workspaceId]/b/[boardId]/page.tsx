import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { CreateTaskForm } from "@/components/CreateTaskForm";
import { createClient } from "@/lib/supabase/server";

const COLUMNS = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
] as const;

type RouteParams = Promise<{ workspaceId: string; boardId: string }>;

async function BoardContent({ params }: { params: RouteParams }) {
  const raw = await params;
  const ids = z
    .object({ workspaceId: z.string().uuid(), boardId: z.string().uuid() })
    .safeParse(raw);
  if (!ids.success) notFound();
  const { workspaceId, boardId } = ids.data;

  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  if (!claimsData?.claims) redirect("/login");

  const { data: board } = await supabase
    .from("boards")
    .select("id, name")
    .eq("id", boardId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (!board) notFound(); // missing, or hidden by RLS

  const { data: tasks } = await supabase
    .from("tasks")
    .select("id, title, status, due_date")
    .eq("board_id", boardId)
    .order("position")
    .order("created_at");

  return (
    <div className="flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href={`/w/${workspaceId}`} className="text-sm underline">
          ← Workspace
        </Link>
        <h1 className="text-2xl font-semibold">{board.name}</h1>
      </div>

      <CreateTaskForm workspaceId={workspaceId} boardId={boardId} />

      <div className="grid gap-4 md:grid-cols-3">
        {COLUMNS.map((col) => {
          const items = tasks?.filter((t) => t.status === col.value) ?? [];
          return (
            <section key={col.value} className="flex flex-col gap-2 rounded-lg bg-muted/40 p-3">
              <h2 className="text-sm font-medium">
                {col.label} ({items.length})
              </h2>
              <ul className="flex flex-col gap-2">
                {items.map((t) => (
                  <li key={t.id} className="rounded-md border bg-background p-3 text-sm">
                    <p>{t.title}</p>
                    {t.due_date && (
                      <p className="text-xs text-muted-foreground">Due {t.due_date}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export default function BoardPage({ params }: { params: RouteParams }) {
  return (
    <main className="flex min-h-screen flex-col items-center p-6">
      <Suspense fallback={<p>Loading...</p>}>
        <BoardContent params={params} />
      </Suspense>
    </main>
  );
}