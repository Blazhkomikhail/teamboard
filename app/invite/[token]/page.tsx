import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AcceptInvitationForm } from "@/components/AcceptInvitationForm";
import { createClient } from "@/lib/supabase/server";

async function InviteContent({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!z.string().uuid().safeParse(token).success) notFound();

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = data?.claims?.email;

  if (!data?.claims) {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">You&apos;ve been invited to a workspace</h1>
        <p className="text-sm text-muted-foreground">
          Sign in or create an account with the email address the invitation was sent to,
          then open this link again.
        </p>
        <div className="flex gap-3 text-sm underline">
          <Link href="/login">Sign in</Link>
          <Link href="/signup">Sign up</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Join workspace</h1>
      <p className="text-sm text-muted-foreground">
        You are signed in as {email}. The invitation must have been sent to this address.
      </p>
      <AcceptInvitationForm token={token} />
    </div>
  );
}

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
      <Suspense fallback={<p>Loading...</p>}>
        <InviteContent params={params} />
      </Suspense>
    </main>
  );
}