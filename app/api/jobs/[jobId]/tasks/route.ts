import { NextResponse } from "next/server";
import { z } from "zod";
import { taskChangeSchema } from "@/lib/job-tasks";
import { getAuthenticatedRequestContext } from "@/lib/supabase/request-context";

const uuid = z.string().uuid();

export async function POST(request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const context = await getAuthenticatedRequestContext();
  if (!context) return NextResponse.json({ error: "Sign in to manage tasks." }, { status: 401 });
  if (context.profile.role !== "OWNER" && context.profile.role !== "DISPATCHER") {
    return NextResponse.json({ error: "Only owners and dispatchers can manage tasks." }, { status: 403 });
  }
  const jobId = uuid.safeParse((await params).jobId);
  if (!jobId.success) return NextResponse.json({ error: "Invalid job." }, { status: 400 });
  try {
    const raw: unknown = await request.json();
    const parsed = taskChangeSchema.safeParse(raw);
    if (!parsed.success) return NextResponse.json({ error: "Check the task details." }, { status: 400 });
    const change = parsed.data;
    const ids = change.type === "add" ? [change.technicianId, change.afterTaskId].filter((id): id is string => id !== null)
      : change.type === "remove" ? [change.taskId] : change.taskIds;
    if (ids.some((id) => !uuid.safeParse(id).success)) {
      return NextResponse.json({ error: "Invalid task or technician." }, { status: 400 });
    }
    const { data, error } = await context.supabase.rpc("manage_job_tasks", { p_job_id: jobId.data, p_change: change });
    if (error) {
      const message = error.code === "P0001" ? error.message : "The task change could not be saved.";
      return NextResponse.json({ error: message }, { status: 409 });
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ error: "The task change could not be saved." }, { status: 400 });
  }
}
