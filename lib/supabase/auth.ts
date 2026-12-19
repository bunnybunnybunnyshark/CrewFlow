import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "./server";

export type AuthenticatedProfile = {
  id: string;
  organizationId: string;
  fullName: string;
  role: "OWNER" | "DISPATCHER" | "TECHNICIAN";
};

export async function getAuthenticatedProfile(): Promise<AuthenticatedProfile | null> {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("id, organization_id, full_name, role")
    .eq("id", user.id)
    .single();
  if (profileError || !profile) return null;
  if (profile.role !== "OWNER" && profile.role !== "DISPATCHER" && profile.role !== "TECHNICIAN") return null;
  return {
    id: profile.id,
    organizationId: profile.organization_id,
    fullName: profile.full_name,
    role: profile.role,
  };
}

export async function requireAuthenticatedProfile(): Promise<AuthenticatedProfile> {
  const profile = await getAuthenticatedProfile();
  if (!profile) redirect("/login");
  return profile;
}
