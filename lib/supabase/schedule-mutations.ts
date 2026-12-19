import { z } from "zod";
import { createNotificationTransport, sendScheduleChangeNotifications } from "@/lib/notifications";
import { scheduleNotificationBatchSchema } from "@/lib/notifications/contracts";
import type { getAuthenticatedRequestContext } from "./request-context";

const changeSchema = z.object({
  taskId: z.string().uuid(),
  oldStartAt: z.string().datetime({ offset: true }).nullable().optional(),
  oldEndAt: z.string().datetime({ offset: true }).nullable().optional(),
  oldTechnicianIds: z.array(z.string().uuid()).default([]),
  newStartAt: z.string().datetime({ offset: true }).nullable(),
  newEndAt: z.string().datetime({ offset: true }).nullable(),
  technicianIds: z.array(z.string().uuid()).max(100),
  reason: z.string().max(300).optional(),
}).strict().superRefine((change, context) => {
  if (new Set(change.technicianIds).size !== change.technicianIds.length) context.addIssue({ code: "custom", message: "Technicians must be unique per task." });
  if ((change.newStartAt === null) !== (change.newEndAt === null)) context.addIssue({ code: "custom", message: "A blocked task must omit both new time values." });
  if (change.newStartAt === null && change.technicianIds.length > 0) context.addIssue({ code: "custom", message: "A blocked task cannot have assigned technicians." });
});

export const persistedScheduleChangesSchema = z.array(changeSchema).min(1).max(500);
export type PersistedScheduleChange = z.infer<typeof changeSchema>;
type RequestContext = NonNullable<Awaited<ReturnType<typeof getAuthenticatedRequestContext>>>;
export type MutationAction = "REPLAN_APPROVED" | "TASK_RESCHEDULED";

const taskContactSchema = z.array(z.object({ id: z.string().uuid(), title: z.string(), job_id: z.string().uuid() }));
const assignmentContactSchema = z.array(z.object({ task_id: z.string().uuid(), technician_id: z.string().uuid() }));
const technicianContactSchema = z.array(z.object({ id: z.string().uuid(), name: z.string(), user_id: z.string().uuid().nullable(), phone: z.string().nullable() }));
const userContactSchema = z.array(z.object({ id: z.string().uuid(), email: z.string().nullable() }));
const jobContactSchema = z.array(z.object({ id: z.string().uuid(), customer_id: z.string().uuid() }));
const customerContactSchema = z.array(z.object({ id: z.string().uuid(), name: z.string(), email: z.string().nullable(), phone: z.string().nullable() }));

export async function persistScheduleChanges(
  context: RequestContext,
  rawChanges: unknown,
  action: MutationAction,
): Promise<{ auditRows: number; notifications: { emailsSent: number; smsSent: number; mock: boolean } | null; notificationError?: string }> {
  const changes = persistedScheduleChangesSchema.parse(rawChanges);
  const rpcChanges = changes.map((change) => ({ ...change, action }));
  const { data: auditData, error: auditError } = await context.supabase.rpc("approve_schedule_replan", { p_changes: rpcChanges });
  if (auditError) throw new Error(getMutationErrorMessage(auditError.message));

  try {
    const notifications = await sendPersistedChangeNotifications(context, changes);
    return { auditRows: changes.length, notifications };
  } catch {
    return { auditRows: changes.length, notifications: null, notificationError: "The schedule and audit log were saved, but notifications could not be delivered." };
  }
}

async function sendPersistedChangeNotifications(
  context: RequestContext,
  changes: PersistedScheduleChange[],
): Promise<{ emailsSent: number; smsSent: number; mock: boolean }> {
  const taskIds = [...new Set(changes.map((change) => change.taskId))];
  const { data: taskData, error: taskError } = await context.supabase.from("tasks").select("id, title, job_id").in("id", taskIds).eq("organization_id", context.profile.organizationId);
  if (taskError) throw new Error("Could not load changed tasks.");
  const tasks = taskContactSchema.parse(taskData);
  const jobIds = [...new Set(tasks.map((task) => task.job_id))];
  const { data: jobData, error: jobError } = await context.supabase.from("jobs").select("id, customer_id").in("id", jobIds).eq("organization_id", context.profile.organizationId);
  if (jobError) throw new Error("Could not load affected jobs.");
  const jobs = jobContactSchema.parse(jobData);
  const customerIds = [...new Set(jobs.map((job) => job.customer_id))];
  const { data: customerData, error: customerError } = await context.supabase.from("customers").select("id, name, email, phone").in("id", customerIds).eq("organization_id", context.profile.organizationId);
  if (customerError) throw new Error("Could not load affected customers.");
  const customers = customerContactSchema.parse(customerData);

  const assignmentRows = changes.flatMap((change) => change.oldTechnicianIds.concat(change.technicianIds).map((technicianId) => ({ taskId: change.taskId, technicianId })));
  const technicianIds = [...new Set(assignmentRows.map((assignment) => assignment.technicianId))];
  const { data: technicianData, error: technicianError } = await context.supabase.from("technicians").select("id, name, user_id, phone").in("id", technicianIds).eq("organization_id", context.profile.organizationId);
  if (technicianError) throw new Error("Could not load affected technicians.");
  const technicians = technicianContactSchema.parse(technicianData);
  const userIds = [...new Set(technicians.flatMap((technician) => technician.user_id ? [technician.user_id] : []))];
  const userEmails = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: userData, error: userError } = await context.supabase.from("users").select("id, email").in("id", userIds).eq("organization_id", context.profile.organizationId);
    if (userError) throw new Error("Could not load technician contacts.");
    for (const user of userContactSchema.parse(userData)) if (user.email) userEmails.set(user.id, user.email);
  }

  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const technicianById = new Map(technicians.map((technician) => [technician.id, technician]));
  const batch = scheduleNotificationBatchSchema.parse({
    updates: changes.flatMap((change) => {
      const task = taskById.get(change.taskId);
      const job = task ? jobById.get(task.job_id) : undefined;
      const customer = job ? customerById.get(job.customer_id) : undefined;
      if (!task) return [];
      const recipients = [...new Set([...change.oldTechnicianIds, ...change.technicianIds])]
        .map((id) => technicianById.get(id))
        .filter((technician) => technician !== undefined)
        .map((technician) => ({ name: technician.name, ...(technician.user_id && userEmails.has(technician.user_id) ? { email: userEmails.get(technician.user_id) } : {}), ...(technician.phone ? { phone: technician.phone } : {}) }));
      return [{
        taskTitle: task.title,
        oldStartAt: change.oldStartAt ?? null,
        newStartAt: change.newStartAt,
        technicians: recipients,
        ...(customer ? { customer: { name: customer.name, ...(customer.email ? { email: customer.email } : {}), ...(customer.phone ? { phone: customer.phone } : {}) } } : {}),
      }];
    }),
  });
  return sendScheduleChangeNotifications(createNotificationTransport(), batch);
}

function getMutationErrorMessage(message: string): string {
  if (message.includes("dependency")) return "This change would violate a task dependency. Refresh the schedule and review the downstream tasks.";
  if (message.includes("overlapping")) return "A technician already has a task during that time.";
  if (message.includes("permit")) return "A required permit is not approved for that start time.";
  if (message.includes("skill or headcount")) return "The selected crew does not meet the task requirements.";
  if (message.includes("Only owners")) return "Only owners and dispatchers can approve schedule changes.";
  return "The schedule could not be saved. Refresh the schedule and try again.";
}
