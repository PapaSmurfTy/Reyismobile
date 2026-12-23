import { getDatabase } from "@netlify/database";
import { ADDONS, findPackage } from "./catalog.ts";
import type { BookingInput } from "./booking-input.ts";
import { blockedUntil, type Busy, type TimeOff } from "./schedule.ts";

export type Settings = { deposits_on: boolean; deposit_cents: number };

const HOLD_MINUTES = 35;
let database: ReturnType<typeof getDatabase> | undefined;
export const pool = () => (database ??= getDatabase()).pool;
const rows = async <T>(text: string, values: unknown[] = []): Promise<T[]> => (await pool().query(text, values)).rows as T[];

export async function getSettings(): Promise<Settings> {
  return (await rows<Settings>("SELECT deposits_on, deposit_cents FROM settings WHERE id = 1"))[0];
}

export async function saveSettings(s: Settings) {
  await rows("UPDATE settings SET deposits_on = $1, deposit_cents = $2, updated_at = NOW() WHERE id = 1", [s.deposits_on, s.deposit_cents]);
}

/** Frees times held by customers who never finished paying their deposit. */
export async function releaseExpiredHolds() {
  await rows("UPDATE bookings SET status = 'expired' WHERE status = 'pending_payment' AND hold_expires_at < NOW()");
}

export async function getCalendar(fromDay: string): Promise<{ busy: Busy[]; off: TimeOff[] }> {
  const [busy, off] = await Promise.all([
    rows<Busy>(
      `SELECT to_char(starts_at, 'YYYY-MM-DD"T"HH24:MI') AS start, to_char(blocked_until, 'YYYY-MM-DD"T"HH24:MI') AS "end"
       FROM bookings WHERE status IN ('pending_payment', 'new', 'confirmed') AND starts_at >= $1::date`, [fromDay]),
    rows<TimeOff>("SELECT to_char(day, 'YYYY-MM-DD') AS day, slot FROM time_off WHERE day >= $1::date", [fromDay]),
  ]);
  return { busy, off };
}

/** Returns the new booking's id, or null when someone else just took the time. */
export async function insertBooking(b: BookingInput, depositCents: number): Promise<string | null> {
  const pkg = findPackage(b.packageId)!;
  const dollars = ADDONS.filter((a) => b.addonIds.includes(a.id)).reduce((sum, a) => sum + a.price, pkg.price);
  try {
    const [row] = await rows<{ id: string }>(
      `INSERT INTO bookings (status, package_id, addon_ids, price_cents, starts_at, blocked_until, name, phone, address, city, vehicle, notes, deposit_cents, hold_expires_at)
       VALUES ($1, $2, $3, $4, $5::timestamp, $6::timestamp, $7, $8, $9, $10, $11, $12, $13,
               CASE WHEN $1 = 'pending_payment' THEN NOW() + make_interval(mins => ${HOLD_MINUTES}) END)
       RETURNING id`,
      [depositCents > 0 ? "pending_payment" : "new", b.packageId, b.addonIds, dollars * 100, `${b.date}T${b.time}`,
        blockedUntil(b.date, b.time, pkg.minutes), b.name, b.phone, b.address, b.city, b.vehicle, b.notes, depositCents]);
    return row.id;
  } catch (error: any) {
    if (error?.code === "23P01") return null;
    throw error;
  }
}

export const attachCheckout = (id: string, sessionId: string) =>
  rows("UPDATE bookings SET stripe_session_id = $2 WHERE id = $1", [id, sessionId]);

export async function markDepositPaid(id: string, sessionId: string, amount: number) {
  await rows(
    `UPDATE bookings SET status = CASE WHEN status = 'pending_payment' THEN 'new' ELSE status END,
       deposit_paid_at = COALESCE(deposit_paid_at, NOW()), deposit_cents = $3, stripe_session_id = $2 WHERE id = $1`,
    [id, sessionId, amount]);
}

export const releaseHold = (id: string) =>
  rows("UPDATE bookings SET status = 'expired' WHERE id = $1 AND status = 'pending_payment'", [id]);

export const listBookings = () => rows(
  `SELECT id, status, package_id, addon_ids, price_cents, to_char(starts_at, 'YYYY-MM-DD"T"HH24:MI') AS starts_at,
     name, phone, address, city, vehicle, notes, deposit_cents, deposit_paid_at IS NOT NULL AS deposit_paid, in_detailermade
   FROM bookings WHERE status NOT IN ('pending_payment', 'expired') OR deposit_paid_at IS NOT NULL
   ORDER BY bookings.starts_at DESC LIMIT 500`);

/** Returns false when the change would put two jobs on the same time. */
export async function setBookingStatus(id: string, status: string): Promise<boolean> {
  try {
    await rows("UPDATE bookings SET status = $2 WHERE id = $1", [id, status]);
    return true;
  } catch (error: any) {
    if (error?.code === "23P01") return false;
    throw error;
  }
}

export const setInDetailermade = (id: string, added: boolean) =>
  rows("UPDATE bookings SET in_detailermade = $2 WHERE id = $1", [id, added]);

export const listTimeOff = (fromDay: string) =>
  rows("SELECT id, to_char(day, 'YYYY-MM-DD') AS day, slot FROM time_off WHERE day >= $1::date ORDER BY time_off.day, slot", [fromDay]);
export const addTimeOff = (day: string, slot: string | null) =>
  rows("INSERT INTO time_off (day, slot) VALUES ($1::date, $2) ON CONFLICT DO NOTHING", [day, slot]);
export const removeTimeOff = (id: number) => rows("DELETE FROM time_off WHERE id = $1", [id]);

export const listMessages = () =>
  rows("SELECT id, phone, booking_id, body, sent_via, created_at FROM messages ORDER BY created_at DESC LIMIT 1000");
export const logMessage = (phone: string, bookingId: string | null, body: string) =>
  rows("INSERT INTO messages (phone, booking_id, body) VALUES ($1, $2, $3)", [phone, bookingId, body]);
