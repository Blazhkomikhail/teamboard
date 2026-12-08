"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function BoardRealtime({
  boardId,
  taskIds = [],
}: {
  boardId: string;
  taskIds?: string[];
}) {
  const router = useRouter();
  const taskIdsRef = useRef(taskIds);

  useEffect(() => {
    taskIdsRef.current = taskIds;
  }, [taskIds]);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let channel: ReturnType<typeof supabase.channel> | undefined;

    // Coalesce bursts of events into one refresh.
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 150);
    };

    (async () => {
      // Make sure Realtime uses the signed-in user's JWT, so RLS applies.
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      supabase.realtime.setAuth(data.session?.access_token ?? null);

      channel = supabase
        .channel(`board:${boardId}`)
        .on(
          "postgres_changes",
          // No server-side filter: DELETE events cannot be filtered.
          { event: "*", schema: "public", table: "tasks" },
          (payload) => {
            if (payload.eventType === "DELETE") {
              const id = (payload.old as { id?: string }).id;
              if (id && taskIdsRef.current.includes(id)) refresh();
            } else if ((payload.new as { board_id?: string }).board_id === boardId) {
              refresh();
            }
          },
        )
        .subscribe();
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (channel) supabase.removeChannel(channel);
    };
  }, [boardId, router]);

  return null;
}