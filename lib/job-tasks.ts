import { z } from "zod";
import type { DemoTask } from "./demo-schedule";
import type { SchedulerInput } from "./scheduler/types";

const id = z.string().min(1);
const timestamp = z.string().datetime({ offset: true });
export const taskChangeSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add"), title: z.string().trim().min(1).max(120),
    durationMinutes: z.number().int().min(1).max(1440), startAt: timestamp,
    technicianId: id.nullable(), afterTaskId: id.nullable(),
  }).strict(),
  z.object({ type: z.literal("remove"), taskId: id }).strict(),
  z.object({ type: z.literal("reorder"), taskIds: z.array(id).min(1).max(1000) }).strict(),
]);
export type TaskChange = z.infer<typeof taskChangeSchema>;

export function orderedJobTasks(tasks: DemoTask[], jobId: string): DemoTask[] {
  const remaining = tasks.filter((task) => task.jobId === jobId)
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || a.id.localeCompare(b.id));
  const ids = new Set(remaining.map((task) => task.id));
  const ordered: DemoTask[] = [];
  const seen = new Set<string>();
  while (remaining.length) {
    const index = remaining.findIndex((task) => task.dependsOn.every((parent) => !ids.has(parent) || seen.has(parent)));
    if (index < 0) return [...ordered, ...remaining];
    const [task] = remaining.splice(index, 1);
    if (!task) break;
    ordered.push(task);
    seen.add(task.id);
  }
  return ordered;
}

export function applyTaskChange(tasks: DemoTask[], jobId: string, change: TaskChange, newId: string): DemoTask[] {
  const jobTasks = orderedJobTasks(tasks, jobId);
  const byId = new Map(jobTasks.map((task) => [task.id, task]));
  const locked = (task: DemoTask) => task.status === "Completed" || task.status === "In progress";
  if (change.type === "add") {
    const parent = change.afterTaskId ? byId.get(change.afterTaskId) : undefined;
    if (change.afterTaskId && !parent) throw new Error("The preceding task was not found.");
    if (parent && Date.parse(change.startAt) < Date.parse(parent.endAt)) throw new Error("Start the new task after its preceding task finishes.");
    const endAt = new Date(Date.parse(change.startAt) + change.durationMinutes * 60_000).toISOString();
    const task: DemoTask = {
      id: newId, jobId, title: change.title, startAt: change.startAt, endAt,
      technicianIds: change.technicianId ? [change.technicianId] : [],
      dependsOn: parent ? [parent.id] : [], status: change.technicianId ? "Scheduled" : "Ready",
    };
    checkCrewOverlap([...tasks, task], new Set([task.id]));
    return [...tasks, task];
  }
  if (change.type === "remove") {
    const removed = byId.get(change.taskId);
    if (!removed || locked(removed)) throw new Error("Only tasks that have not started can be removed.");
    return tasks.filter((task) => task.id !== removed.id).map((task) => ({
      ...task,
      dependsOn: [...new Set(task.dependsOn.flatMap((parent) => parent === removed.id ? removed.dependsOn : [parent]))],
    }));
  }
  if (change.taskIds.length !== jobTasks.length || new Set(change.taskIds).size !== jobTasks.length ||
    change.taskIds.some((taskId) => !byId.has(taskId))) throw new Error("The task list changed. Refresh and try again.");
  if (jobTasks.some(locked)) throw new Error("Tasks cannot be reordered once work has started.");
  const jobIds = new Set(jobTasks.map((task) => task.id));
  const updates = new Map<string, DemoTask>();
  let previous: DemoTask | undefined;
  for (const taskId of change.taskIds) {
    const task = byId.get(taskId);
    if (!task) throw new Error("Task not found.");
    const external = task.dependsOn.filter((parent) => !jobIds.has(parent));
    const externalEnd = Math.max(0, ...external.map((parent) => Date.parse(tasks.find((entry) => entry.id === parent)?.endAt ?? "")).filter(Number.isFinite));
    const duration = Date.parse(task.endAt) - Date.parse(task.startAt);
    let start = Math.max(Date.parse(task.startAt), previous ? Date.parse(previous.endAt) : 0, externalEnd);
    const otherJobs = tasks.filter((other) => other.jobId !== jobId && other.technicianIds.some((id) => task.technicianIds.includes(id)));
    while (true) {
      const conflicts = otherJobs.filter((other) => start < Date.parse(other.endAt) && Date.parse(other.startAt) < start + duration);
      if (!conflicts.length) break;
      start = Math.max(...conflicts.map((other) => Date.parse(other.endAt)));
    }
    const updated: DemoTask = {
      ...task, startAt: new Date(start).toISOString(), endAt: new Date(start + duration).toISOString(),
      dependsOn: previous ? [...external, previous.id] : external,
    };
    updates.set(task.id, updated);
    previous = updated;
  }
  const next = tasks.map((task) => updates.get(task.id) ?? task);
  const changed = new Set([...updates.values()].filter((task) => Date.parse(task.startAt) !== Date.parse(byId.get(task.id)?.startAt ?? "")).map((task) => task.id));
  for (const task of next) {
    for (const parentId of task.dependsOn) {
      const parent = next.find((entry) => entry.id === parentId);
      if (parent && (changed.has(task.id) || changed.has(parent.id)) && Date.parse(task.startAt) < Date.parse(parent.endAt)) {
        throw new Error("This order would overlap a dependent task. Reschedule that task first.");
      }
    }
  }
  checkCrewOverlap(next, changed);
  return next;
}

function checkCrewOverlap(tasks: DemoTask[], changed: Set<string>): void {
  for (const task of tasks.filter((entry) => changed.has(entry.id))) {
    const overlap = tasks.find((other) => other.id !== task.id &&
      other.technicianIds.some((id) => task.technicianIds.includes(id)) &&
      Date.parse(task.startAt) < Date.parse(other.endAt) && Date.parse(other.startAt) < Date.parse(task.endAt));
    if (overlap) throw new Error(`A technician is already assigned to “${overlap.title}” at that time. Reschedule it first.`);
  }
}

export function withDemoTasks(input: SchedulerInput, tasks: DemoTask[]): SchedulerInput {
  const ids = new Set(tasks.map((task) => task.id));
  const fallback = input.tasks[0]?.location ?? { latitude: 40.7128, longitude: -74.006 };
  return {
    ...input,
    tasks: tasks.map((task) => {
      const original = input.tasks.find((entry) => entry.id === task.id);
      const location = original?.location ?? input.tasks.find((entry) => entry.jobId === task.jobId)?.location ?? fallback;
      return { id: task.id, jobId: task.jobId, title: task.title, location, durationMinutes: Math.round((Date.parse(task.endAt) - Date.parse(task.startAt)) / 60_000), notBefore: task.startAt };
    }),
    dependencies: tasks.flatMap((task) => task.dependsOn.filter((parent) => ids.has(parent)).map((dependsOnTaskId) => ({ taskId: task.id, dependsOnTaskId }))),
    requirements: input.requirements.filter((requirement) => ids.has(requirement.taskId)),
  };
}
