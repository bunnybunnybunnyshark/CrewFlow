"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const credentialsSchema = z.object({ email: z.email(), password: z.string().min(8).max(128) }).strict();

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError("");
    const credentials = credentialsSchema.safeParse({ email, password });
    if (!credentials.success) {
      setError(credentials.error.issues[0]?.message ?? "Enter a valid email and password.");
      return;
    }
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    const { error: signInError } = await supabase.auth.signInWithPassword(credentials.data);
    setBusy(false);
    if (signInError) {
      setError("We couldn’t sign you in with those credentials.");
      return;
    }
    const requestedPath = searchParams.get("next");
    const nextPath = requestedPath?.startsWith("/") && !requestedPath.startsWith("//") ? requestedPath : "/";
    router.replace(nextPath);
    router.refresh();
  }

  return <form onSubmit={submit} className="mt-8 space-y-5">
    <label className="block text-sm font-medium text-slate-700">Email<input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.currentTarget.value)} required className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-3 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100" /></label>
    <label className="block text-sm font-medium text-slate-700">Password<input autoComplete="current-password" type="password" value={password} onChange={(event) => setPassword(event.currentTarget.value)} required className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-3 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100" /></label>
    {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
    <button disabled={busy} className="w-full rounded-lg bg-blue-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Signing in…" : "Sign in"}</button>
  </form>;
}
