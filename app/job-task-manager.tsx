"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { dateTimeToIso, localDateTime } from "@/lib/calendar";
import { useDemoTasks, updateDemoTasks } from "@/lib/demo-task-store";
import type { DemoTask, DemoTechnician } from "@/lib/demo-schedule";
import { applyTaskChange, orderedJobTasks, taskChangeSchema, type TaskChange } from "@/lib/job-tasks";
import { z } from "zod";

const responseSchema = z.object({ taskId: z.string().uuid().nullable() });
const errorSchema = z.object({ error: z.string() });
type Props = {
  jobId: string;
  initialTasks: DemoTask[];
  technicians: DemoTechnician[];
  liveMode: boolean;
  canDispatch: boolean;
};

export default function JobTaskManager({ jobId, initialTasks, technicians, liveMode, canDispatch }: Props) {
  const router = useRouter();
  const demoTasks = useDemoTasks();
  const [liveTasks, setLiveTasks] = useState(initialTasks);
  const tasks = liveMode ? liveTasks : demoTasks;
  const ordered = orderedJobTasks(tasks, jobId);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState(60);
  const [start, setStart] = useState("");
  const [technicianId, setTechnicianId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function openAdd() {
    const last = ordered.at(-1);
    setTitle("");
    setDuration(60);
    setStart(localDateTime(last?.endAt ?? new Date().toISOString()));
    setTechnicianId("");
    setMessage("");
    setAdding(true);
    setRemoving(null);
  }

  async function commit(change: TaskChange) {
    const parsed = taskChangeSchema.safeParse(change);
    if (!parsed.success) {
      setMessage(parsed.error.issues[0]?.message ?? "Check the task details.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const temporaryId = crypto.randomUUID();
      applyTaskChange(tasks, jobId, parsed.data, temporaryId);
      let newId = temporaryId;
      if (liveMode) {
        const response = await fetch(`/api/jobs/${jobId}/tasks`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data),
        });
        const body: unknown = await response.json();
        if (!response.ok) {
          const error = errorSchema.safeParse(body);
          throw new Error(error.success ? error.data.error : "The task change could not be saved.");
        }
        const result = responseSchema.parse(body);
        if (result.taskId) newId = result.taskId;
        setLiveTasks((current) => applyTaskChange(current, jobId, parsed.data, newId));
        router.refresh();
      } else {
        updateDemoTasks((current) => applyTaskChange(current, jobId, parsed.data, newId));
      }
      setAdding(false);
      setRemoving(null);
      setMessage(parsed.data.type === "add" ? "Task added." : parsed.data.type === "remove" ? "Task removed." : "Task order saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The task change could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  function addTask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const startAt = dateTimeToIso(start);
    if (!startAt) {
      setMessage("Choose a valid start time in Eastern time.");
      return;
    }
    void commit({ type: "add", title, durationMinutes: duration, startAt, technicianId: technicianId || null, afterTaskId: ordered.at(-1)?.id ?? null });
  }

  function move(index: number, offset: number) {
    const ids = ordered.map((task) => task.id);
    const target = index + offset;
    const current = ids[index];
    const other = ids[target];
    if (!current || !other) return;
    ids[index] = other;
    ids[target] = current;
    void commit({ type: "reorder", taskIds: ids });
  }

  const hasStarted = ordered.some((task) => task.status === "Completed" || task.status === "In progress");
  return <section className="mt-8 rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-5">
      <div><h2 className="text-lg font-semibold">Job tasks</h2><p className="mt-1 text-sm text-slate-500">{ordered.length} tasks · Move tasks to change their sequence.</p></div>
      {canDispatch && !adding && <button type="button" onClick={openAdd} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white">+ Add task</button>}
    </div>
    <div className="space-y-4 p-6">
      {message && <p role="status" className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">{message}</p>}
      {adding && <form onSubmit={addTask} className="space-y-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
        <h3 className="font-semibold">Add task</h3>
        <label className="block text-sm font-medium">Task name<input required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-medium">Start (Eastern)<input required type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label>
          <label className="text-sm font-medium">Duration in minutes<input required type="number" min={1} max={1440} value={duration} onChange={(event) => setDuration(Number(event.target.value))} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2" /></label>
          <label className="text-sm font-medium">Technician<select value={technicianId} onChange={(event) => setTechnicianId(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"><option value="">Unassigned</option>{technicians.map((tech) => <option key={tech.id} value={tech.id}>{tech.name}</option>)}</select></label>
        </div>
        {ordered.length > 0 && <p className="text-xs text-slate-500">The new task starts after {ordered.at(-1)?.title}.</p>}
        <div className="flex gap-2"><button disabled={busy} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save task</button><button type="button" onClick={() => { setAdding(false); setMessage(""); }} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">Cancel</button></div>
      </form>}
      {ordered.length === 0 && <p className="text-sm text-slate-500">No tasks yet. Add the first task to start this job.</p>}
      <ol className="space-y-3">
        {ordered.map((task, index) => {
          const locked = task.status === "Completed" || task.status === "In progress";
          const names = task.technicianIds.map((id) => technicians.find((tech) => tech.id === id)?.name ?? id);
          const parents = task.dependsOn.map((id) => tasks.find((entry) => entry.id === id)?.title).filter((name): name is string => !!name);
          return <li key={task.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-blue-50 text-sm font-semibold text-blue-700">{index + 1}</span>
                <div><h3 className="font-semibold">{task.title}</h3><p className="mt-1 text-xs text-slate-500">{formatTaskTime(task.startAt)} · {Math.round((Date.parse(task.endAt) - Date.parse(task.startAt)) / 60_000)} min · {names.join(", ") || "Unassigned"}</p>
                  {parents.length > 0 && <p className="mt-1 text-xs text-slate-500">Starts after {parents.join(", ")}</p>}</div>
              </div>
              {canDispatch && !locked && <div className="flex flex-wrap gap-2">
                {!hasStarted && <><button type="button" disabled={busy || index === 0} onClick={() => move(index, -1)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium disabled:opacity-40">↑ Up</button><button type="button" disabled={busy || index === ordered.length - 1} onClick={() => move(index, 1)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium disabled:opacity-40">↓ Down</button></>}
                <button type="button" disabled={busy} onClick={() => { setRemoving(task.id); setAdding(false); setMessage(""); }} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700">Remove</button>
              </div>}
            </div>
            {removing === task.id && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-rose-50 p-3"><span className="text-sm text-rose-800">Remove this task? Its successors will inherit its predecessors.</span><button type="button" disabled={busy} onClick={() => void commit({ type: "remove", taskId: task.id })} className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white">Confirm remove</button><button type="button" onClick={() => setRemoving(null)} className="px-2 py-1 text-xs">Cancel</button></div>}
          </li>;
        })}
      </ol>
      {canDispatch && ordered.length > 1 && !hasStarted && <p className="text-xs text-slate-500">Moving a task sets the job’s tasks to run in the listed order. Later tasks may move back to avoid overlap.</p>}
      {ordered.length > 0 && <details className="rounded-xl border border-slate-200 p-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-700">Dependency graph</summary>
        <TaskGraph tasks={ordered} />
      </details>}
    </div>
  </section>;
}

function TaskGraph({ tasks }: { tasks: DemoTask[] }) {
  const depths = new Map<string, number>();
  const ids = new Set(tasks.map((task) => task.id));
  for (const task of tasks) {
    const parents = task.dependsOn.filter((id) => ids.has(id));
    depths.set(task.id, parents.length ? Math.max(...parents.map((id) => depths.get(id) ?? 0)) + 1 : 0);
  }
  const count = Math.max(0, ...depths.values()) + 1;
  return <div className="mt-4 overflow-x-auto">
    <div className="grid min-w-max gap-4" style={{ gridTemplateColumns: `repeat(${count}, minmax(160px, 1fr))` }}>
      {Array.from({ length: count }, (_, stage) => <div key={stage} className="space-y-2">
        <p className="text-xs font-semibold text-slate-500">Stage {stage + 1}</p>
        {tasks.filter((task) => depths.get(task.id) === stage).map((task) => <div key={task.id} className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm font-medium text-blue-900">{task.title}</div>)}
      </div>)}
    </div>
  </div>;
}

function formatTaskTime(value: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(value));
}
