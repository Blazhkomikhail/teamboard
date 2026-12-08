"use client";

import { useOptimistic } from "react";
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
  const [optimisticRole, setOptimisticRole] = useOptimistic(role);

  async function action(formData: FormData) {
    setOptimisticRole(String(formData.get("role")));
    await changeMemberRole(formData);
  }

  return (
    <form action={action}>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="userId" value={userId} />
      <select
        name="role"
        value={optimisticRole}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="rounded-md border bg-background px-2 py-1 text-xs"
      >
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </select>
    </form>
  );
}