import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { CreateTaskForm } from "@/components/CreateTaskForm";
import { TaskCard } from "@/components/TaskCard";
import { createClient } from "@/lib/supabase/server";
import { BoardRealtime } from "@/components/BoardRealtime"
import { BoardAssistant } from "@/components/BoardAssistant";

const COLUMNS = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
] as const;

type RouteParams = Promise<{ workspaceId: string; boardId: string }>;

async function BoardContent({ params }: { params: RouteParams }) {
  await connection();
  
  const raw = await params;
  const ids = z
    .object({ workspaceId: z.string().uuid(), boardId: z.string().uuid() })
    .safeParse(raw);
  if (!ids.success) notFound();
  const { workspaceId, boardId } = ids.data;

  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) redirect("/login");

  const { data: board } = await supabase
    .from("boards")
    .select("id, name")
    .eq("id", boardId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (!board) notFound(); // missing, or hidden by RLS

  const [{ data: tasks }, { data: memberRows }] = await Promise.all([
    supabase
      .from("tasks")
      .select("id, title, status, due_date, assignee_id, created_by")
      .eq("board_id", boardId)
      .order("position")
      .order("created_at"),
    supabase
      .from("workspace_members")
      .select("user_id, role, profiles(display_name)")
      .eq("workspace_id", workspaceId)
      .order("created_at"),
  ]);

  
  const members = (memberRows ?? []).map((m) => {
    const profile = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
    return {
      userId: m.user_id,
      name: profile?.display_name ?? "Unknown",
    }
  });
  const myRole = memberRows?.find((m) => m.user_id === userId)?.role;
  const isAdmin = myRole === "owner" || myRole === "admin";
  const taskIds = (tasks ?? []).map((t) => t.id);

  return (
    <div className="flex w-full h-full grow max-w-5xl flex-col gap-6">
      <BoardRealtime boardId={boardId} taskIds={taskIds} />

      <div className="flex flex-col gap-1">
        <Link href={`/w/${workspaceId}`} className="text-sm underline">
          ← Workspace
        </Link>
        <h1 className="text-2xl font-semibold">{board.name}</h1>
      </div>

      <CreateTaskForm workspaceId={workspaceId} boardId={boardId} />

      <div className="grid grow gap-4 md:grid-cols-3">
        {COLUMNS.map((col) => {
          const items = tasks?.filter((t) => t.status === col.value) ?? [];
          return (
            <section
              key={col.value}
              className="flex flex-col gap-2 rounded-lg bg-muted/40 p-3"
            >
              <h2 className="text-sm font-medium">
                {col.label} ({items.length})
              </h2>
              <ul className="flex flex-col gap-2">
                {items.map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    workspaceId={workspaceId}
                    boardId={boardId}
                    members={members}
                    canDelete={isAdmin || t.created_by === userId}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <BoardAssistant
        boardId={boardId}
        tasks={(tasks ?? []).map((t) => ({ id: t.id, title: t.title }))}
      />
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