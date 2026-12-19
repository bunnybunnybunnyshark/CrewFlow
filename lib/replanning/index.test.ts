import { describe, expect, it } from "vitest";
import { proposeReplan } from "./index";
import { scheduleJobs } from "../scheduler";
import type { SchedulerInput } from "../scheduler/types";

const monday = "2030-02-04";
const location = { latitude: 40.7128, longitude: -74.006 };
const baseInput = (overrides: Partial<SchedulerInput> = {}): SchedulerInput => ({
  scheduleStart: `${monday}T08:00:00.000Z`,
  tasks: [
    { id: "task-a", jobId: "job-1", title: "First step", durationMinutes: 60, location },
    { id: "task-b", jobId: "job-1", title: "Second step", durationMinutes: 60, location },
  ],
  dependencies: [{ taskId: "task-b", dependsOnTaskId: "task-a" }],
  requirements: [
    { taskId: "task-a", skill: "electrician", headcount: 1 },
    { taskId: "task-b", skill: "electrician", headcount: 1 },
  ],
  technicians: [{
    id: "tech-a", name: "Avery", skills: ["electrician"], active: true, homeBase: location,
    availability: [{ startAt: `${monday}T08:00:00.000Z`, endAt: `${monday}T18:00:00.000Z` }],
    existingAssignments: [],
  }],
  parts: [],
  permits: [],
  ...overrides,
});

describe("proposeReplan", () => {
  it("moves a late task and recomputes its downstream schedule for approval", () => {
    const input = baseInput();
    const oldSchedule = scheduleJobs(input);
    const preview = proposeReplan(input, oldSchedule, { type: "TASK_LATE", taskId: "task-a", delayMinutes: 120 });

    expect(preview.requiresApproval).toBe(true);
    expect(preview.newSchedule.schedule.find((entry) => entry.taskId === "task-a")?.startAt).toBe(`${monday}T10:00:00.000Z`);
    expect(preview.newSchedule.schedule.find((entry) => entry.taskId === "task-b")?.startAt).toBe(`${monday}T11:00:00.000Z`);
    expect(preview.changes.map((change) => change.taskId).sort()).toEqual(["task-a", "task-b"]);
  });

  it("reassigns work when a technician calls out", () => {
    const input = baseInput({ technicians: [
      ...baseInput().technicians,
      { ...baseInput().technicians[0]!, id: "tech-b", name: "Jordan" },
    ] });
    const oldSchedule = scheduleJobs(input);
    const preview = proposeReplan(input, oldSchedule, { type: "TECHNICIAN_SICK", technicianId: "tech-a" });
    expect(preview.newSchedule.schedule.find((entry) => entry.taskId === "task-a")?.technicianIds).toEqual(["tech-b"]);
  });

  it("marks tasks unscheduled when delayed parts are no longer in stock", () => {
    const input = baseInput({
      tasks: [baseInput().tasks[0]!],
      dependencies: [],
      requirements: [{ taskId: "task-a", skill: "electrician", headcount: 1, partId: "panel", quantity: 2 }],
      parts: [{ id: "panel", stockLevel: 2 }],
    });
    const preview = proposeReplan(input, scheduleJobs(input), { type: "PARTS_DELAYED", partId: "panel", stockLevel: 0 });
    expect(preview.newSchedule.schedule).toHaveLength(0);
    expect(preview.newSchedule.conflicts).toContainEqual(expect.objectContaining({ type: "PARTS_SHORTAGE", taskId: "task-a" }));
    expect(preview.changes[0]?.new).toBeNull();
  });

  it("waits for a delayed permit and reports the projected impact", () => {
    const input = baseInput({
      tasks: [baseInput().tasks[0]!],
      dependencies: [],
      requirements: [{ taskId: "task-a", skill: "electrician", headcount: 1, permitId: "permit-a" }],
      permits: [{ id: "permit-a", status: "APPROVED", approvalAt: `${monday}T08:00:00.000Z` }],
    });
    const preview = proposeReplan(input, scheduleJobs(input), {
      type: "PERMIT_DELAYED", permitId: "permit-a", approvalAt: `${monday}T11:00:00.000Z`,
    });
    expect(preview.newSchedule.schedule[0]?.startAt).toBe(`${monday}T11:00:00.000Z`);
    expect(preview.newSchedule.conflicts).toContainEqual(expect.objectContaining({ type: "PERMIT_DELAY", resourceId: "permit-a" }));
  });
});
