import { z } from "zod";

const supabaseEnvironmentSchema = z.object({
  url: z.url(),
  anonKey: z.string().min(1),
});

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(url && anonKey && !url.includes("your-project") && !anonKey.includes("your-anon-key"));
}

export function getSupabaseConfig(): { url: string; anonKey: string } {
  const result = supabaseEnvironmentSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!result.success) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to enable Supabase auth.");
  return result.data;
}
