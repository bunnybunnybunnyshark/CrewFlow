import { z } from "zod";
import { weekDays } from "@/lib/demo-schedule";
import type { DemoJob, DemoTask, DemoTechnician } from "@/lib/demo-schedule";
import type { SchedulerInput } from "@/lib/scheduler/types";
import type { AuthenticatedProfile } from "./auth";
import { createSupabaseServerClient } from "./server";

const nullableText = z.string().nullable();
const coordinate = z.union([z.number(), z.string().transform(Number)]).nullable();
const jobRowsSchema = z.array(z.object({ id: z.string().uuid(), title: z.string(), customer_id: z.string().uuid(), priority: z.number().int(), due_at: nullableText, status: z.string() }));
const customerRowsSchema = z.array(z.object({ id: z.string().uuid(), name: z.string(), email: nullableText, phone: nullableText, address: z.string(), latitude: coordinate, longitude: coordinate }));
const taskRowsSchema = z.array(z.object({ id: z.string().uuid(), job_id: z.string().uuid(), title: z.string(), duration_min: z.number().int().positive(), status: z.enum(["BLOCKED", "READY", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "LATE"]), scheduled_start: nullableText, scheduled_end: nullableText }));
const dependencyRowsSchema = z.array(z.object({ task_id: z.string().uuid(), depends_on_task_id: z.string().uuid() }));
const assignmentRowsSchema = z.array(z.object({ task_id: z.string().uuid(), technician_id: z.string().uuid(), start_at: z.string(), end_at: z.string() }));
const requirementRowsSchema = z.array(z.object({ task_id: z.string().uuid(), skill: nullableText, headcount: z.number().int(), part_id: z.string().uuid().nullable(), part_qty: z.number().int().nullable(), permit_id: z.string().uuid().nullable() }));
const technicianRowsSchema = z.array(z.object({ id: z.string().uuid(), name: z.string(), skills: z.array(z.string()), working_hours: z.record(z.string(), z.object({ start: z.string(), end: z.string() })), home_base_lat: coordinate, home_base_lng: coordinate, active: z.boolean() }));
const partRowsSchema = z.array(z.object({ id: z.string().uuid(), stock_level: z.number().int().nonnegative() }));
const permitRowsSchema = z.array(z.object({ id: z.string().uuid(), status: z.enum(["PENDING", "APPROVED", "REJECTED"]), approval_date: nullableText }));

const statusLabels: Record<"BLOCKED" | "READY" | "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "LATE", DemoTask["status"]> = {
  BLOCKED: "Blocked", READY: "Ready", SCHEDULED: "Scheduled", IN_PROGRESS: "In progress", COMPLETED: "Completed", LATE: "Late",
};
const technicianColors = ["#2563eb", "#7c3aed", "#0891b2", "#ea580c", "#16a34a", "#db2777"];

export type LiveDispatcherData = {
  workspaceName: string;
  profileName: string;
  jobs: DemoJob[];
  tasks: DemoTask[];
  technicians: DemoTechnician[];
  schedulerInput: SchedulerInput;
};

export async function loadLiveDispatcherData(profile: AuthenticatedProfile): Promise<LiveDispatcherData> {
  const supabase = await createSupabaseServerClient();
  const [organizationResult, jobsResult, customersResult, tasksResult, dependenciesResult, assignmentsResult, requirementsResult, techniciansResult, partsResult, permitsResult] = await Promise.all([
    supabase.from("organizations").select("id, name, timezone").eq("id", profile.organizationId).single(),
    supabase.from("jobs").select("id, title, customer_id, priority, due_at, status").eq("organization_id", profile.organizationId).neq("status", "CANCELLED"),
    supabase.from("customers").select("id, name, email, phone, address, latitude, longitude").eq("organization_id", profile.organizationId),
    supabase.from("tasks").select("id, job_id, title, duration_min, status, scheduled_start, scheduled_end").eq("organization_id", profile.organizationId),
    supabase.from("task_dependencies").select("task_id, depends_on_task_id"),
    supabase.from("assignments").select("task_id, technician_id, start_at, end_at").eq("organization_id", profile.organizationId),
    supabase.from("task_requirements").select("task_id, skill, headcount, part_id, part_qty, permit_id"),
    supabase.from("technicians").select("id, name, skills, working_hours, home_base_lat, home_base_lng, active").eq("organization_id", profile.organizationId).eq("active", true),
    supabase.from("parts").select("id, stock_level").eq("organization_id", profile.organizationId),
    supabase.from("permits").select("id, status, approval_date").eq("organization_id", profile.organizationId),
  ]);
  const organization = requireData(organizationResult, "organization");
  const jobs = jobRowsSchema.parse(requireData(jobsResult, "jobs"));
  const customers = customerRowsSchema.parse(requireData(customersResult, "customers"));
  const allTasks = taskRowsSchema.parse(requireData(tasksResult, "tasks"));
  const dependencies = dependencyRowsSchema.parse(requireData(dependenciesResult, "task dependencies"));
  const assignments = assignmentRowsSchema.parse(requireData(assignmentsResult, "assignments"));
  const requirements = requirementRowsSchema.parse(requireData(requirementsResult, "task requirements"));
  const technicians = technicianRowsSchema.parse(requireData(techniciansResult, "technicians"));
  const parts = partRowsSchema.parse(requireData(partsResult, "parts"));
  const permits = permitRowsSchema.parse(requireData(permitsResult, "permits"));

  const jobIds = new Set(jobs.map((job) => job.id));
  const tasks = allTasks.filter((task) => jobIds.has(task.job_id));

  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const tasksByJob = new Map<string, typeof tasks>();
  for (const task of tasks) tasksByJob.set(task.job_id, [...(tasksByJob.get(task.job_id) ?? []), task]);
  const demoJobs: DemoJob[] = jobs.map((job, index) => {
    const customer = customerById.get(job.customer_id);
    return {
      id: job.id,
      title: job.title,
      customer: customer?.name ?? "Customer",
      address: customer?.address ?? "Address not set",
      email: customer?.email ?? undefined,
      phone: customer?.phone ?? undefined,
      latitude: toNumber(customer?.latitude) ?? undefined,
      longitude: toNumber(customer?.longitude) ?? undefined,
      priority: job.priority <= 1 ? "Urgent" : job.priority <= 2 ? "High" : "Normal",
      color: ["blue", "violet", "amber"][index % 3] as DemoJob["color"],
    };
  });
  const demoTechs: DemoTechnician[] = technicians.map((technician, index) => ({
    id: technician.id,
    name: technician.name,
    initials: technician.name.split(/\s+/).map((part) => part[0] ?? "").join("").slice(0, 2).toLocaleUpperCase(),
    role: technician.skills.join(" · "),
    color: technicianColors[index % technicianColors.length] ?? "#2563eb",
  }));

  const demoTasks: DemoTask[] = tasks.map((task) => {
    const startAt = task.scheduled_start ?? dateTimeInZone(weekDays[0]?.date ?? "2026-12-07", "08:00", organization.timezone);
    const endAt = task.scheduled_end ?? new Date(Date.parse(startAt) + task.duration_min * 60_000).toISOString();
    return {
      id: task.id,
      jobId: task.job_id,
      title: task.title,
      startAt,
      endAt,
      technicianIds: assignments.filter((assignment) => assignment.task_id === task.id).map((assignment) => assignment.technician_id),
      dependsOn: dependencies.filter((dependency) => dependency.task_id === task.id).map((dependency) => dependency.depends_on_task_id),
      status: statusLabels[task.status],
    };
  });

  const firstHome = technicians[0];
  const fallbackLocation = {
    latitude: toNumber(firstHome?.home_base_lat) ?? 40.7128,
    longitude: toNumber(firstHome?.home_base_lng) ?? -74.006,
  };
  const lockedTasks = new Set(tasks.filter((task) => task.status === "COMPLETED" || task.status === "IN_PROGRESS").map((task) => task.id));
  const schedulableTasks = tasks.filter((task) => !lockedTasks.has(task.id));
  const schedulerInput: SchedulerInput = {
    scheduleStart: dateTimeInZone(weekDays[0]?.date ?? "2026-12-07", "08:00", organization.timezone),
    tasks: schedulableTasks.map((task) => {
      const job = jobById.get(task.job_id);
      const customer = job ? customerById.get(job.customer_id) : undefined;
      const latitude = toNumber(customer?.latitude) ?? fallbackLocation.latitude;
      const longitude = toNumber(customer?.longitude) ?? fallbackLocation.longitude;
      const completedPredecessorEnds = dependencies
        .filter((dependency) => dependency.task_id === task.id && lockedTasks.has(dependency.depends_on_task_id))
        .flatMap((dependency) => {
          const predecessor = tasks.find((candidate) => candidate.id === dependency.depends_on_task_id);
          return predecessor?.scheduled_end ? [Date.parse(predecessor.scheduled_end)] : [];
        });
      const notBefore = Math.max(task.scheduled_start ? Date.parse(task.scheduled_start) : 0, ...completedPredecessorEnds);
      return {
        id: task.id,
        jobId: task.job_id,
        title: task.title,
        durationMinutes: task.duration_min,
        location: { latitude, longitude },
        ...(notBefore > 0 ? { notBefore: new Date(notBefore).toISOString() } : {}),
      };
    }),
    dependencies: dependencies.filter((edge) => !lockedTasks.has(edge.task_id) && !lockedTasks.has(edge.depends_on_task_id)).map(({ task_id, depends_on_task_id }) => ({ taskId: task_id, dependsOnTaskId: depends_on_task_id })),
    requirements: requirements.filter((requirement) => !lockedTasks.has(requirement.task_id)).map((requirement) => ({
      taskId: requirement.task_id,
      ...(requirement.skill ? { skill: requirement.skill } : {}),
      headcount: requirement.headcount,
      ...(requirement.part_id ? { partId: requirement.part_id, quantity: requirement.part_qty ?? 1 } : {}),
      ...(requirement.permit_id ? { permitId: requirement.permit_id } : {}),
    })),
    technicians: technicians.map((technician) => ({
      id: technician.id,
      name: technician.name,
      skills: technician.skills,
      active: technician.active,
      homeBase: { latitude: toNumber(technician.home_base_lat) ?? fallbackLocation.latitude, longitude: toNumber(technician.home_base_lng) ?? fallbackLocation.longitude },
      availability: weekDays.flatMap((day) => {
        const hours = technician.working_hours[day.label.toLocaleLowerCase()];
        return hours ? [{ startAt: dateTimeInZone(day.date, hours.start, organization.timezone), endAt: dateTimeInZone(day.date, hours.end, organization.timezone) }] : [];
      }),
      existingAssignments: [],
    })),
    parts: parts.map((part) => ({ id: part.id, stockLevel: part.stock_level })),
    permits: permits.map((permit) => ({ id: permit.id, status: permit.status, approvalAt: permit.approval_date })),
  };

  return { workspaceName: organization.name, profileName: profile.fullName, jobs: demoJobs, tasks: demoTasks, technicians: demoTechs, schedulerInput };
}

function requireData<T>(result: { data: T | null; error: { message: string } | null }, label: string): T {
  if (result.error) throw new Error(`Could not load ${label}.`);
  if (result.data === null) throw new Error(`No ${label} data is available for this organization.`);
  return result.data;
}

function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function dateTimeInZone(date: string, time: string, timeZone: string): string {
  const targetWallClockAsUtc = Date.parse(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(targetWallClockAsUtc));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const zoneWallClockAsUtc = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second));
  return new Date(targetWallClockAsUtc - (zoneWallClockAsUtc - targetWallClockAsUtc)).toISOString();
}
