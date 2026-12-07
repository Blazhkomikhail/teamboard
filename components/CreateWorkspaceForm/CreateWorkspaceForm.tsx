"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createWorkspace } from "@/app/dashboard/actions";

export function CreateWorkspaceForm() {
  const [state, formAction, pending] = useActionState(createWorkspace, undefined);

  return (
    <form action={formAction} className="flex w-full max-w-sm flex-col gap-3">
      <Label htmlFor="name">New workspace</Label>
      <div className="flex gap-2">
        <Input id="name" name="name" placeholder="My team" required maxLength={80} />
        <Button type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create"}
        </Button>
      </div>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}