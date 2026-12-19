import { SchedulerError } from "./errors";
import type { SchedulerInput } from "./types";

export function topologicalOrder(input: SchedulerInput): string[] {
  const taskIds = input.tasks.map((task) => task.id);
  const taskSet = new Set(taskIds);
  const taskIndex = new Map(taskIds.map((id, index) => [id, index]));
  const inDegree = new Map(taskIds.map((id) => [id, 0]));
  const successors = new Map(taskIds.map((id) => [id, [] as string[]]));
  const seen = new Set<string>();

  for (const dependency of input.dependencies) {
    const { taskId, dependsOnTaskId } = dependency;
    if (!taskSet.has(taskId) || !taskSet.has(dependsOnTaskId)) {
      throw new SchedulerError(
        "INVALID_DEPENDENCY",
        `Dependency references an unknown task (${taskId} depends on ${dependsOnTaskId}).`,
      );
    }
    const edgeKey = `${taskId}\u0000${dependsOnTaskId}`;
    if (seen.has(edgeKey)) {
      throw new SchedulerError("INVALID_DEPENDENCY", `Duplicate dependency: ${taskId} depends on ${dependsOnTaskId}.`);
    }
    seen.add(edgeKey);
    inDegree.set(taskId, (inDegree.get(taskId) ?? 0) + 1);
    successors.get(dependsOnTaskId)?.push(taskId);
  }

  const ready = taskIds.filter((id) => inDegree.get(id) === 0);
  const result: string[] = [];
  while (ready.length > 0) {
    ready.sort((a, b) => (taskIndex.get(a) ?? 0) - (taskIndex.get(b) ?? 0));
    const nextId = ready.shift();
    if (nextId === undefined) break;
    result.push(nextId);
    for (const successor of successors.get(nextId) ?? []) {
      const degree = (inDegree.get(successor) ?? 0) - 1;
      inDegree.set(successor, degree);
      if (degree === 0) ready.push(successor);
    }
  }

  if (result.length !== taskIds.length) {
    const cyclicIds = taskIds.filter((id) => (inDegree.get(id) ?? 0) > 0);
    throw new SchedulerError(
      "CYCLIC_DEPENDENCY",
      `Task dependencies contain a cycle involving: ${cyclicIds.join(", ")}.`,
      cyclicIds,
    );
  }
  return result;
}

export function getCriticalPath(input: SchedulerInput, order: string[]): { taskIds: string[]; durationMinutes: number } {
  const tasks = new Map(input.tasks.map((task) => [task.id, task]));
  const predecessors = new Map(input.tasks.map((task) => [task.id, [] as string[]]));
  for (const edge of input.dependencies) predecessors.get(edge.taskId)?.push(edge.dependsOnTaskId);

  const longestEndAt = new Map<string, number>();
  const previousOnPath = new Map<string, string | undefined>();
  for (const taskId of order) {
    const task = tasks.get(taskId);
    if (!task) continue;
    let bestPredecessor: string | undefined;
    let bestPredecessorEnd = 0;
    for (const predecessorId of predecessors.get(taskId) ?? []) {
      const predecessorEnd = longestEndAt.get(predecessorId) ?? 0;
      if (predecessorEnd > bestPredecessorEnd) {
        bestPredecessorEnd = predecessorEnd;
        bestPredecessor = predecessorId;
      }
    }
    longestEndAt.set(taskId, bestPredecessorEnd + task.durationMinutes);
    previousOnPath.set(taskId, bestPredecessor);
  }

  let endpoint: string | undefined;
  let durationMinutes = 0;
  for (const taskId of order) {
    const taskEnd = longestEndAt.get(taskId) ?? 0;
    if (taskEnd > durationMinutes) {
      durationMinutes = taskEnd;
      endpoint = taskId;
    }
  }
  const taskIds: string[] = [];
  while (endpoint !== undefined) {
    taskIds.push(endpoint);
    endpoint = previousOnPath.get(endpoint);
  }
  taskIds.reverse();
  return { taskIds, durationMinutes };
}
