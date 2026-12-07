"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createInvitation } from "@/app/w/[workspaceId]/actions";

export function InviteForm({
  workspaceId,
  canInviteAdmin,
}: {
  workspaceId: string;
  canInviteAdmin: boolean;
}) {
  const [state, formAction, pending] = useActionState(createInvitation, undefined);

  return (
    <form action={formAction} className="flex w-full flex-col gap-3">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <Label htmlFor="email">Invite by email</Label>
      <div className="flex gap-2">
        <Input id="email" name="email" type="email" placeholder="name@example.com" required />
        <select name="role" defaultValue="member" className="rounded-md border bg-background px-2 text-sm">
          <option value="member">Member</option>
          {canInviteAdmin && <option value="admin">Admin</option>}
        </select>
        <Button type="submit" disabled={pending}>
          {pending ? "Inviting..." : "Invite"}
        </Button>
      </div>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state?.success && <p className="text-sm text-green-700">{state.success}</p>}
    </form>
  );
}