import { z } from "zod";

const isoDateTime = z.string().datetime({ offset: true });

export const locationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
}).strict();

export const timeWindowSchema = z.object({ startAt: isoDateTime, endAt: isoDateTime }).strict();

export const schedulerInputSchema = z.object({
  scheduleStart: isoDateTime,
  tasks: z.array(z.object({
    id: z.string().min(1),
    jobId: z.string().min(1),
    title: z.string().min(1),
    durationMinutes: z.number().int().positive().max(1440),
    location: locationSchema,
    notBefore: isoDateTime.optional(),
  }).strict()).min(1).max(1000),
  dependencies: z.array(z.object({
    taskId: z.string().min(1),
    dependsOnTaskId: z.string().min(1),
  }).strict()),
  requirements: z.array(z.object({
    taskId: z.string().min(1),
    skill: z.string().trim().min(1).optional(),
    headcount: z.number().int().positive().max(100).default(1),
    partId: z.string().min(1).optional(),
    quantity: z.number().int().positive().optional(),
    permitId: z.string().min(1).optional(),
  }).strict()),
  technicians: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    skills: z.array(z.string().min(1)),
    active: z.boolean().default(true),
    homeBase: locationSchema,
    availability: z.array(timeWindowSchema),
    existingAssignments: z.array(z.object({
      startAt: isoDateTime,
      endAt: isoDateTime,
      location: locationSchema,
    }).strict()).default([]),
  }).strict()),
  parts: z.array(z.object({ id: z.string().min(1), stockLevel: z.number().int().nonnegative() }).strict()),
  permits: z.array(z.object({
    id: z.string().min(1),
    status: z.enum(["PENDING", "APPROVED", "REJECTED"]),
    approvalAt: isoDateTime.nullable(),
  }).strict()),
}).strict();

export type SchedulerInput = z.infer<typeof schedulerInputSchema>;
export type SchedulerTask = SchedulerInput["tasks"][number];
export type Technician = SchedulerInput["technicians"][number];
export type Location = SchedulerInput["tasks"][number]["location"];
export type ScheduleEntry = {
  taskId: string;
  jobId: string;
  earliestStart: string;
  startAt: string;
  endAt: string;
  technicianIds: string[];
};
export type ConflictType =
  | "SKILL_SHORTAGE"
  | "PARTS_SHORTAGE"
  | "PERMIT_DELAY"
  | "AVAILABILITY"
  | "DEPENDENCY_BLOCKED";
export type ScheduleConflict = {
  taskId: string;
  type: ConflictType;
  message: string;
  resourceId?: string;
  relatedTaskIds?: string[];
};
export type ScheduleResult = {
  schedule: ScheduleEntry[];
  earliestStarts: Record<string, string | null>;
  criticalPath: { taskIds: string[]; durationMinutes: number };
  conflicts: ScheduleConflict[];
};
