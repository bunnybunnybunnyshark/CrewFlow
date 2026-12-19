import { Suspense } from "react";
import Link from "next/link";
import LoginForm from "./login-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return <main className="grid min-h-screen place-items-center bg-[#f5f6f8] px-5 py-16">
    <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <Link href="/" className="flex items-center gap-3 font-semibold"><span className="grid size-9 place-items-center rounded-xl bg-blue-700 text-white">C</span>CrewFlow</Link>
      <h1 className="mt-8 text-2xl font-semibold tracking-tight">Sign in to your workspace</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">Use the account invited by your organization owner.</p>
      {!isSupabaseConfigured() ? <p className="mt-6 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Add your Supabase project URL and anon key to enable sign-in.</p> : <Suspense fallback={<p className="mt-8 text-sm text-slate-500">Loading sign-in…</p>}><LoginForm /></Suspense>}
    </section>
  </main>;
}
