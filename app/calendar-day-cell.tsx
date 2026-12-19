"use client";

import { dateTimeToIso, localDate } from "@/lib/calendar";
import type { DemoJob, DemoTask } from "@/lib/demo-schedule";

type Props = {
  rowId: string;
  dayDate: string;
  taskIds: string[];
  tasks: DemoTask[];
  jobs: Map<string, DemoJob>;
  canDispatch: boolean;
  onDrop: (taskId: string, dayDate: string, y: number, height: number) => void;
  onSelect: (task: DemoTask) => void;
};

export default function CalendarDayCell({ rowId, dayDate, taskIds, tasks, jobs, canDispatch, onDrop, onSelect }: Props) {
  const dayStart = Date.parse(dateTimeToIso(`${dayDate}T08:00`) ?? `${dayDate}T08:00:00Z`);
  const sorted = taskIds.flatMap((id) => {
    const task = tasks.find((entry) => entry.id === id);
    return task && localDate(new Date(task.startAt)) === dayDate ? [task] : [];
  }).sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  const laneEnds: number[] = [];
  const positioned = sorted.map((task) => {
    const start = Date.parse(task.startAt);
    const end = Date.parse(task.endAt);
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = end;
    return { task, lane, start, end };
  });
  const laneCount = Math.max(laneEnds.length, 1);
  return <div data-testid={`calendar-cell-${rowId}-${dayDate}`} className="relative min-h-[516px] border-l border-slate-200 p-2"
    onDragOver={(event) => event.preventDefault()}
    onDrop={(event) => {
      event.preventDefault();
      const bounds = event.currentTarget.getBoundingClientRect();
      onDrop(event.dataTransfer.getData("text/plain"), dayDate, event.clientY - bounds.top, bounds.height);
    }}>
    <div className="relative h-[500px] rounded-md bg-[repeating-linear-gradient(to_bottom,#fff_0px,#fff_48px,#e9edf2_49px,#fff_50px)]">
      {positioned.map(({ task, lane, start, end }) => {
        const job = jobs.get(task.jobId);
        const color = task.status === "Blocked" ? "border-rose-200 bg-rose-50 text-rose-950"
          : job?.color === "blue" ? "border-blue-200 bg-blue-50 text-blue-950"
            : job?.color === "violet" ? "border-violet-200 bg-violet-50 text-violet-950"
              : "border-amber-200 bg-amber-50 text-amber-950";
        const editable = canDispatch && task.status !== "Completed" && task.status !== "In progress";
        const style = {
          top: `${Math.max(0, Math.min(99, (start - dayStart) / 60_000 / 600 * 100))}%`,
          height: `${Math.max(10, (end - start) / 60_000 / 600 * 100)}%`,
          left: `${lane / laneCount * 100}%`,
          width: `${100 / laneCount}%`,
        };
        const content = <>
          <div className="flex items-start justify-between gap-1">
            <span className="line-clamp-2 text-[10px] font-semibold leading-3">{task.title}</span>
            {editable && <span className="shrink-0 text-[9px] opacity-60" aria-hidden="true">⠿</span>}
          </div>
          <span className="mt-1 block text-[9px] opacity-70">{formatTime(task.startAt)}–{formatTime(task.endAt)}</span>
          {(task.status === "Permit hold" || task.status === "Blocked") && <span className="mt-1 inline-flex rounded bg-amber-200/70 px-1.5 py-0.5 text-[9px] font-semibold">{task.status}</span>}
        </>;
        const classes = `absolute z-10 overflow-hidden rounded-lg border px-2 py-1.5 text-left shadow-sm ${color}`;
        return editable
          ? <button key={task.id} type="button" draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", task.id)} onClick={() => onSelect(task)} title="Open reschedule preview or drag to move" style={style} className={`${classes} cursor-grab active:cursor-grabbing`}>{content}</button>
          : <div key={task.id} style={style} className={classes}>{content}</div>;
      })}
    </div>
  </div>;
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(value));
}
