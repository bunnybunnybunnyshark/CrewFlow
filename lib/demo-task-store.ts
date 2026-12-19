"use client";

import { useSyncExternalStore } from "react";
import { z } from "zod";
import { demoTasks, type DemoTask } from "./demo-schedule";

const key = "crewflow-demo-tasks-v1";
const taskSchema = z.object({
  id: z.string().min(1), jobId: z.string().min(1), title: z.string().min(1).max(120),
  startAt: z.string().datetime({ offset: true }), endAt: z.string().datetime({ offset: true }),
  technicianIds: z.array(z.string()), dependsOn: z.array(z.string()),
  status: z.enum(["Ready", "Scheduled", "In progress", "Permit hold", "Blocked", "Completed", "Late"]),
}).strict();
const storedTasksSchema = z.array(taskSchema).max(1000);
let snapshot: DemoTask[] | undefined;
const listeners = new Set<() => void>();

function readSnapshot(): DemoTask[] {
  if (snapshot) return snapshot;
  if (typeof window === "undefined") return demoTasks;
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? storedTasksSchema.safeParse(JSON.parse(raw)) : null;
    snapshot = parsed?.success ? parsed.data : demoTasks;
  } catch {
    snapshot = demoTasks;
  }
  return snapshot;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) {
      snapshot = undefined;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function updateDemoTasks(update: (tasks: DemoTask[]) => DemoTask[]): void {
  const next = update(readSnapshot());
  const serialized = JSON.stringify(storedTasksSchema.parse(next));
  try {
    window.localStorage.setItem(key, serialized);
  } catch {
    throw new Error("Browser storage is unavailable. Changes could not be saved.");
  }
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function useDemoTasks(): DemoTask[] {
  return useSyncExternalStore(subscribe, readSnapshot, () => demoTasks);
}
