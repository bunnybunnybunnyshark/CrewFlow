import { describe, expect, it } from "vitest";
import { buildReportingSummary } from "./index";

describe("buildReportingSummary", () => {
  it("calculates on-time completion, interval-union utilization and delay averages", () => {
    const summary = buildReportingSummary({
      completedJobs: [
        { dueAt: "2030-02-04T17:00:00.000Z", completedAt: "2030-02-04T16:00:00.000Z" },
        { dueAt: "2030-02-04T17:00:00.000Z", completedAt: "2030-02-04T18:00:00.000Z" },
        { dueAt: "2030-02-04T17:00:00.000Z", completedAt: null },
      ],
      technicians: [{ id: "tech-1", name: "Avery", availability: [{ startAt: "2030-02-04T08:00:00.000Z", endAt: "2030-02-04T16:00:00.000Z" }] }],
      assignments: [
        { technicianId: "tech-1", startAt: "2030-02-04T08:00:00.000Z", endAt: "2030-02-04T12:00:00.000Z" },
        { technicianId: "tech-1", startAt: "2030-02-04T10:00:00.000Z", endAt: "2030-02-04T14:00:00.000Z" },
      ],
      delays: [{ cause: "PERMIT_DELAYED", delayMinutes: 120 }, { cause: "PERMIT_DELAYED", delayMinutes: 60 }],
    });
    expect(summary.onTimeRatePercent).toBe(50);
    expect(summary.technicianUtilization[0]?.assignedMinutes).toBe(360);
    expect(summary.technicianUtilization[0]?.utilizationPercent).toBe(75);
    expect(summary.averageDelayByCause.find((item) => item.cause === "PERMIT_DELAYED")).toEqual({ cause: "PERMIT_DELAYED", count: 2, averageDelayMinutes: 90 });
    expect(summary.overallUtilizationPercent).toBe(75);
  });

  it("returns zero rates for empty reporting periods", () => {
    const summary = buildReportingSummary({ completedJobs: [], technicians: [], assignments: [], delays: [] });
    expect(summary.onTimeRatePercent).toBe(0);
    expect(summary.overallUtilizationPercent).toBe(0);
    expect(summary.averageDelayByCause.every((cause) => cause.count === 0 && cause.averageDelayMinutes === 0)).toBe(true);
  });
});
