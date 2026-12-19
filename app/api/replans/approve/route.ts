import { NextResponse } from "next/server";
import { z } from "zod";
import { persistedScheduleChangesSchema, persistScheduleChanges } from "@/lib/supabase/schedule-mutations";
import { getAuthenticatedRequestContext } from "@/lib/supabase/request-context";
import { apiErrorSchema } from "@/lib/validation/api-response";

const requestSchema = z.object({ changes: persistedScheduleChangesSchema }).strict();

export async function POST(request: Request) {
  const context = await getAuthenticatedRequestContext();
  if (!context) return NextResponse.json({ error: "Sign in to update this schedule." }, { status: 401 });
  if (context.profile.role !== "OWNER" && context.profile.role !== "DISPATCHER") {
    return NextResponse.json({ error: "Only owners and dispatchers can approve re-plans." }, { status: 403 });
  }
  try {
    const rawBody: unknown = await request.json();
    const parsed = requestSchema.safeParse(rawBody);
    if (!parsed.success) return NextResponse.json({ error: "Invalid re-plan approval data." }, { status: 400 });
    const result = await persistScheduleChanges(context, parsed.data.changes, "REPLAN_APPROVED");
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The schedule could not be saved.";
    const safe = apiErrorSchema.parse({ error: message });
    return NextResponse.json(safe, { status: 409 });
  }
}
