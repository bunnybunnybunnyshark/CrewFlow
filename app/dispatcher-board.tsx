"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { addDays, dateTimeToIso, localDate, localDateTime, mondayOf, weekLabel, workWeek } from "@/lib/calendar";
import type { DemoJob, DemoTask, DemoTechnician } from "@/lib/demo-schedule";
import { rescheduleProposalSchema, type RescheduleProposal } from "@/lib/validation/reschedule";
import { scheduleJobs } from "@/lib/scheduler";
import type { SchedulerInput } from "@/lib/scheduler/types";
import { proposeReplan, disruptionSchema, disruptionTypeSchema } from "@/lib/replanning";
import type { ReplanPreview, ScheduleDisruptionType } from "@/lib/replanning";
import { notificationSendResultSchema, scheduleNotificationBatchSchema } from "@/lib/notifications/contracts";
import { apiErrorSchema, scheduleMutationResponseSchema } from "@/lib/validation/api-response";
import { signOut } from "./actions";
import CalendarDayCell from "./calendar-day-cell";
import { useDemoTasks, updateDemoTasks } from "@/lib/demo-task-store";
import { withDemoTasks } from "@/lib/job-tasks";

type ViewMode = "technicians" | "jobs";
type DispatcherBoardProps = {
  initialJobs: DemoJob[];
  initialTasks: DemoTask[];
  initialTechnicians: DemoTechnician[];
  workspaceName: string;
  profileName: string;
  schedulerInput: SchedulerInput;
  liveMode: boolean;
  canDispatch: boolean;
};

export default function DispatcherBoard({ initialJobs, initialTasks, initialTechnicians, workspaceName, profileName, schedulerInput: baseSchedulerInput, liveMode, canDispatch }: DispatcherBoardProps) {
  const [view, setView] = useState<ViewMode>("technicians");
  const [weekStart, setWeekStart] = useState(() => mondayOf(localDate(new Date(initialTasks[0]?.startAt ?? new Date().toISOString()))));
  const [liveTasks, setLiveTasks] = useState(initialTasks);
  const demoTasks = useDemoTasks();
  const tasks = liveMode ? liveTasks : demoTasks;
  const setTasks = (update: (current: DemoTask[]) => DemoTask[]) => {
    if (liveMode) setLiveTasks(update);
    else updateDemoTasks(update);
  };
  const schedulerInput = useMemo(() => liveMode ? baseSchedulerInput : withDemoTasks(baseSchedulerInput, tasks), [baseSchedulerInput, liveMode, tasks]);
  const [proposal, setProposal] = useState<RescheduleProposal | null>(null);
  const [showReplan, setShowReplan] = useState(false);
  const [auditEvents, setAuditEvents] = useState<Array<{ id: string; taskTitle: string; detail: string; createdAt: string }>>([]);
  const [toast, setToast] = useState("");
  const weekDays = useMemo(() => workWeek(weekStart), [weekStart]);
  const weekTasks = tasks.filter((task) => weekDays.some((day) => day.date === localDate(new Date(task.startAt))));
  const weekJobCount = new Set(weekTasks.map((task) => task.jobId)).size;
  const weekTechnicianCount = new Set(weekTasks.flatMap((task) => task.technicianIds)).size;
  const attentionTask = weekTasks.find((task) => task.status === "Permit hold" || task.status === "Blocked" || task.status === "Late");
  const attentionJob = attentionTask ? initialJobs.find((job) => job.id === attentionTask.jobId) : undefined;
  const utilization = getWeekUtilization(weekTasks, schedulerInput, weekStart);
  const conflictCount = weekTasks.filter((task) => task.status === "Blocked" || task.status === "Permit hold" || task.status === "Late" || getDependencyViolations(tasks, task, task.startAt).length > 0).length;
  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const jobById = useMemo(() => new Map(initialJobs.map((job) => [job.id, job])), [initialJobs]);
  const proposalTask = proposal ? taskById.get(proposal.taskId) : undefined;
  const violations = proposal && proposalTask ? getDependencyViolations(tasks, proposalTask, proposal.startAt) : [];

  function requestReschedule(taskId: string, dayDate: string, targetY: number, cellHeight: number): void {
    if (!canDispatch) {
      setToast("Only owners and dispatchers can change the schedule.");
      return;
    }
    const task = taskById.get(taskId);
    if (!task) return;
    if (task.status === "Completed" || task.status === "In progress") {
      setToast("Completed and in-progress tasks can’t be moved from this board.");
      return;
    }
    const fraction = Math.max(0, Math.min(0.999, targetY / cellHeight));
    const startMinute = Math.round(fraction * 600 / 30) * 30;
    const localHour = String(8 + Math.floor(startMinute / 60)).padStart(2, "0");
    const localMinute = String(startMinute % 60).padStart(2, "0");
    const startAt = dateTimeToIso(`${dayDate}T${localHour}:${localMinute}`);
    const parsed = rescheduleProposalSchema.safeParse({ taskId, startAt });
    if (!parsed.success) {
      setToast("That time could not be scheduled. Choose another time slot.");
      return;
    }
    setProposal(parsed.data);
  }

  function selectTask(task: DemoTask): void {
    if (canDispatch && task.status !== "Completed" && task.status !== "In progress") {
      setProposal({ taskId: task.id, startAt: task.startAt });
    }
  }

  async function saveProposal(): Promise<void> {
    if (!proposal || !proposalTask) return;
    const durationMs = Date.parse(proposalTask.endAt) - Date.parse(proposalTask.startAt);
    const endAt = new Date(Date.parse(proposal.startAt) + durationMs).toISOString();
    if (liveMode) {
      try {
        const response = await fetch("/api/schedule/reschedule", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId: proposal.taskId, startAt: proposal.startAt, technicianIds: proposalTask.technicianIds }) });
        const body: unknown = await response.json();
        if (!response.ok) {
          const error = apiErrorSchema.safeParse(body);
          setToast(error.success ? error.data.error : "Schedule update failed. Reload the page and try again.");
          return;
        }
        const result = scheduleMutationResponseSchema.safeParse(body);
        if (!result.success) {
          setToast("Schedule update response was invalid. Reload the page to confirm the saved schedule.");
          return;
        }
        setTasks((current) => current.map((task) => task.id === proposal.taskId ? { ...task, startAt: proposal.startAt, endAt } : task));
        setWeekStart(mondayOf(localDate(new Date(proposal.startAt))));
        setToast(result.data.notificationError ?? `${proposalTask.title} saved and added to the audit log.`);
        setProposal(null);
        return;
      } catch {
        setToast("Could not reach the scheduling service. Your proposal has not been applied.");
        return;
      }
    }
    setTasks((current) => current.map((task) => task.id === proposal.taskId ? { ...task, startAt: proposal.startAt, endAt } : task));
    setWeekStart(mondayOf(localDate(new Date(proposal.startAt))));
    setToast(`${proposalTask.title} moved to ${formatDateTime(proposal.startAt)}.`);
    setProposal(null);
  }

  async function applyReplan(preview: ReplanPreview): Promise<void> {
    if (liveMode) {
      const changes = preview.changes.map((change) => ({
        taskId: change.taskId,
        oldStartAt: change.old?.startAt ?? null,
        oldEndAt: change.old?.endAt ?? null,
        oldTechnicianIds: change.old?.technicianIds ?? [],
        newStartAt: change.new?.startAt ?? null,
        newEndAt: change.new?.endAt ?? null,
        technicianIds: change.new?.technicianIds ?? [],
        reason: change.reason,
      }));
      try {
        const response = await fetch("/api/replans/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changes }) });
        const body: unknown = await response.json();
        if (!response.ok) {
          const error = apiErrorSchema.safeParse(body);
          setToast(error.success ? error.data.error : "Re-plan approval failed. Reload and review the schedule.");
          return;
        }
        const result = scheduleMutationResponseSchema.safeParse(body);
        if (!result.success) {
          setToast("Approval response was invalid. Reload the page to confirm saved changes.");
          return;
        }
        applyPreviewToBoard(preview);
        const notificationSummary = result.data.notifications
          ? ` ${result.data.notifications.emailsSent} emails and ${result.data.notifications.smsSent} texts sent${result.data.notifications.mock ? " (mocked)" : ""}.`
          : result.data.notificationError ? ` ${result.data.notificationError}` : "";
        setToast(`${result.data.auditRows} changes saved and logged to the audit trail.${notificationSummary}`);
        setShowReplan(false);
      } catch {
        setToast("Could not reach the scheduling service. No re-plan changes were applied.");
      }
      return;
    }

    applyPreviewToBoard(preview);
    setToast(`Approved ${preview.changes.length} schedule change${preview.changes.length === 1 ? "" : "s"}. Demo audit entries were added for review.`);
    const notificationBatch = scheduleNotificationBatchSchema.safeParse({
      updates: preview.changes.map((change) => {
        const task = taskById.get(change.taskId);
        const job = task ? jobById.get(task.jobId) : undefined;
        const recipientIds = new Set([...(change.old?.technicianIds ?? []), ...(change.new?.technicianIds ?? [])]);
        return {
          taskTitle: task?.title ?? change.taskId,
          oldStartAt: change.old?.startAt ?? null,
          newStartAt: change.new?.startAt ?? null,
          technicians: [...recipientIds].map((id) => initialTechnicians.find((technician) => technician.id === id)).filter((technician) => technician !== undefined).map(({ name, email, phone }) => ({ name, ...(email ? { email } : {}), ...(phone ? { phone } : {}) })),
          customer: job ? { name: job.customer, ...(job.email ? { email: job.email } : {}), ...(job.phone ? { phone: job.phone } : {}) } : undefined,
        };
      }),
    });
    if (notificationBatch.success && notificationBatch.data.updates.length > 0) {
      void fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(notificationBatch.data) })
        .then(async (response) => {
          const body: unknown = await response.json();
          const result = notificationSendResultSchema.safeParse(body);
          if (!response.ok || !result.success) {
            setToast("Schedule approved. Mock notification preview could not be completed.");
            return;
          }
          setToast(`Approved ${preview.changes.length} changes. Mocked ${result.data.emailsSent} emails and ${result.data.smsSent} texts.`);
        })
        .catch(() => setToast("Schedule approved. Notification preview could not be reached."));
    }
    setShowReplan(false);
  }

  function applyPreviewToBoard(preview: ReplanPreview): void {
    const nextEntries = new Map(preview.newSchedule.schedule.map((entry) => [entry.taskId, entry]));
    setTasks((current) => current.map((task) => {
      if (task.status === "Completed" || task.status === "In progress") return task;
      const entry = nextEntries.get(task.id);
      if (!entry) return { ...task, status: "Blocked" };
      return { ...task, startAt: entry.startAt, endAt: entry.endAt, technicianIds: entry.technicianIds, status: task.status === "Permit hold" ? "Permit hold" : "Scheduled" };
    }));
    const now = new Date().toISOString();
    const newEvents = preview.changes.map((change, index) => ({
      id: `${now}-${index}-${change.taskId}`,
      taskTitle: taskById.get(change.taskId)?.title ?? change.taskId,
      detail: `${change.old ? formatDateTime(change.old.startAt) : "Unscheduled"} → ${change.new ? formatDateTime(change.new.startAt) : "Blocked"}; crew ${change.new?.technicianIds.map((id) => initialTechnicians.find((technician) => technician.id === id)?.initials ?? id).join(" + ") ?? "unassigned"}`,
      createdAt: now,
    }));
    setAuditEvents((current) => [...newEvents, ...current].slice(0, 6));
  }

  const rows = view === "technicians"
    ? initialTechnicians.map((technician) => ({ id: technician.id, title: technician.name, subtitle: technician.role, color: technician.color, taskIds: tasks.filter((task) => task.technicianIds.includes(technician.id)).map((task) => task.id) }))
    : initialJobs.map((job) => ({ id: job.id, title: job.title, subtitle: job.customer, color: job.color === "blue" ? "#2563eb" : job.color === "violet" ? "#7c3aed" : "#d97706", taskIds: tasks.filter((task) => task.jobId === job.id).map((task) => task.id) }));

  return (
    <main className="min-h-screen bg-[#f5f6f8] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight"><span className="grid size-9 place-items-center rounded-xl bg-blue-700 text-white">C</span><span>CrewFlow</span></Link>
          <div className="flex items-center gap-4"><Link href="/reports" className="text-sm font-medium text-slate-600 hover:text-blue-700">Reports</Link><span className="hidden text-sm text-slate-500 sm:inline">{workspaceName}</span><span title={profileName} className="grid size-9 place-items-center rounded-full bg-slate-100 text-xs font-semibold">{profileName.split(/\s+/).map((part) => part[0] ?? "").join("").slice(0, 2).toUpperCase()}</span>{liveMode && <form action={signOut}><button className="text-sm text-slate-500 hover:text-slate-900">Sign out</button></form>}</div>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div><p className="text-sm font-medium text-blue-700">Dispatcher workspace</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Schedule board</h1><p className="mt-2 text-sm text-slate-500">{weekLabel(weekStart)} <span className="px-1">·</span> {weekJobCount} scheduled jobs <span className="px-1">·</span> {weekTechnicianCount} technicians</p></div>
          <div className="flex flex-wrap items-center gap-3"><button onClick={() => setWeekStart((date) => addDays(date, -7))} aria-label="Previous week" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700">‹ <span className="hidden sm:inline">Previous</span></button><button onClick={() => setWeekStart(mondayOf(localDate(new Date())))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700">This week</button><button onClick={() => setWeekStart((date) => addDays(date, 7))} aria-label="Next week" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700">Next <span className="hidden sm:inline">week</span> ›</button>{canDispatch && schedulerInput.tasks.length > 0 && <button onClick={() => setShowReplan(true)} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800">Review re-plan</button>}</div>
        </div>

        <section className="mt-7 grid gap-3 sm:grid-cols-3">
          <Metric label="Jobs this week" value={String(weekJobCount)} detail={`${weekTasks.filter((task) => task.status === "Late" || task.status === "Blocked" || task.status === "Permit hold").length} tasks need attention`} tone="blue" />
          <Metric label="Crew utilization" value={utilization === null ? "—" : `${utilization}%`} detail={utilization === null ? "No availability recorded" : "Of available hours"} tone="green" />
          <Metric label="Schedule conflicts" value={String(conflictCount)} detail="Tasks needing review" tone="amber" />
        </section>

        <section className="mt-7 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div className="inline-flex rounded-lg bg-slate-100 p-1" aria-label="Schedule grouping">
              <button onClick={() => setView("technicians")} aria-pressed={view === "technicians"} className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === "technicians" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>By technician</button>
              <button onClick={() => setView("jobs")} aria-pressed={view === "jobs"} className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === "jobs" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>By job</button>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-500"><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-blue-600" /> Scheduled</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-amber-500" /> Permit hold</span><span className="hidden text-slate-400 md:inline">Drag a task to propose a new time</span></div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[1040px]">
              <div className="grid grid-cols-[210px_repeat(5,minmax(160px,1fr))] border-b border-slate-200 bg-slate-50/70">
                <div className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-400">{view === "technicians" ? "Technician" : "Job"}</div>
                {weekDays.map((day) => <div key={day.date} className="border-l border-slate-200 px-3 py-3"><p className="text-xs text-slate-500">{day.label}</p><p className="mt-0.5 font-semibold">{day.month} {day.day}</p></div>)}
              </div>
              {rows.map((row) => <div key={row.id} className="grid min-h-[126px] grid-cols-[210px_repeat(5,minmax(160px,1fr))] border-b border-slate-100 last:border-0">
                <div className="flex items-center gap-3 px-5 py-4"><span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} /><div className="min-w-0"><p className="truncate text-sm font-semibold">{row.title}</p><p className="mt-1 truncate text-xs text-slate-500">{row.subtitle}</p></div></div>
                {weekDays.map((day) => <CalendarDayCell key={day.date} rowId={row.id} dayDate={day.date} taskIds={row.taskIds} tasks={tasks} jobs={jobById} canDispatch={canDispatch} onDrop={requestReschedule} onSelect={selectTask} />)}
              </div>)}
            </div>
          </div>
          {weekTasks.length === 0 && <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-500">No tasks are scheduled for this week.</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-500"><span>Calendar times shown in Eastern time</span><span>{liveMode ? "Changes are saved to your workspace" : "Demo changes reset on refresh"}</span></div>
        </section>

        <section className="mt-7 grid gap-6 lg:grid-cols-[1fr_340px]">
          <div><div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">Active jobs</h2></div><div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                {initialJobs.map((job, index) => { const jobTasks = tasks.filter((task) => task.jobId === job.id); return <div key={job.id} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-4 ${index ? "border-t border-slate-100" : ""}`}><div className="flex min-w-0 items-center gap-3"><span className={`size-9 rounded-lg ${job.color === "blue" ? "bg-blue-50" : job.color === "violet" ? "bg-violet-50" : "bg-amber-50"}`} /><div className="min-w-0"><p className="truncate text-sm font-semibold">{job.title}</p><p className="mt-1 truncate text-xs text-slate-500">{job.customer} · {job.address}</p></div></div><div className="flex items-center gap-4"><span className="text-xs text-slate-500">{jobTasks.length} tasks</span><Link href={`/jobs/${job.id}`} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Open job</Link></div></div>; })}
          </div></div>
          <aside className="rounded-xl border border-amber-200 bg-amber-50/70 p-5"><p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Needs attention</p>{attentionTask && attentionJob ? <><h2 className="mt-2 font-semibold text-slate-900">{attentionTask.title}</h2><p className="mt-2 text-sm leading-6 text-slate-600">{attentionJob.title} · {attentionTask.status}</p><Link href={`/jobs/${attentionJob.id}`} className="mt-4 inline-flex text-sm font-semibold text-amber-900">Review dependencies →</Link></> : <p className="mt-2 text-sm text-slate-600">No tasks need attention this week.</p>}</aside>
        </section>
        {auditEvents.length > 0 && <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Recent audit activity</h2><p className="mt-1 text-xs text-slate-500">{liveMode ? "Approved changes are persisted in the organization audit log." : "Demo session preview · changes are not written to the database."}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{auditEvents.length} entries</span></div><ul className="mt-4 divide-y divide-slate-100">{auditEvents.map((entry) => <li key={entry.id} className="flex flex-wrap justify-between gap-2 py-3 text-xs"><span className="font-medium text-slate-800">{entry.taskTitle}</span><span className="text-slate-500">{entry.detail}</span></li>)}</ul></section>}
      </div>

      {toast && <div role="status" className="fixed bottom-5 right-5 z-40 max-w-sm rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg">{toast}<button className="ml-3 text-slate-300" onClick={() => setToast("")}>Dismiss</button></div>}
      {proposal && proposalTask && <RescheduleDialog task={proposalTask} proposedStart={proposal.startAt} jobTitle={jobById.get(proposalTask.jobId)?.title ?? "Job"} violations={violations} onChange={(startAt) => setProposal({ ...proposal, startAt })} onCancel={() => setProposal(null)} onSave={saveProposal} />}
      {showReplan && <ReplanDialog tasks={tasks} technicians={initialTechnicians} schedulerInput={schedulerInput} onCancel={() => setShowReplan(false)} onApprove={applyReplan} />}
    </main>
  );
}

function Metric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone: "blue" | "green" | "amber" }) {
  const tones = { blue: "text-blue-700 bg-blue-50", green: "text-emerald-700 bg-emerald-50", amber: "text-amber-700 bg-amber-50" };
  return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-slate-500">{label}</p><div className="mt-2 flex items-end justify-between gap-2"><p className="text-2xl font-semibold tracking-tight">{value}</p><span className={`rounded-md px-2 py-1 text-xs font-medium ${tones[tone]}`}>{detail}</span></div></div>;
}

function RescheduleDialog({ task, proposedStart, jobTitle, violations, onChange, onCancel, onSave }: {
  task: DemoTask;
  proposedStart: string;
  jobTitle: string;
  violations: string[];
  onChange: (startAt: string) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const [localStart, setLocalStart] = useState(() => localDateTime(proposedStart));
  const validStart = dateTimeToIso(localStart);
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="reschedule-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
      <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Reschedule preview</p><h2 id="reschedule-title" className="mt-1 text-xl font-semibold">Move this task?</h2></div><button aria-label="Close dialog" onClick={onCancel} className="rounded-lg p-1 text-xl text-slate-400 hover:bg-slate-100">×</button></div>
      <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4"><p className="text-sm font-semibold">{task.title}</p><p className="mt-1 text-xs text-slate-500">{jobTitle}</p><div className="mt-3 grid grid-cols-2 gap-3 text-xs"><div><p className="text-slate-400">Current start</p><p className="mt-1 font-medium text-slate-700">{formatDateTime(task.startAt)}</p></div><div><p className="text-slate-400">Proposed start</p><p className="mt-1 font-semibold text-blue-700">{formatDateTime(proposedStart)}</p></div></div></div>
      <label className="mt-4 block text-sm font-medium text-slate-700">New start (Eastern time)<input type="datetime-local" value={localStart} onChange={(event) => { const value = event.currentTarget.value; setLocalStart(value); const iso = dateTimeToIso(value); if (iso) onChange(iso); }} className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label>
      <div className={`mt-4 rounded-xl border p-4 ${violations.length ? "border-rose-200 bg-rose-50" : "border-emerald-200 bg-emerald-50"}`}><p className={`text-sm font-semibold ${violations.length ? "text-rose-800" : "text-emerald-800"}`}>{violations.length ? "Dependency violations detected" : "No dependency violations"}</p>{violations.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-rose-800">{violations.map((violation) => <li key={violation}>{violation}</li>)}</ul> : <p className="mt-1 text-xs text-emerald-800">Predecessors will still finish before this task, and its successors remain downstream.</p>}</div>
      <div className="mt-6 flex justify-end gap-2"><button onClick={onCancel} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button><button disabled={!validStart || violations.length > 0} onClick={onSave} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300">Save reschedule</button></div>
    </section>
  </div>;
}

function ReplanDialog({ tasks, technicians, schedulerInput, onCancel, onApprove }: {
  tasks: DemoTask[];
  technicians: DemoTechnician[];
  schedulerInput: SchedulerInput;
  onCancel: () => void;
  onApprove: (preview: ReplanPreview) => void;
}) {
  const [scenarioType, setScenarioType] = useState<ScheduleDisruptionType>("TASK_LATE");
  const [selectedTaskId, setSelectedTaskId] = useState(() => tasks.find((task) => schedulerInput.tasks.some((scheduledTask) => scheduledTask.id === task.id))?.id ?? "");
  const [delayMinutes, setDelayMinutes] = useState(90);
  const [technicianId, setTechnicianId] = useState(() => technicians[0]?.id ?? "");
  const [partId, setPartId] = useState(() => schedulerInput.parts[0]?.id ?? "");
  const [permitId, setPermitId] = useState(() => schedulerInput.permits[0]?.id ?? "");
  const [stockLevel, setStockLevel] = useState(0);
  const [approvalLocal, setApprovalLocal] = useState(() => localDateTime(new Date(Date.parse(schedulerInput.scheduleStart) + 86_400_000).toISOString()));

  const disruption = useMemo(() => {
    const raw = scenarioType === "TASK_LATE" ? { type: scenarioType, taskId: selectedTaskId, delayMinutes }
      : scenarioType === "TECHNICIAN_SICK" ? { type: scenarioType, technicianId }
        : scenarioType === "PARTS_DELAYED" ? { type: scenarioType, partId, stockLevel }
          : { type: scenarioType, permitId, approvalAt: dateTimeToIso(approvalLocal) };
    return disruptionSchema.safeParse(raw);
  }, [approvalLocal, delayMinutes, partId, permitId, scenarioType, selectedTaskId, stockLevel, technicianId]);

  const currentInput = useMemo(() => ({
    ...schedulerInput,
    tasks: schedulerInput.tasks.map((entry) => {
      const current = tasks.find((task) => task.id === entry.id);
      return current ? { ...entry, notBefore: current.startAt } : entry;
    }),
  }), [schedulerInput, tasks]);
  const oldSchedule = useMemo(() => scheduleJobs(currentInput), [currentInput]);
  const previewState = useMemo(() => {
    if (!disruption.success) return { preview: null, error: disruption.error.issues.map((issue) => issue.message).join(" ") };
    try {
      return { preview: proposeReplan(currentInput, oldSchedule, disruption.data), error: "" };
    } catch (error) {
      return { preview: null, error: error instanceof Error ? error.message : "Unable to calculate the new schedule." };
    }
  }, [currentInput, disruption, oldSchedule]);
  const preview = previewState.preview;

  return <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="replan-title" className="my-4 w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl">
      <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Automatic re-planning</p><h2 id="replan-title" className="mt-1 text-xl font-semibold">Review schedule changes</h2><p className="mt-1 text-sm text-slate-500">Choose what changed. CrewFlow recalculates the downstream plan; nothing applies until you approve it.</p></div><button aria-label="Close dialog" onClick={onCancel} className="rounded-lg p-1 text-xl text-slate-400 hover:bg-slate-100">×</button></div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="text-xs font-medium text-slate-600">Disruption
          <select value={scenarioType} onChange={(event) => { const parsed = disruptionTypeSchema.safeParse(event.currentTarget.value); if (parsed.success) setScenarioType(parsed.data); }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800">
            <option value="TASK_LATE">Task marked late</option><option disabled={technicians.length === 0} value="TECHNICIAN_SICK">Technician calls out</option><option disabled={schedulerInput.parts.length === 0} value="PARTS_DELAYED">Parts delayed</option><option disabled={schedulerInput.permits.length === 0} value="PERMIT_DELAYED">Permit delayed</option>
          </select>
        </label>
        {scenarioType === "TASK_LATE" && <><label className="text-xs font-medium text-slate-600">Late task<select value={selectedTaskId} onChange={(event) => setSelectedTaskId(event.currentTarget.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">{tasks.filter((task) => schedulerInput.tasks.some((scheduledTask) => scheduledTask.id === task.id)).map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select></label><label className="text-xs font-medium text-slate-600">Delay (minutes)<input type="number" min={1} max={1440} value={delayMinutes} onChange={(event) => setDelayMinutes(Number(event.currentTarget.value))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label></>}
        {scenarioType === "TECHNICIAN_SICK" && <label className="text-xs font-medium text-slate-600">Technician<select value={technicianId} onChange={(event) => setTechnicianId(event.currentTarget.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">{technicians.map((technician) => <option key={technician.id} value={technician.id}>{technician.name}</option>)}</select></label>}
        {scenarioType === "PARTS_DELAYED" && <><label className="text-xs font-medium text-slate-600">Part<select value={partId} onChange={(event) => setPartId(event.currentTarget.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">{schedulerInput.parts.map((part) => <option key={part.id} value={part.id}>{part.id}</option>)}</select></label><label className="text-xs font-medium text-slate-600">New stock level<input type="number" min={0} value={stockLevel} onChange={(event) => setStockLevel(Number(event.currentTarget.value))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label></>}
        {scenarioType === "PERMIT_DELAYED" && <><label className="text-xs font-medium text-slate-600">Permit<select value={permitId} onChange={(event) => setPermitId(event.currentTarget.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">{schedulerInput.permits.map((permit) => <option key={permit.id} value={permit.id}>{permit.id}</option>)}</select></label><label className="text-xs font-medium text-slate-600">Projected approval<input type="datetime-local" value={approvalLocal} onChange={(event) => setApprovalLocal(event.currentTarget.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm" /></label></>}
      </div>

      {previewState.error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{previewState.error}</p>}
      {preview && <>
        <div className="mt-5 flex flex-wrap gap-3 text-xs"><span className="rounded-full bg-blue-50 px-3 py-1.5 font-semibold text-blue-800">{preview.changes.length} schedule changes</span><span className="rounded-full bg-amber-50 px-3 py-1.5 font-semibold text-amber-800">{preview.newSchedule.conflicts.length} conflicts to review</span><span className="rounded-full bg-slate-100 px-3 py-1.5 font-semibold text-slate-600">Approval required</span></div>
        <div className="mt-4 max-h-64 overflow-y-auto rounded-xl border border-slate-200"><div className="grid grid-cols-[1fr_1fr_1fr] gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400"><span>Task</span><span>Current</span><span>Proposed · crew</span></div>{preview.changes.map((change) => { const title = tasks.find((task) => task.id === change.taskId)?.title ?? change.taskId; const newCrew = change.new?.technicianIds.map((id) => technicians.find((tech) => tech.id === id)?.initials ?? id).join(" + "); return <div key={change.taskId} className="grid grid-cols-[1fr_1fr_1fr] gap-2 border-b border-slate-100 px-4 py-3 text-xs last:border-0"><span className="font-semibold text-slate-800">{title}</span><span className="text-slate-500">{change.old ? formatDateTime(change.old.startAt) : "Not scheduled"}<br />{change.old?.technicianIds.map((id) => technicians.find((tech) => tech.id === id)?.initials ?? id).join(" + ")}</span><span className={change.new ? "font-medium text-blue-800" : "font-semibold text-rose-700"}>{change.new ? formatDateTime(change.new.startAt) : "Blocked"}<br />{newCrew ?? "No available crew"}</span></div>; })}{preview.changes.length === 0 && <p className="p-4 text-sm text-slate-500">No times or crews need to change.</p>}</div>
        {preview.newSchedule.conflicts.length > 0 && <div className="mt-3 max-h-24 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-900">New conflicts</p><ul className="mt-1 list-disc pl-4 text-xs leading-5 text-amber-900">{preview.newSchedule.conflicts.slice(0, 5).map((conflict, index) => <li key={`${conflict.taskId}-${index}`}>{conflict.message}</li>)}</ul></div>}
      </>}
      <div className="mt-6 flex justify-end gap-2"><button onClick={onCancel} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button><button disabled={!preview || preview.changes.length === 0} onClick={() => { if (preview) void onApprove(preview); }} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-slate-300">Approve and apply</button></div>
    </section>
  </div>;
}

function getWeekUtilization(tasks: DemoTask[], input: SchedulerInput, weekStart: string): number | null {
  const start = Date.parse(dateTimeToIso(`${weekStart}T00:00`) ?? "");
  const end = Date.parse(dateTimeToIso(`${addDays(weekStart, 5)}T00:00`) ?? "");
  let available = 0;
  let assigned = 0;
  for (const technician of input.technicians.filter((entry) => entry.active)) {
    const windows = technician.availability.map((window) => ({
      start: Math.max(start, Date.parse(window.startAt)),
      end: Math.min(end, Date.parse(window.endAt)),
    })).filter((window) => window.end > window.start);
    available += intervalLength(windows);
    const occupied = tasks.filter((task) => task.technicianIds.includes(technician.id)).flatMap((task) =>
      windows.map((window) => ({ start: Math.max(window.start, Date.parse(task.startAt)), end: Math.min(window.end, Date.parse(task.endAt)) }))
        .filter((window) => window.end > window.start));
    assigned += intervalLength(occupied);
  }
  return available ? Math.round(assigned / available * 100) : null;
}

function intervalLength(intervals: Array<{ start: number; end: number }>): number {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  let total = 0;
  let end = -Infinity;
  for (const interval of sorted) {
    total += Math.max(0, interval.end - Math.max(interval.start, end));
    end = Math.max(end, interval.end);
  }
  return total;
}

function getDependencyViolations(tasks: DemoTask[], movedTask: DemoTask, proposedStart: string): string[] {
  const movedStart = Date.parse(proposedStart);
  const duration = Date.parse(movedTask.endAt) - Date.parse(movedTask.startAt);
  const movedEnd = movedStart + duration;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const issues: string[] = [];
  for (const predecessorId of movedTask.dependsOn) {
    const predecessor = byId.get(predecessorId);
    if (predecessor && movedStart < Date.parse(predecessor.endAt)) issues.push(`“${movedTask.title}” would start before “${predecessor.title}” finishes.`);
  }
  for (const successor of tasks.filter((task) => task.dependsOn.includes(movedTask.id))) {
    if (Date.parse(successor.startAt) < movedEnd) issues.push(`“${successor.title}” would start before “${movedTask.title}” finishes.`);
  }
  return issues;
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(value));
}
