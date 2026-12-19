import { z } from "zod";
import { SchedulerError } from "../scheduler/errors";
import { scheduleJobs } from "../scheduler";
import { schedulerInputSchema } from "../scheduler/types";
import type { ScheduleEntry, ScheduleResult, SchedulerInput } from "../scheduler/types";

export const disruptionTypeSchema = z.enum(["TASK_LATE", "TECHNICIAN_SICK", "PARTS_DELAYED", "PERMIT_DELAYED"]);
export const disruptionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("TASK_LATE"), taskId: z.string().min(1), delayMinutes: z.number().int().positive().max(1440) }).strict(),
  z.object({ type: z.literal("TECHNICIAN_SICK"), technicianId: z.string().min(1) }).strict(),
  z.object({ type: z.literal("PARTS_DELAYED"), partId: z.string().min(1), stockLevel: z.number().int().nonnegative() }).strict(),
  z.object({ type: z.literal("PERMIT_DELAYED"), permitId: z.string().min(1), approvalAt: z.string().datetime({ offset: true }).nullable() }).strict(),
]);

export type ScheduleDisruption = z.infer<typeof disruptionSchema>;
export type ScheduleDisruptionType = z.infer<typeof disruptionTypeSchema>;
export type ScheduleChange = {
  taskId: string;
  old: ScheduleEntry | null;
  new: ScheduleEntry | null;
  reason: string;
};
export type ReplanPreview = {
  disruption: ScheduleDisruption;
  oldSchedule: ScheduleResult;
  newSchedule: ScheduleResult;
  changes: ScheduleChange[];
  requiresApproval: true;
};

export function proposeReplan(rawInput: unknown, oldSchedule: ScheduleResult, rawDisruption: unknown): ReplanPreview {
  const inputResult = schedulerInputSchema.safeParse(rawInput);
  if (!inputResult.success) {
    const details = inputResult.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`);
    throw new SchedulerError("INVALID_INPUT", `Invalid scheduler input: ${details.join("; ")}`, details);
  }
  const disruptionResult = disruptionSchema.safeParse(rawDisruption);
  if (!disruptionResult.success) {
    const details = disruptionResult.error.issues.map((issue) => `${issue.path.join(".") || "disruption"}: ${issue.message}`);
    throw new SchedulerError("INVALID_INPUT", `Invalid disruption: ${details.join("; ")}`, details);
  }

  const input = inputResult.data;
  const disruption = disruptionResult.data;
  const changedInput = applyDisruption(input, disruption, oldSchedule);
  const newSchedule = scheduleJobs(changedInput);
  const changes = getScheduleChanges(oldSchedule, newSchedule, describeDisruption(disruption));
  return { disruption, oldSchedule, newSchedule, changes, requiresApproval: true };
}

function applyDisruption(input: SchedulerInput, disruption: ScheduleDisruption, oldSchedule: ScheduleResult): SchedulerInput {
  if (disruption.type === "TASK_LATE") {
    const task = input.tasks.find((entry) => entry.id === disruption.taskId);
    const scheduledTask = oldSchedule.schedule.find((entry) => entry.taskId === disruption.taskId);
    if (!task || !scheduledTask) throw new SchedulerError("INVALID_INPUT", `Cannot mark unscheduled task ${disruption.taskId} late.`);
    const delayedStart = Date.parse(scheduledTask.startAt) + disruption.delayMinutes * 60_000;
    return {
      ...input,
      tasks: input.tasks.map((entry) => entry.id === disruption.taskId
        ? { ...entry, notBefore: new Date(Math.max(Date.parse(entry.notBefore ?? scheduledTask.startAt), delayedStart)).toISOString() }
        : entry),
    };
  }

  if (disruption.type === "TECHNICIAN_SICK") {
    if (!input.technicians.some((technician) => technician.id === disruption.technicianId)) {
      throw new SchedulerError("INVALID_INPUT", `Unknown technician ${disruption.technicianId}.`);
    }
    return {
      ...input,
      technicians: input.technicians.map((technician) => technician.id === disruption.technicianId ? { ...technician, active: false } : technician),
    };
  }

  if (disruption.type === "PARTS_DELAYED") {
    if (!input.parts.some((part) => part.id === disruption.partId)) throw new SchedulerError("INVALID_INPUT", `Unknown part ${disruption.partId}.`);
    return {
      ...input,
      parts: input.parts.map((part) => part.id === disruption.partId ? { ...part, stockLevel: disruption.stockLevel } : part),
    };
  }

  if (!input.permits.some((permit) => permit.id === disruption.permitId)) throw new SchedulerError("INVALID_INPUT", `Unknown permit ${disruption.permitId}.`);
  return {
    ...input,
    permits: input.permits.map((permit) => permit.id === disruption.permitId
      ? { ...permit, status: "PENDING", approvalAt: disruption.approvalAt }
      : permit),
  };
}

function getScheduleChanges(oldSchedule: ScheduleResult, newSchedule: ScheduleResult, reason: string): ScheduleChange[] {
  const oldById = new Map(oldSchedule.schedule.map((entry) => [entry.taskId, entry]));
  const newById = new Map(newSchedule.schedule.map((entry) => [entry.taskId, entry]));
  const taskIds = new Set([...oldById.keys(), ...newById.keys()]);
  return [...taskIds].flatMap((taskId) => {
    const oldEntry = oldById.get(taskId) ?? null;
    const newEntry = newById.get(taskId) ?? null;
    if (!hasEntryChanged(oldEntry, newEntry)) return [];
    return [{ taskId, old: oldEntry, new: newEntry, reason }];
  });
}

function hasEntryChanged(oldEntry: ScheduleEntry | null, newEntry: ScheduleEntry | null): boolean {
  if (oldEntry === null || newEntry === null) return oldEntry !== newEntry;
  const oldCrew = [...oldEntry.technicianIds].sort().join(",");
  const newCrew = [...newEntry.technicianIds].sort().join(",");
  return oldEntry.startAt !== newEntry.startAt || oldEntry.endAt !== newEntry.endAt || oldCrew !== newCrew;
}

function describeDisruption(disruption: ScheduleDisruption): string {
  switch (disruption.type) {
    case "TASK_LATE": return `Task marked late by ${disruption.delayMinutes} minutes`;
    case "TECHNICIAN_SICK": return "Technician called out sick";
    case "PARTS_DELAYED": return `Part stock changed to ${disruption.stockLevel}`;
    case "PERMIT_DELAYED": return "Permit approval delayed";
  }
}
