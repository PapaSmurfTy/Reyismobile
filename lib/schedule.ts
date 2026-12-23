export const SLOTS = ["08:30", "11:00", "14:00", "17:00"] as const;
export const DAYS_AHEAD = 45;
const CLOSE = 19 * 60;
const TRAVEL_MINUTES = 30;
const NOTICE_MINUTES = 180;

export type Busy = { start: string; end: string };
export type TimeOff = { day: string; slot: string | null };
export type Day = { date: string; slots: { time: string; open: boolean }[] };

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;

/** Riverside wall-clock time as "YYYY-MM-DDTHH:MM". */
export function riversideNow(now = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(now).replace(" ", "T");
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const addMinutes = (stamp: string, amount: number) =>
  new Date(Date.parse(`${stamp}:00Z`) + amount * 60_000).toISOString().slice(0, 16);

export const blockedUntil = (date: string, time: string, jobMinutes: number) =>
  `${date}T${clock(minutes(time) + jobMinutes + TRAVEL_MINUTES)}`;

export function isOpen(date: string, time: string, jobMinutes: number, now: string, busy: Busy[], off: TimeOff[]): boolean {
  if (!SLOTS.includes(time as (typeof SLOTS)[number])) return false;
  if (minutes(time) + jobMinutes > CLOSE) return false;
  const start = `${date}T${time}`;
  if (start < addMinutes(now, NOTICE_MINUTES) || date > addDays(now.slice(0, 10), DAYS_AHEAD)) return false;
  if (off.some((o) => o.day === date && (o.slot === null || o.slot === time))) return false;
  const end = blockedUntil(date, time, jobMinutes);
  return !busy.some((b) => start < b.end && b.start < end);
}

export function openDays(jobMinutes: number, now: string, busy: Busy[], off: TimeOff[]): Day[] {
  const today = now.slice(0, 10);
  return Array.from({ length: DAYS_AHEAD + 1 }, (_, i) => {
    const date = addDays(today, i);
    return { date, slots: SLOTS.map((time) => ({ time, open: isOpen(date, time, jobMinutes, now, busy, off) })) };
  });
}
