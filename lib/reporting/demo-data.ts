import type { ReportingInput } from "./index";

const workDays = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
const window = (day: string) => ({ startAt: `${day}T08:00:00-05:00`, endAt: `${day}T16:00:00-05:00` });

export const demoReportingInput: ReportingInput = {
  completedJobs: [
    ...Array.from({ length: 12 }, (_, index) => ({
      dueAt: `2026-11-${String(index + 10).padStart(2, "0")}T17:00:00-05:00`,
      completedAt: `2026-11-${String(index + 10 + (index % 6 === 0 ? 1 : 0)).padStart(2, "0")}T15:00:00-05:00`,
    })),
    { dueAt: "2026-11-25T17:00:00-05:00", completedAt: null },
  ],
  technicians: [
    { id: "tech-avery", name: "Avery Chen", availability: workDays.map(window) },
    { id: "tech-jordan", name: "Jordan Rivera", availability: workDays.map(window) },
    { id: "tech-morgan", name: "Morgan Patel", availability: workDays.map(window) },
    { id: "tech-casey", name: "Casey Brooks", availability: workDays.map(window) },
  ],
  assignments: [
    { technicianId: "tech-avery", startAt: "2026-12-07T08:00:00-05:00", endAt: "2026-12-07T16:00:00-05:00" },
    { technicianId: "tech-avery", startAt: "2026-12-08T08:00:00-05:00", endAt: "2026-12-08T15:00:00-05:00" },
    { technicianId: "tech-avery", startAt: "2026-12-09T08:00:00-05:00", endAt: "2026-12-09T15:00:00-05:00" },
    { technicianId: "tech-jordan", startAt: "2026-12-07T08:00:00-05:00", endAt: "2026-12-07T15:00:00-05:00" },
    { technicianId: "tech-jordan", startAt: "2026-12-08T08:00:00-05:00", endAt: "2026-12-08T15:00:00-05:00" },
    { technicianId: "tech-jordan", startAt: "2026-12-09T08:00:00-05:00", endAt: "2026-12-09T14:00:00-05:00" },
    { technicianId: "tech-morgan", startAt: "2026-12-07T08:00:00-05:00", endAt: "2026-12-07T16:00:00-05:00" },
    { technicianId: "tech-morgan", startAt: "2026-12-08T08:00:00-05:00", endAt: "2026-12-08T16:00:00-05:00" },
    { technicianId: "tech-morgan", startAt: "2026-12-09T08:00:00-05:00", endAt: "2026-12-09T15:00:00-05:00" },
    { technicianId: "tech-casey", startAt: "2026-12-07T08:00:00-05:00", endAt: "2026-12-07T14:00:00-05:00" },
    { technicianId: "tech-casey", startAt: "2026-12-08T08:00:00-05:00", endAt: "2026-12-08T14:00:00-05:00" },
    { technicianId: "tech-casey", startAt: "2026-12-09T08:00:00-05:00", endAt: "2026-12-09T14:00:00-05:00" },
  ],
  delays: [
    { cause: "TASK_LATE", delayMinutes: 90 }, { cause: "TASK_LATE", delayMinutes: 150 },
    { cause: "TECHNICIAN_SICK", delayMinutes: 60 }, { cause: "TECHNICIAN_SICK", delayMinutes: 45 },
    { cause: "PARTS_DELAYED", delayMinutes: 180 }, { cause: "PARTS_DELAYED", delayMinutes: 120 },
    { cause: "PERMIT_DELAYED", delayMinutes: 240 }, { cause: "PERMIT_DELAYED", delayMinutes: 120 },
  ],
};
