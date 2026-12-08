"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createBoard } from "@/app/w/[workspaceId]/actions";

export function CreateBoardForm({ workspaceId }: { workspaceId: string }) {
  const [state, formAction, pending] = useActionState(createBoard, undefined);

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <div className="flex gap-2">
        <Input name="name" placeholder="New board name" required maxLength={80} />
        <Button type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create board"}
        </Button>
      </div>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}