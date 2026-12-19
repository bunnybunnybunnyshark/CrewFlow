import { z } from "zod";
import { createSupabaseServerClient } from "./server";

const profileSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  full_name: z.string(),
  role: z.enum(["OWNER", "DISPATCHER", "TECHNICIAN"]),
}).strict();

export async function getAuthenticatedRequestContext() {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data, error: profileError } = await supabase
    .from("users")
    .select("id, organization_id, full_name, role")
    .eq("id", user.id)
    .single();
  if (profileError) return null;
  const profile = profileSchema.safeParse(data);
  if (!profile.success) return null;
  return {
    supabase,
    profile: {
      id: profile.data.id,
      organizationId: profile.data.organization_id,
      fullName: profile.data.full_name,
      role: profile.data.role,
    },
  };
}
