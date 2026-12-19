import Link from "next/link";
import { buildReportingSummary } from "@/lib/reporting";
import { demoReportingInput } from "@/lib/reporting/demo-data";

const summary = buildReportingSummary(demoReportingInput);
const causeLabels: Record<string, string> = {
  TASK_LATE: "Task ran late",
  TECHNICIAN_SICK: "Technician callout",
  PARTS_DELAYED: "Parts delay",
  PERMIT_DELAYED: "Permit delay",
};

export default function ReportsPage() {
  const onTimeCount = demoReportingInput.completedJobs.filter((job) => job.completedAt !== null && Date.parse(job.completedAt) <= Date.parse(job.dueAt)).length;
  const completedCount = demoReportingInput.completedJobs.filter((job) => job.completedAt !== null).length;
  const averageDelay = summary.averageDelayByCause.filter((cause) => cause.count > 0);
  const averageDelayMinutes = averageDelay.length ? Math.round(averageDelay.reduce((sum, cause) => sum + cause.averageDelayMinutes, 0) / averageDelay.length) : 0;
  const maxDelay = Math.max(1, ...summary.averageDelayByCause.map((cause) => cause.averageDelayMinutes));

  return <main className="min-h-screen bg-[#f5f6f8] text-slate-900">
    <header className="border-b border-slate-200 bg-white"><div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4"><Link href="/" className="flex items-center gap-3 font-semibold"><span className="grid size-9 place-items-center rounded-xl bg-blue-700 text-white">C</span>CrewFlow</Link><Link href="/" className="text-sm font-medium text-slate-600 hover:text-blue-700">← Schedule board</Link></div></header>
    <div className="mx-auto max-w-6xl px-6 py-9">
      <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-medium text-blue-700">Dispatcher workspace</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Operations report</h1><p className="mt-2 text-sm text-slate-500">Performance and crew capacity · Nov 10–Dec 11, 2026</p></div><span className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700">Last 30 days</span></div>

      <section className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="On-time completion" value={`${summary.onTimeRatePercent}%`} detail={`${onTimeCount} of ${completedCount} completed jobs`} tone="blue" />
        <Metric label="Technician utilization" value={`${summary.overallUtilizationPercent}%`} detail="Across 4 technicians" tone="green" />
        <Metric label="Average delay" value={`${averageDelayMinutes} min`} detail="Across recorded causes" tone="amber" />
        <Metric label="Jobs completed" value={String(completedCount)} detail="1 currently overdue" tone="violet" />
      </section>

      <section className="mt-7 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">Average delay by cause</h2><p className="mt-1 text-sm text-slate-500">Minutes from the planned task finish</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-500">30 days</span></div><div className="mt-7 space-y-5">{summary.averageDelayByCause.map((cause) => <div key={cause.cause}><div className="mb-2 flex items-center justify-between gap-3 text-sm"><span className="font-medium text-slate-700">{causeLabels[cause.cause]}</span><span className="text-slate-500">{cause.averageDelayMinutes} min <span className="text-xs">({cause.count} events)</span></span></div><div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: `${cause.averageDelayMinutes / maxDelay * 100}%` }} /></div></div>)}</div><p className="mt-6 text-xs leading-5 text-slate-400">Delays are averaged per recorded incident, grouped by the cause dispatcher selected.</p></div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div><h2 className="font-semibold">Crew utilization</h2><p className="mt-1 text-sm text-slate-500">Assigned time ÷ available working hours</p></div><div className="mt-6 space-y-5">{summary.technicianUtilization.map((technician) => <div key={technician.technicianId}><div className="mb-2 flex items-center justify-between gap-2"><div className="flex items-center gap-2.5"><span className="grid size-8 place-items-center rounded-full bg-slate-100 text-[10px] font-semibold">{technician.name.split(" ").map((part) => part[0]).join("")}</span><span className="text-sm font-medium">{technician.name}</span></div><span className="text-sm font-semibold">{technician.utilizationPercent}%</span></div><div className="ml-10 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, technician.utilizationPercent)}%` }} /></div></div>)}</div><div className="mt-6 rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-500">Utilization is calculated from the demo assignment and availability records.</div></div>
      </section>

      <section className="mt-6 grid gap-5 lg:grid-cols-2"><div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><h2 className="font-semibold">On-time trend</h2><p className="mt-1 text-sm text-slate-500">Weekly completed jobs delivered by their due date</p><div className="mt-6 flex h-36 items-end gap-4 border-b border-slate-200 px-2">{[74, 82, 79, 88, 83].map((value, index) => <div key={index} className="flex flex-1 flex-col items-center gap-2"><span className="text-[10px] text-slate-500">{value}%</span><div className="w-full max-w-12 rounded-t-md bg-blue-500" style={{ height: `${value}%` }} /><span className="pb-2 text-[10px] text-slate-400">{["Nov 9", "Nov 16", "Nov 23", "Nov 30", "Dec 7"][index]}</span></div>)}</div></div><div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><h2 className="font-semibold">Crew capacity</h2><p className="mt-1 text-sm text-slate-500">Available hours compared with scheduled work</p><div className="mt-5 grid grid-cols-5 gap-3 text-center text-xs"><span className="rounded-lg bg-slate-50 p-3 text-slate-500">Available<strong className="mt-1 block text-lg text-slate-800">160h</strong></span><span className="rounded-lg bg-blue-50 p-3 text-blue-700">Assigned<strong className="mt-1 block text-lg">{Math.round(summary.technicianUtilization.reduce((total, tech) => total + tech.assignedMinutes, 0) / 60)}h</strong></span><span className="rounded-lg bg-emerald-50 p-3 text-emerald-700">Open<strong className="mt-1 block text-lg">{Math.max(0, 160 - Math.round(summary.technicianUtilization.reduce((total, tech) => total + tech.assignedMinutes, 0) / 60))}h</strong></span></div><div className="mt-5 rounded-lg border border-blue-100 bg-blue-50/60 p-3 text-xs leading-5 text-blue-900">Teams with room in their schedule can take on urgent follow-up work.</div></div></section>
      <p className="mt-6 text-xs text-slate-400">Demo report · connect organization-scoped job and assignment records for live metrics.</p>
    </div>
  </main>;
}

function Metric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone: "blue" | "green" | "amber" | "violet" }) {
  const tones = { blue: "text-blue-700 bg-blue-50", green: "text-emerald-700 bg-emerald-50", amber: "text-amber-700 bg-amber-50", violet: "text-violet-700 bg-violet-50" };
  return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-slate-500">{label}</p><div className="mt-2 flex items-end justify-between gap-2"><p className="text-2xl font-semibold tracking-tight">{value}</p><span className={`rounded-md px-2 py-1 text-xs font-medium ${tones[tone]}`}>{detail}</span></div></div>;
}
