import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { signIn } from "../actions";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Enter</h1>
      <AuthForm action={signIn} submitLabel="Enter" />
      <p className="text-sm">
        Do not have an account? <Link href="/signup" className="underline">Registration</Link>
      </p>
    </main>
  );
}