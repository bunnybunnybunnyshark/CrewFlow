import { ZodError } from "zod";
import { matchAvailableCrew, hasSufficientSkills } from "./crew";
import { SchedulerError } from "./errors";
import { getCriticalPath, topologicalOrder } from "./graph";
import { travelMinutes } from "./travel";
import { schedulerInputSchema } from "./types";
import type { ScheduleConflict, ScheduleEntry, ScheduleResult, SchedulerInput, SchedulerTask, Technician } from "./types";

type Commitment = { startAt: number; endAt: number; location: SchedulerTask["location"] };
const MINUTE_MS = 60_000;

export function scheduleJobs(rawInput: unknown): ScheduleResult {
  const parsed = schedulerInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const details = formatZodIssues(parsed.error);
    throw new SchedulerError("INVALID_INPUT", `Invalid scheduler input: ${details.join("; ")}`, details);
  }
  const input = parsed.data;
  validateUniqueIds(input);
  validateTimeWindows(input);

  const order = topologicalOrder(input);
  const criticalPath = getCriticalPath(input, order);
  const taskById = new Map(input.tasks.map((task) => [task.id, task]));
  const dependenciesByTask = new Map(input.tasks.map((task) => [task.id, [] as string[]]));
  for (const edge of input.dependencies) dependenciesByTask.get(edge.taskId)?.push(edge.dependsOnTaskId);

  const stock = new Map(input.parts.map((part) => [part.id, part.stockLevel]));
  const permitById = new Map(input.permits.map((permit) => [permit.id, permit]));
  const technicianById = new Map(input.technicians.map((technician) => [technician.id, technician]));
  const commitments = new Map<string, Commitment[]>();
  for (const technician of input.technicians) {
    commitments.set(technician.id, technician.existingAssignments.map((assignment) => ({
      startAt: Date.parse(assignment.startAt),
      endAt: Date.parse(assignment.endAt),
      location: assignment.location,
    })).sort((a, b) => a.startAt - b.startAt));
  }

  const schedule: ScheduleEntry[] = [];
  const conflicts: ScheduleConflict[] = [];
  const endByTask = new Map<string, number>();
  const earliestStarts: Record<string, string | null> = Object.fromEntries(input.tasks.map((task) => [task.id, null]));
  const scheduleStart = Date.parse(input.scheduleStart);

  for (const taskId of order) {
    const task = taskById.get(taskId);
    if (!task) continue;
    const predecessorIds = dependenciesByTask.get(taskId) ?? [];
    const blockedPredecessors = predecessorIds.filter((id) => !endByTask.has(id));
    if (blockedPredecessors.length > 0) {
      conflicts.push({
        taskId,
        type: "DEPENDENCY_BLOCKED",
        message: `Waiting for unscheduled prerequisite task${blockedPredecessors.length === 1 ? "" : "s"}: ${blockedPredecessors.join(", ")}.`,
        relatedTaskIds: blockedPredecessors,
      });
      continue;
    }

    let earliest = Math.max(scheduleStart, task.notBefore ? Date.parse(task.notBefore) : scheduleStart);
    for (const predecessorId of predecessorIds) earliest = Math.max(earliest, endByTask.get(predecessorId) ?? earliest);

    const taskRequirements = input.requirements.filter((requirement) => requirement.taskId === taskId);
    let prerequisiteFailed = false;
    const requiredParts = new Map<string, number>();
    for (const requirement of taskRequirements) {
      if (requirement.partId) {
        const quantity = requirement.quantity ?? 1;
        requiredParts.set(requirement.partId, (requiredParts.get(requirement.partId) ?? 0) + quantity);
      }
      if (!requirement.permitId) continue;
      const permit = permitById.get(requirement.permitId);
      if (!permit || permit.status === "REJECTED") {
        conflicts.push({
          taskId,
          type: "PERMIT_DELAY",
          message: permit ? `Permit ${permit.id} was rejected.` : `Required permit ${requirement.permitId} was not found.`,
          resourceId: requirement.permitId,
        });
        prerequisiteFailed = true;
      } else if (permit.status === "PENDING" && permit.approvalAt === null) {
        conflicts.push({
          taskId,
          type: "PERMIT_DELAY",
          message: `Permit ${permit.id} is pending with no approval date.`,
          resourceId: permit.id,
        });
        prerequisiteFailed = true;
      } else if (permit.approvalAt) {
        const approvalTime = Date.parse(permit.approvalAt);
        earliest = Math.max(earliest, approvalTime);
        if (permit.status === "PENDING" && approvalTime > Date.parse(input.scheduleStart)) {
          conflicts.push({
            taskId,
            type: "PERMIT_DELAY",
            message: `Permit ${permit.id} is pending until ${permit.approvalAt}; the task will start no earlier than approval.`,
            resourceId: permit.id,
          });
        }
      }
    }

    earliestStarts[taskId] = new Date(earliest).toISOString();
    for (const [partId, quantity] of requiredParts) {
      const available = stock.get(partId) ?? 0;
      if (available < quantity) {
        conflicts.push({
          taskId,
          type: "PARTS_SHORTAGE",
          message: `Part ${partId} requires ${quantity} unit${quantity === 1 ? "" : "s"}; ${available} are in stock.`,
          resourceId: partId,
        });
        prerequisiteFailed = true;
      }
    }
    if (prerequisiteFailed) continue;

    if (!hasSufficientSkills(task, input)) {
      conflicts.push({
        taskId,
        type: "SKILL_SHORTAGE",
        message: `No active crew can meet the skill and headcount requirements for “${task.title}”.`,
      });
      continue;
    }

    const placement = findEarliestCrew(task, input, earliest, commitments);
    if (!placement) {
      conflicts.push({
        taskId,
        type: "AVAILABILITY",
        message: `No qualified crew can cover ${task.durationMinutes} minutes of work with the available hours and travel time.`,
      });
      continue;
    }

    const durationMs = task.durationMinutes * MINUTE_MS;
    const endAt = placement.startAt + durationMs;
    const entry: ScheduleEntry = {
      taskId,
      jobId: task.jobId,
      earliestStart: new Date(earliest).toISOString(),
      startAt: new Date(placement.startAt).toISOString(),
      endAt: new Date(endAt).toISOString(),
      technicianIds: placement.technicianIds,
    };
    schedule.push(entry);
    endByTask.set(taskId, endAt);
    for (const technicianId of placement.technicianIds) {
      const technician = technicianById.get(technicianId);
      if (!technician) continue;
      const currentCommitments = commitments.get(technicianId) ?? [];
      currentCommitments.push({ startAt: placement.startAt, endAt, location: task.location });
      currentCommitments.sort((a, b) => a.startAt - b.startAt);
      commitments.set(technicianId, currentCommitments);
    }
    for (const [partId, quantity] of requiredParts) stock.set(partId, (stock.get(partId) ?? 0) - quantity);
  }

  return { schedule, earliestStarts, criticalPath, conflicts };
}

function findEarliestCrew(
  task: SchedulerTask,
  input: SchedulerInput,
  earliest: number,
  commitments: Map<string, Commitment[]>,
): { startAt: number; technicianIds: string[] } | null {
  const candidates = new Set<number>([earliest]);
  for (const technician of input.technicians) {
    if (!technician.active) continue;
    for (const window of technician.availability) {
      const windowStart = Date.parse(window.startAt);
      const afterHomeTravel = windowStart + travelMinutes(technician.homeBase, task.location) * MINUTE_MS;
      if (afterHomeTravel >= earliest) candidates.add(afterHomeTravel);
      else if (windowStart >= earliest) candidates.add(windowStart);
    }
    for (const commitment of commitments.get(technician.id) ?? []) {
      const afterTravel = commitment.endAt + travelMinutes(commitment.location, task.location) * MINUTE_MS;
      if (afterTravel >= earliest) candidates.add(afterTravel);
    }
  }

  const durationMs = task.durationMinutes * MINUTE_MS;
  const orderedCandidates = [...candidates].filter((candidate) => candidate >= earliest).sort((a, b) => a - b);
  for (const startAt of orderedCandidates) {
    const endAt = startAt + durationMs;
    const available = input.technicians.filter((technician) =>
      technician.active
      && isWithinAvailability(technician, startAt, endAt)
      && respectsTravel(technician, task.location, startAt, endAt, commitments),
    );
    const crew = matchAvailableCrew(task, input, available);
    if (crew) return { startAt, technicianIds: crew };
  }
  return null;
}

function isWithinAvailability(technician: Technician, startAt: number, endAt: number): boolean {
  return technician.availability.some((window) => startAt >= Date.parse(window.startAt) && endAt <= Date.parse(window.endAt));
}

function respectsTravel(
  technician: Technician,
  taskLocation: SchedulerTask["location"],
  startAt: number,
  endAt: number,
  commitmentsByTechnician: Map<string, Commitment[]>,
): boolean {
  const technicianCommitments = commitmentsByTechnician.get(technician.id) ?? [];
  let previous: Commitment | undefined;
  for (const commitment of technicianCommitments) {
    if (startAt < commitment.endAt && endAt > commitment.startAt) return false;
    if (commitment.endAt <= startAt) previous = commitment;
    if (endAt <= commitment.startAt) {
      const travel = travelMinutes(taskLocation, commitment.location) * MINUTE_MS;
      if (endAt + travel > commitment.startAt) return false;
    }
  }
  if (previous) {
    return previous.endAt + travelMinutes(previous.location, taskLocation) * MINUTE_MS <= startAt;
  }
  const containingWindow = technician.availability.find((window) => startAt >= Date.parse(window.startAt) && endAt <= Date.parse(window.endAt));
  if (!containingWindow) return false;
  const homeDepartureReady = Date.parse(containingWindow.startAt) + travelMinutes(technician.homeBase, taskLocation) * MINUTE_MS;
  return homeDepartureReady <= startAt;
}

function validateUniqueIds(input: SchedulerInput): void {
  const groups: Array<[string, string[]]> = [
    ["task", input.tasks.map((task) => task.id)],
    ["technician", input.technicians.map((technician) => technician.id)],
    ["part", input.parts.map((part) => part.id)],
    ["permit", input.permits.map((permit) => permit.id)],
  ];
  for (const [label, ids] of groups) {
    if (new Set(ids).size !== ids.length) throw new SchedulerError("INVALID_INPUT", `Duplicate ${label} IDs are not allowed.`);
  }
  const taskIds = new Set(input.tasks.map((task) => task.id));
  for (const requirement of input.requirements) {
    if (!taskIds.has(requirement.taskId)) {
      throw new SchedulerError("INVALID_INPUT", `Requirement references unknown task ${requirement.taskId}.`);
    }
    if (requirement.quantity !== undefined && !requirement.partId) {
      throw new SchedulerError("INVALID_INPUT", `Requirement quantity must refer to a part (task ${requirement.taskId}).`);
    }
  }
}

function validateTimeWindows(input: SchedulerInput): void {
  for (const technician of input.technicians) {
    for (const window of technician.availability) {
      if (Date.parse(window.endAt) <= Date.parse(window.startAt)) {
        throw new SchedulerError("INVALID_INPUT", `Technician ${technician.id} has an availability window with end before start.`);
      }
    }
    for (const assignment of technician.existingAssignments) {
      if (Date.parse(assignment.endAt) <= Date.parse(assignment.startAt)) {
        throw new SchedulerError("INVALID_INPUT", `Technician ${technician.id} has an existing assignment with end before start.`);
      }
    }
  }
}

function formatZodIssues(error: ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`);
}
