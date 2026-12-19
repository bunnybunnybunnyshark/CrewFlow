import { z } from "zod";

const isoDateTime = z.string().datetime({ offset: true });
const completionSchema = z.object({ dueAt: isoDateTime, completedAt: isoDateTime.nullable() }).strict();
const windowSchema = z.object({ startAt: isoDateTime, endAt: isoDateTime }).strict();
const technicianSchema = z.object({ id: z.string().min(1), name: z.string().min(1), availability: z.array(windowSchema) }).strict();
const assignmentSchema = z.object({ technicianId: z.string().min(1), startAt: isoDateTime, endAt: isoDateTime }).strict();
const delaySchema = z.object({
  cause: z.enum(["TASK_LATE", "TECHNICIAN_SICK", "PARTS_DELAYED", "PERMIT_DELAYED"]),
  delayMinutes: z.number().nonnegative(),
}).strict();

export const reportingInputSchema = z.object({
  completedJobs: z.array(completionSchema),
  technicians: z.array(technicianSchema),
  assignments: z.array(assignmentSchema),
  delays: z.array(delaySchema),
}).strict();

export type ReportingInput = z.infer<typeof reportingInputSchema>;
export type DelayCause = z.infer<typeof delaySchema>["cause"];
export type ReportingSummary = {
  onTimeRatePercent: number;
  technicianUtilization: Array<{ technicianId: string; name: string; availableMinutes: number; assignedMinutes: number; utilizationPercent: number }>;
  overallUtilizationPercent: number;
  averageDelayByCause: Array<{ cause: DelayCause; count: number; averageDelayMinutes: number }>;
};

const delayCauses: DelayCause[] = ["TASK_LATE", "TECHNICIAN_SICK", "PARTS_DELAYED", "PERMIT_DELAYED"];

export function buildReportingSummary(rawInput: unknown): ReportingSummary {
  const input = reportingInputSchema.parse(rawInput);
  const completed = input.completedJobs.filter((job) => job.completedAt !== null);
  const onTimeCount = completed.filter((job) => Date.parse(job.completedAt ?? "") <= Date.parse(job.dueAt)).length;
  const technicianUtilization = input.technicians.map((technician) => {
    const availability = mergeIntervals(technician.availability.map((window) => ({ start: Date.parse(window.startAt), end: Date.parse(window.endAt) })));
    const availableMinutes = minutesIn(availability);
    const assignments = input.assignments.filter((assignment) => assignment.technicianId === technician.id);
    const clipped = assignments.flatMap((assignment) => {
      const start = Date.parse(assignment.startAt);
      const end = Date.parse(assignment.endAt);
      return availability.flatMap((window) => {
        const intersection = { start: Math.max(start, window.start), end: Math.min(end, window.end) };
        return intersection.end > intersection.start ? [intersection] : [];
      });
    });
    const assignedMinutes = minutesIn(mergeIntervals(clipped));
    return {
      technicianId: technician.id,
      name: technician.name,
      availableMinutes,
      assignedMinutes,
      utilizationPercent: availableMinutes > 0 ? roundPercent(assignedMinutes / availableMinutes * 100) : 0,
    };
  });
  const availableTotal = technicianUtilization.reduce((sum, technician) => sum + technician.availableMinutes, 0);
  const assignedTotal = technicianUtilization.reduce((sum, technician) => sum + technician.assignedMinutes, 0);
  const averageDelayByCause = delayCauses.map((cause) => {
    const matching = input.delays.filter((delay) => delay.cause === cause);
    const average = matching.length ? matching.reduce((sum, delay) => sum + delay.delayMinutes, 0) / matching.length : 0;
    return { cause, count: matching.length, averageDelayMinutes: Math.round(average) };
  });

  return {
    onTimeRatePercent: completed.length ? roundPercent(onTimeCount / completed.length * 100) : 0,
    technicianUtilization,
    overallUtilizationPercent: availableTotal ? roundPercent(assignedTotal / availableTotal * 100) : 0,
    averageDelayByCause,
  };
}

function mergeIntervals(intervals: Array<{ start: number; end: number }>): Array<{ start: number; end: number }> {
  const sorted = intervals.filter((interval) => interval.end > interval.start).sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const interval of sorted) {
    const previous = merged.at(-1);
    if (!previous || interval.start > previous.end) merged.push({ ...interval });
    else previous.end = Math.max(previous.end, interval.end);
  }
  return merged;
}

function minutesIn(intervals: Array<{ start: number; end: number }>): number {
  return Math.round(intervals.reduce((sum, interval) => sum + interval.end - interval.start, 0) / 60_000);
}

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10;
}
