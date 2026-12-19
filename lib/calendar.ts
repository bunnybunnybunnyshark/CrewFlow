const timeZone = "America/New_York";

function localParts(value: Date): Record<string, string> {
  return Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(value).map((part) => [part.type, part.value]));
}

export function localDate(value: Date): string {
  const parts = localParts(value);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function localDateTime(value: string): string {
  const parts = localParts(new Date(value));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function dateTimeToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const wallTime = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wallTime)) return null;
  let instant = wallTime;
  for (let index = 0; index < 2; index++) {
    const parts = localParts(new Date(instant));
    const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    instant += wallTime - represented;
  }
  const result = new Date(instant).toISOString();
  return localDateTime(result) === value ? result : null;
}

export function addDays(date: string, count: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
}

export function mondayOf(date: string): string {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

export function workWeek(start: string): Array<{ date: string; label: string; day: string; month: string }> {
  return Array.from({ length: 5 }, (_, index) => {
    const date = addDays(start, index);
    const value = new Date(`${date}T12:00:00Z`);
    const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(value);
    return { date, label: format({ weekday: "short" }), day: format({ day: "numeric" }), month: format({ month: "short" }) };
  });
}

export function weekLabel(start: string): string {
  const first = new Date(`${start}T12:00:00Z`);
  const last = new Date(`${addDays(start, 4)}T12:00:00Z`);
  const full = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  if (first.getUTCMonth() !== last.getUTCMonth() || first.getUTCFullYear() !== last.getUTCFullYear()) return `${full.format(first)} – ${full.format(last)}`;
  return `${new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(first)} ${first.getUTCDate()}–${last.getUTCDate()}, ${first.getUTCFullYear()}`;
}
