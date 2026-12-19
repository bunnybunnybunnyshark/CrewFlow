import { NextResponse } from "next/server";
import { z } from "zod";
import { persistScheduleChanges } from "@/lib/supabase/schedule-mutations";
import { getAuthenticatedRequestContext } from "@/lib/supabase/request-context";
import { apiErrorSchema } from "@/lib/validation/api-response";

const requestSchema = z.object({
  taskId: z.string().uuid(),
  startAt: z.string().datetime({ offset: true }),
  technicianIds: z.array(z.string().uuid()).max(100),
}).strict().superRefine((value, context) => {
  if (new Set(value.technicianIds).size !== value.technicianIds.length) context.addIssue({ code: "custom", message: "Technicians must be unique." });
});

const taskSchema = z.object({ id: z.string().uuid(), title: z.string(), duration_min: z.number().int().positive(), scheduled_start: z.string().nullable(), scheduled_end: z.string().nullable() });
const assignmentSchema = z.array(z.object({ technician_id: z.string().uuid() }));

export async function POST(request: Request) {
  const context = await getAuthenticatedRequestContext();
  if (!context) return NextResponse.json({ error: "Sign in to update this schedule." }, { status: 401 });
  if (context.profile.role !== "OWNER" && context.profile.role !== "DISPATCHER") {
    return NextResponse.json({ error: "Only owners and dispatchers can reschedule tasks." }, { status: 403 });
  }
  try {
    const rawBody: unknown = await request.json();
    const parsed = requestSchema.safeParse(rawBody);
    if (!parsed.success) return NextResponse.json({ error: "Invalid task reschedule data." }, { status: 400 });
    const { taskId, startAt, technicianIds } = parsed.data;
    const { data: taskData, error: taskError } = await context.supabase
      .from("tasks")
      .select("id, title, duration_min, scheduled_start, scheduled_end")
      .eq("id", taskId)
      .eq("organization_id", context.profile.organizationId)
      .single();
    if (taskError) return NextResponse.json({ error: "Task not found in this organization." }, { status: 404 });
    const task = taskSchema.parse(taskData);
    const { data: assignmentData, error: assignmentError } = await context.supabase.from("assignments").select("technician_id").eq("task_id", taskId).eq("organization_id", context.profile.organizationId);
    if (assignmentError) return NextResponse.json({ error: "Could not load current task assignments." }, { status: 400 });
    const currentAssignments = assignmentSchema.parse(assignmentData);
    const endAt = new Date(Date.parse(startAt) + task.duration_min * 60_000).toISOString();
    const result = await persistScheduleChanges(context, [{
      taskId,
      oldStartAt: task.scheduled_start,
      oldEndAt: task.scheduled_end,
      oldTechnicianIds: currentAssignments.map((assignment) => assignment.technician_id),
      newStartAt: startAt,
      newEndAt: endAt,
      technicianIds,
      reason: "Dispatcher manually rescheduled task",
    }], "TASK_RESCHEDULED");
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The task could not be rescheduled.";
    return NextResponse.json(apiErrorSchema.parse({ error: message }), { status: 409 });
  }
}
