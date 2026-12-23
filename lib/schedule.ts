export const OPEN = "08:00";
export const CLOSE = "19:00";
export const DAYS_AHEAD = 45;
const STEP_MINUTES = 30;
const NOTICE_MINUTES = 180;

/** Times are Riverside wall-clock, "YYYY-MM-DDTHH:MM". A job's end includes the break after it. */
export type Busy = { start: string; end: string };
export type Day = { date: string; times: string[] };

export const clock = (t: string) => `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3)} ${Number(t.slice(0, 2)) < 12 ? "AM" : "PM"}`;
export const shortDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export const addMinutes = (stamp: string, amount: number) =>
  new Date(Date.parse(`${stamp}:00Z`) + amount * 60_000).toISOString().slice(0, 16);

export function addDays(date: string, days: number): string {
  return addMinutes(`${date}T00:00`, days * 1440).slice(0, 10);
}

export function riversideNow(now = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(now).replace(" ", "T");
}

/** Every start time where the job ends by closing and the job plus its break misses everything already booked. */
export function openTimes(date: string, jobMinutes: number, breakMinutes: number, now: string, busy: Busy[]): string[] {
  const opens = `${date}T${OPEN}`;
  const closes = `${date}T${CLOSE}`;
  const earliest = addMinutes(now, NOTICE_MINUTES);
  const starts = new Set<string>();
  for (let start = opens; start < closes; start = addMinutes(start, STEP_MINUTES)) starts.add(start);
  // The moment a job and its break end is offered too, even when it falls between half hours.
  for (const b of busy) if (b.end > opens && b.end < closes) starts.add(b.end);

  return [...starts].sort().filter((start) => {
    const end = addMinutes(start, jobMinutes + breakMinutes);
    return start >= earliest && addMinutes(start, jobMinutes) <= closes && !busy.some((b) => start < b.end && b.start < end);
  }).map((start) => start.slice(11));
}

export function openDays(jobMinutes: number, breakMinutes: number, now: string, busy: Busy[]): Day[] {
  return Array.from({ length: DAYS_AHEAD + 1 }, (_, i) => {
    const date = addDays(now.slice(0, 10), i);
    return { date, times: openTimes(date, jobMinutes, breakMinutes, now, busy) };
  });
}

/** The soonest start on the calendar for a job this long, or null when nothing is open. */
export function nextOpening(jobMinutes: number, breakMinutes: number, now: string, busy: Busy[]): string | null {
  const day = openDays(jobMinutes, breakMinutes, now, busy).find((d) => d.times.length);
  return day ? `${day.date}T${day.times[0]}` : null;
}
