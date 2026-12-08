"use client";

import { useState, useTransition } from "react";
import { changeMemberRole } from "@/app/w/[workspaceId]/actions";

export function MemberRoleSelect({
  workspaceId,
  userId,
  role,
}: {
  workspaceId: string;
  userId: string;
  role: string;
}) {
  const [value, setValue] = useState(role);
  const [syncedRole, setSyncedRole] = useState(role);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Follow the server value whenever the prop actually changes.
  if (role !== syncedRole) {
    setSyncedRole(role);
    setValue(role);
  }

  function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const next = e.target.value;
    const previous = value;
    setValue(next);
    setError(null);

    const formData = new FormData();
    formData.set("workspaceId", workspaceId);
    formData.set("userId", userId);
    formData.set("role", next);

    startTransition(async () => {
      const result = await changeMemberRole(formData);
      if (result.error) {
        setValue(previous);
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <select
        value={value}
        onChange={onChange}
        disabled={pending}
        className="rounded-md border bg-background px-2 py-1 text-xs"
      >
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </select>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}