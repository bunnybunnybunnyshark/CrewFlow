import { demoJobs, demoTasks, demoTechnicians } from "./demo-schedule";
import type { SchedulerInput } from "./scheduler/types";

const locations: Record<string, { latitude: number; longitude: number }> = {
  "job-hvac": { latitude: 40.7128, longitude: -74.006 },
  "job-panel": { latitude: 40.721, longitude: -74.012 },
  "job-heater": { latitude: 40.704, longitude: -73.997 },
};
const demoWeek = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];

export const demoSchedulerInput: SchedulerInput = {
  scheduleStart: "2026-12-07T08:00:00-05:00",
  tasks: demoTasks.map((task) => ({
    id: task.id,
    jobId: task.jobId,
    title: task.title,
    durationMinutes: (Date.parse(task.endAt) - Date.parse(task.startAt)) / 60_000,
    location: locations[task.jobId] ?? locations[demoJobs[0]!.id]!,
    notBefore: task.startAt,
  })),
  dependencies: demoTasks.flatMap((task) => task.dependsOn.map((dependsOnTaskId) => ({ taskId: task.id, dependsOnTaskId }))),
  requirements: [
    { taskId: "hvac-inspect", skill: "HVAC", headcount: 1 },
    { taskId: "hvac-stage", skill: "HVAC", headcount: 1 },
    { taskId: "hvac-install", skill: "HVAC", headcount: 2, partId: "part-hvac-unit", quantity: 1 },
    { taskId: "panel-trace", skill: "Electrical", headcount: 1 },
    { taskId: "panel-permit", skill: "Electrical", headcount: 1 },
    { taskId: "panel-upgrade", skill: "Electrical", headcount: 2, partId: "part-panel-breaker", quantity: 1, permitId: "permit-panel" },
    { taskId: "heater-isolate", skill: "Plumbing", headcount: 1 },
    { taskId: "heater-install", skill: "Plumbing", headcount: 1, partId: "part-water-heater", quantity: 1 },
    { taskId: "heater-inspect", skill: "Electrical", headcount: 1 },
  ],
  technicians: demoTechnicians.map((technician) => ({
    id: technician.id,
    name: technician.name,
    skills: technician.id === "tech-avery" ? ["HVAC", "Refrigeration"]
      : technician.id === "tech-jordan" ? ["Electrical", "Controls"]
        : technician.id === "tech-morgan" ? ["Plumbing", "Gas"]
          : ["HVAC", "Electrical"],
    active: true,
    homeBase: locations["job-hvac"]!,
    availability: demoWeek.map((date) => ({ startAt: `${date}T08:00:00-05:00`, endAt: `${date}T18:00:00-05:00` })),
    existingAssignments: [],
  })),
  parts: [
    { id: "part-hvac-unit", stockLevel: 4 },
    { id: "part-panel-breaker", stockLevel: 8 },
    { id: "part-water-heater", stockLevel: 3 },
  ],
  permits: [{ id: "permit-panel", status: "APPROVED", approvalAt: "2026-12-07T11:00:00-05:00" }],
};
