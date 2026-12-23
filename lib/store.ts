import { getDatabase } from "@netlify/database";
import type { Addon, Banner, Catalog, Package, Sections } from "./catalog.ts";
import type { BookingInput } from "./booking-input.ts";
import type { Busy } from "./schedule.ts";

export type Settings = { deposits_on: boolean; deposit_cents: number; break_minutes: number };
/** What was agreed at booking time. */
export type Quote = { packageName: string; addonNames: string[]; price: number; jobMinutes: number; breakMinutes: number; depositCents: number };
const STAMP = `'YYYY-MM-DD"T"HH24:MI'`;

const HOLD_MINUTES = 35;
let database: ReturnType<typeof getDatabase> | undefined;
export const pool = () => (database ??= getDatabase()).pool;
const rows = async <T>(text: string, values: unknown[] = []): Promise<T[]> => (await pool().query(text, values)).rows as T[];

export async function getSettings(): Promise<Settings> {
  return (await rows<Settings>("SELECT deposits_on, deposit_cents, break_minutes FROM settings WHERE id = 1"))[0];
}

export async function saveSettings(s: Settings) {
  await rows(
    "UPDATE settings SET deposits_on = $1, deposit_cents = $2, break_minutes = $3, updated_at = NOW() WHERE id = 1",
    [s.deposits_on, s.deposit_cents, s.break_minutes]);
}

export async function getBanner(): Promise<Banner> {
  return (await rows<Banner>("SELECT banner_text AS text, to_char(banner_ends, 'YYYY-MM-DD') AS ends FROM settings WHERE id = 1"))[0];
}
export const saveBanner = (b: Banner) => rows("UPDATE settings SET banner_text = $1, banner_ends = $2::date WHERE id = 1", [b.text, b.ends]);

export async function getCatalog(): Promise<Catalog> {
  const [packages, addons, [sections]] = await Promise.all([
    rows<Package>(
      `SELECT id, category, name, price, min_minutes, minutes, best_for, outside, inside, protection, best_seller, promo, sale_price,
         to_char(sale_ends, 'YYYY-MM-DD') AS sale_ends, hidden, time_is_guess FROM packages ORDER BY position, id`),
    rows<Addon>("SELECT id, name, price, price_max, minutes, time_is_guess, hidden FROM addons ORDER BY position, id"),
    rows<Sections>("SELECT show_interior AS interior, show_exterior AS exterior FROM settings WHERE id = 1"),
  ]);
  return { packages, addons, sections };
}

const PACKAGE_COLUMNS = ["category", "name", "price", "min_minutes", "minutes", "best_for", "outside", "inside", "protection", "best_seller", "promo", "sale_price", "sale_ends", "hidden", "time_is_guess"] as const;
const ADDON_COLUMNS = ["name", "price", "price_max", "minutes", "time_is_guess", "hidden"] as const;
type Table = "packages" | "addons";

/** Table and column names come only from the lists above, never from a request. */
async function saveItem(table: Table, columns: readonly string[], id: string | null, item: Record<string, unknown>) {
  const values = columns.map((c) => item[c]);
  const marks = columns.map((_, i) => `$${i + 1}`);
  if (id) await rows(`UPDATE ${table} SET ${columns.map((c, i) => `${c} = ${marks[i]}`).join(", ")} WHERE id = $${columns.length + 1}`, [...values, id]);
  else await rows(`INSERT INTO ${table} (${columns.join(", ")}, position) SELECT ${marks.map((m, i) => `${m}::${COLUMN_TYPES[columns[i]] ?? "text"}`).join(", ")}, COALESCE(MAX(position), 0) + 1 FROM ${table}`, values);
}
const COLUMN_TYPES: Record<string, string> = {
  price: "int", price_max: "int", sale_price: "int", min_minutes: "int", minutes: "int", best_seller: "bool", time_is_guess: "bool", hidden: "bool", sale_ends: "date",
};
export const savePackage = (id: string | null, p: Omit<Package, "id">) => saveItem("packages", PACKAGE_COLUMNS, id, p);
export const saveAddon = (id: string | null, a: Omit<Addon, "id">) => saveItem("addons", ADDON_COLUMNS, id, a);
export const deleteItem = (table: Table, id: string) => rows(`DELETE FROM ${table} WHERE id = $1`, [id]);

/** Swaps an item with its neighbor before (-1) or after (1) it. Packages only trade places inside their own category. */
export async function moveItem(table: Table, id: string, by: 1 | -1) {
  const list = await rows<{ id: string; category: string }>(`SELECT id, ${table === "packages" ? "category" : "'' AS category"} FROM ${table} ORDER BY position, id`);
  const from = list.findIndex((r) => r.id === id);
  if (from < 0) return;
  let to = from + by;
  while (list[to] && list[to].category !== list[from].category) to += by;
  if (!list[to]) return;
  [list[from], list[to]] = [list[to], list[from]];
  await rows(`UPDATE ${table} SET position = array_position($1::text[], id)`, [list.map((r) => r.id)]);
}

export const saveSections = (s: Sections) => rows("UPDATE settings SET show_interior = $1, show_exterior = $2 WHERE id = 1", [s.interior, s.exterior]);

/** Frees times held by customers who never finished paying their deposit. */
export async function releaseExpiredHolds() {
  await rows("UPDATE bookings SET status = 'expired' WHERE status = 'pending_payment' AND hold_expires_at < NOW()");
}

/** Everything that takes up time from the given day on: live jobs with their breaks, and blocked times. */
export const getBusy = (fromDay: string) => rows<Busy>(
  `SELECT to_char(starts_at, ${STAMP}) AS start, to_char(blocked_until, ${STAMP}) AS "end"
     FROM bookings WHERE status IN ('pending_payment', 'new', 'confirmed') AND blocked_until > $1::date
   UNION ALL
   SELECT to_char(starts_at, ${STAMP}), to_char(ends_at, ${STAMP}) FROM time_off WHERE ends_at > $1::date`, [fromDay]);

/** Returns the new booking's id, or null when someone else just took the time. */
export async function insertBooking(b: BookingInput, q: Quote): Promise<string | null> {
  try {
    const [row] = await rows<{ id: string }>(
      `INSERT INTO bookings (status, package_name, addon_names, price_cents, starts_at, job_minutes, break_minutes, name, phone, address, city, vehicle, notes, deposit_cents, hold_expires_at)
       VALUES ($1, $2, $3, $4, $5::timestamp, $6, $7, $8, $9, $10, $11, $12, $13, $14,
               CASE WHEN $1 = 'pending_payment' THEN NOW() + make_interval(mins => ${HOLD_MINUTES}) END)
       RETURNING id`,
      [q.depositCents > 0 ? "pending_payment" : "new", q.packageName, q.addonNames, q.price * 100, `${b.date}T${b.time}`,
        q.jobMinutes, q.breakMinutes, b.name, b.phone, b.address, b.city, b.vehicle, b.notes, q.depositCents]);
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
  `SELECT id, status, package_name, addon_names, price_cents, to_char(starts_at, ${STAMP}) AS starts_at, job_minutes, break_minutes,
     name, phone, address, city, vehicle, notes, deposit_cents, deposit_paid_at IS NOT NULL AS deposit_paid, in_detailermade
   FROM bookings WHERE status NOT IN ('pending_payment', 'expired') OR deposit_paid_at IS NOT NULL
   ORDER BY bookings.starts_at DESC LIMIT 500`);

/** Runs a booking change. Returns false when it would put two jobs on the same time. */
async function changeTime(text: string, values: unknown[]): Promise<boolean> {
  try {
    await rows(text, values);
    return true;
  } catch (error: any) {
    if (error?.code === "23P01") return false;
    throw error;
  }
}
export const setBookingStatus = (id: string, status: string) => changeTime("UPDATE bookings SET status = $2 WHERE id = $1", [id, status]);
export const setBreak = (id: string, minutes: number) => changeTime("UPDATE bookings SET break_minutes = $2 WHERE id = $1", [id, minutes]);

export const setInDetailermade = (id: string, added: boolean) =>
  rows("UPDATE bookings SET in_detailermade = $2 WHERE id = $1", [id, added]);

export const listTimeOff = (fromDay: string) => rows(
  `SELECT id, to_char(starts_at, ${STAMP}) AS starts_at, to_char(ends_at, ${STAMP}) AS ends_at
   FROM time_off WHERE ends_at > $1::date ORDER BY time_off.starts_at`, [fromDay]);
export const addTimeOff = (start: string, end: string) =>
  rows("INSERT INTO time_off (starts_at, ends_at) VALUES ($1::timestamp, $2::timestamp)", [start, end]);
export const removeTimeOff = (id: number) => rows("DELETE FROM time_off WHERE id = $1", [id]);

export const listMessages = () =>
  rows("SELECT id, phone, booking_id, body, sent_via, created_at FROM messages ORDER BY created_at DESC LIMIT 1000");
export const logMessage = (phone: string, bookingId: string | null, body: string) =>
  rows("INSERT INTO messages (phone, booking_id, body) VALUES ($1, $2, $3)", [phone, bookingId, body]);
