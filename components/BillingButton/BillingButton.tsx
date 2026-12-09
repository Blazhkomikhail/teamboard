"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";

type State = { error?: string } | undefined;

export function BillingButton({
  action,
  workspaceId,
  label,
  pendingLabel,
  variant = "default",
}: {
  action: (prev: State, formData: FormData) => Promise<State>;
  workspaceId: string;
  label: string;
  pendingLabel: string;
  variant?: "default" | "outline";
}) {
  const [state, formAction, pending] = useActionState(action, undefined);

  return (
    <form action={formAction} className="flex flex-col gap-1">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <Button type="submit" variant={variant} disabled={pending}>
        {pending ? pendingLabel : label}
      </Button>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}