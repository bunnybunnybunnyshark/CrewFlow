import { describe, expect, it } from "vitest";
import { scheduleJobs } from "./index";
import { SchedulerError } from "./errors";
import type { SchedulerInput } from "./types";

const day = "2030-01-02";
const location = { latitude: 40.7128, longitude: -74.006 };
const task = (id: string, durationMinutes = 60, taskLocation = location): SchedulerInput["tasks"][number] => ({
  id,
  jobId: "job-1",
  title: id,
  durationMinutes,
  location: taskLocation,
});
const technician = (id: string, skills: string[] = ["electrician"]): SchedulerInput["technicians"][number] => ({
  id,
  name: id,
  skills,
  active: true,
  homeBase: location,
  availability: [{ startAt: `${day}T08:00:00.000Z`, endAt: `${day}T17:00:00.000Z` }],
  existingAssignments: [],
});
const baseInput = (overrides: Partial<SchedulerInput> = {}): SchedulerInput => ({
  scheduleStart: `${day}T08:00:00.000Z`,
  tasks: [task("task-1")],
  dependencies: [],
  requirements: [{ taskId: "task-1", skill: "electrician", headcount: 1 }],
  technicians: [technician("tech-1")],
  parts: [],
  permits: [],
  ...overrides,
});

describe("scheduleJobs", () => {
  it("rejects cyclic dependencies with the tasks involved", () => {
    const input = baseInput({
      tasks: [task("a"), task("b")],
      dependencies: [{ taskId: "a", dependsOnTaskId: "b" }, { taskId: "b", dependsOnTaskId: "a" }],
      requirements: [],
    });
    try {
      scheduleJobs(input);
      throw new Error("Expected a cycle error");
    } catch (error) {
      expect(error).toBeInstanceOf(SchedulerError);
      expect(error).toMatchObject({ code: "CYCLIC_DEPENDENCY" });
      expect((error as SchedulerError).message).toContain("cycle");
    }
  });

  it("reports a skill conflict when no active technician has the required skill", () => {
    const result = scheduleJobs(baseInput({ technicians: [technician("tech-1", ["plumbing"])] }));
    expect(result.schedule).toHaveLength(0);
    expect(result.conflicts).toContainEqual(expect.objectContaining({ taskId: "task-1", type: "SKILL_SHORTAGE" }));
  });

  it("leaves a task unscheduled when required parts are short", () => {
    const result = scheduleJobs(baseInput({
      requirements: [{ taskId: "task-1", skill: "electrician", headcount: 1, partId: "breaker", quantity: 2 }],
      parts: [{ id: "breaker", stockLevel: 1 }],
    }));
    expect(result.schedule).toHaveLength(0);
    expect(result.conflicts).toContainEqual(expect.objectContaining({ taskId: "task-1", type: "PARTS_SHORTAGE", resourceId: "breaker" }));
  });

  it("waits until a pending permit's approval date and reports the delay", () => {
    const result = scheduleJobs(baseInput({
      requirements: [{ taskId: "task-1", skill: "electrician", headcount: 1, permitId: "permit-1" }],
      permits: [{ id: "permit-1", status: "PENDING", approvalAt: `${day}T10:00:00.000Z` }],
    }));
    expect(result.schedule[0]?.startAt).toBe(`${day}T10:00:00.000Z`);
    expect(result.conflicts).toContainEqual(expect.objectContaining({ taskId: "task-1", type: "PERMIT_DELAY", resourceId: "permit-1" }));
  });

  it("assigns enough distinct technicians to a multi-person task", () => {
    const result = scheduleJobs(baseInput({
      requirements: [{ taskId: "task-1", skill: "electrician", headcount: 2 }],
      technicians: [technician("tech-1"), technician("tech-2")],
    }));
    expect(result.schedule[0]?.technicianIds).toHaveLength(2);
    expect(new Set(result.schedule[0]?.technicianIds).size).toBe(2);
  });

  it("schedules downstream work after both dependency completion and inter-job travel", () => {
    const secondLocation = { latitude: 41.0128, longitude: -74.006 };
    const result = scheduleJobs(baseInput({
      tasks: [task("first", 60), task("second", 60, secondLocation)],
      dependencies: [{ taskId: "second", dependsOnTaskId: "first" }],
      requirements: [
        { taskId: "first", skill: "electrician", headcount: 1 },
        { taskId: "second", skill: "electrician", headcount: 1 },
      ],
    }));
    const first = result.schedule.find((entry) => entry.taskId === "first");
    const second = result.schedule.find((entry) => entry.taskId === "second");
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    const gapMinutes = (Date.parse(second?.startAt ?? "") - Date.parse(first?.endAt ?? "")) / 60_000;
    expect(gapMinutes).toBeGreaterThanOrEqual(60);
    expect(result.criticalPath).toEqual({ taskIds: ["first", "second"], durationMinutes: 120 });
    expect(result.earliestStarts.second).toBe(first?.endAt);
  });
});
