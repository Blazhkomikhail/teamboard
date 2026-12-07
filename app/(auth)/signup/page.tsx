import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { signUp } from "../actions";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Registration</h1>
      <AuthForm action={signUp} submitLabel="Create account" />
      <p className="text-sm">
        Have an account? <Link href="/login" className="underline">Log in</Link>
      </p>
    </main>
  );
}