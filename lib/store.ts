import { getDatabase } from "@netlify/database";
import type { Addon, Banner, Catalog, Package, Sections } from "./catalog.ts";
import type { BookingInput } from "./booking-input.ts";
import { isUuid } from "./http.ts";
import { providers, type Change, type Connection } from "./payments.ts";
import { type Charge, type InviteInput, type Plan, type ProviderName } from "./plans.ts";
import type { BotBooking } from "./bot.ts";
import type { Busy } from "./schedule.ts";
import { lock, unlock } from "./secret-box.ts";

export type Settings = { charge: Charge; payment_provider: ProviderName | null; deposit_cents: number; break_minutes: number };
/** What was agreed at booking time. */
export type Quote = { packageName: string; addonNames: string[]; price: number; jobMinutes: number; breakMinutes: number; dueNowCents: number };
const STAMP = `'YYYY-MM-DD"T"HH24:MI'`;

const HOLD_MINUTES = 35;
let database: ReturnType<typeof getDatabase> | undefined;
export const pool = () => (database ??= getDatabase()).pool;
export const rows = async <T>(text: string, values: unknown[] = []): Promise<T[]> => (await pool().query(text, values)).rows as T[];

export async function getSettings(): Promise<Settings> {
  return (await rows<Settings>("SELECT charge, payment_provider, deposit_cents, break_minutes FROM settings WHERE id = 1"))[0];
}

export async function saveSettings(s: Settings) {
  await rows(
    "UPDATE settings SET charge = $1, payment_provider = $2, deposit_cents = $3, break_minutes = $4, updated_at = NOW() WHERE id = 1",
    [s.charge, s.payment_provider, s.deposit_cents, s.break_minutes]);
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
const PLAN_COLUMNS = ["name", "price", "about", "free_days", "hidden"] as const;
type Table = "packages" | "addons" | "plans";

/** Table and column names come only from the lists above, never from a request. */
async function saveItem(table: Table, columns: readonly string[], id: string | null, item: Record<string, unknown>) {
  const values = columns.map((c) => item[c]);
  const marks = columns.map((_, i) => `$${i + 1}`);
  if (id) await rows(`UPDATE ${table} SET ${columns.map((c, i) => `${c} = ${marks[i]}`).join(", ")} WHERE id = $${columns.length + 1}`, [...values, id]);
  else await rows(`INSERT INTO ${table} (${columns.join(", ")}, position) SELECT ${marks.map((m, i) => `${m}::${COLUMN_TYPES[columns[i]] ?? "text"}`).join(", ")}, COALESCE(MAX(position), 0) + 1 FROM ${table}`, values);
}
const COLUMN_TYPES: Record<string, string> = {
  price: "int", free_days: "int", price_max: "int", sale_price: "int", min_minutes: "int", minutes: "int", best_seller: "bool", time_is_guess: "bool", hidden: "bool", sale_ends: "date",
};
export const savePackage = (id: string | null, p: Omit<Package, "id">) => saveItem("packages", PACKAGE_COLUMNS, id, p);
export const saveAddon = (id: string | null, a: Omit<Addon, "id">) => saveItem("addons", ADDON_COLUMNS, id, a);
export const savePlan = (id: string | null, p: Omit<Plan, "id">) => saveItem("plans", PLAN_COLUMNS, id, p);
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

/** Frees times held by customers who never finished paying. */
export async function releaseExpiredHolds() {
  await rows("UPDATE bookings SET status = 'expired' WHERE status = 'pending_payment' AND hold_expires_at < NOW()");
}

/** Everything that takes up time from the given day on: live jobs with their breaks, and blocked times. */
export const getBusy = (fromDay: string) => rows<Busy>(
  `SELECT to_char(starts_at, ${STAMP}) AS start, to_char(blocked_until, ${STAMP}) AS "end"
     FROM bookings WHERE status IN ('pending_payment', 'confirmed') AND blocked_until > $1::date
   UNION ALL
   SELECT to_char(starts_at, ${STAMP}), to_char(ends_at, ${STAMP}) FROM time_off WHERE ends_at > $1::date`, [fromDay]);

/** Returns the new booking's id, or null when someone else just took the time. */
export async function insertBooking(b: BookingInput, q: Quote): Promise<string | null> {
  try {
    const [row] = await rows<{ id: string }>(
      `INSERT INTO bookings (status, package_name, addon_names, price_cents, starts_at, job_minutes, break_minutes, name, phone, address, city, vehicle, notes, due_now_cents, hold_expires_at)
       VALUES ($1, $2, $3, $4, $5::timestamp, $6, $7, $8, $9, $10, $11, $12, $13, $14,
               CASE WHEN $1 = 'pending_payment' THEN NOW() + make_interval(mins => ${HOLD_MINUTES}) END)
       RETURNING id`,
      [q.dueNowCents > 0 ? "pending_payment" : "confirmed", q.packageName, q.addonNames, q.price * 100, `${b.date}T${b.time}`,
        q.jobMinutes, q.breakMinutes, b.name, b.phone, b.address, b.city, b.vehicle, b.notes, q.dueNowCents]);
    return row.id;
  } catch (error: any) {
    if (error?.code === "23P01") return null;
    throw error;
  }
}

export const releaseHold = (id: string) =>
  rows("UPDATE bookings SET status = 'expired' WHERE id = $1 AND status = 'pending_payment'", [id]);

export const listBookings = () => rows(
  `SELECT id, status, package_name, addon_names, price_cents, to_char(starts_at, ${STAMP}) AS starts_at, job_minutes, break_minutes,
     name, phone, address, city, vehicle, notes, in_detailermade,
     COALESCE((SELECT SUM(cents) FROM payments WHERE booking_id = bookings.id), 0)::int AS paid_cents
   FROM bookings WHERE status NOT IN ('pending_payment', 'expired') OR EXISTS (SELECT 1 FROM payments WHERE booking_id = bookings.id)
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

/** Live bookings only, oldest first. Unpaid holds aren't bookings yet. */
const botBookings = (missing: "bot_told_at" | "bot_sent_at") => rows<BotBooking>(
  `SELECT id, package_name, addon_names, price_cents, to_char(starts_at, ${STAMP}) AS starts_at, job_minutes, name, phone, address, city, vehicle, notes,
     COALESCE((SELECT SUM(cents) FROM payments WHERE booking_id = bookings.id), 0)::int AS paid_cents
   FROM bookings WHERE ${missing} IS NULL AND status = 'confirmed' AND created_at > NOW() - INTERVAL '3 days' ORDER BY created_at LIMIT 20`);
export const bookingsToTell = () => botBookings("bot_told_at");
export const bookingsToSend = () => botBookings("bot_sent_at");
export const markTold = (id: string) => rows("UPDATE bookings SET bot_told_at = NOW() WHERE id = $1", [id]);
export const markSent = async (id: string) =>
  (await rows("UPDATE bookings SET bot_sent_at = COALESCE(bot_sent_at, NOW()) WHERE id = $1 RETURNING id", [id])).length > 0;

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

export type Account = { provider: ProviderName; key_end: string; live: boolean; account_name: string };
/** Safe to send to the admin page. The key itself never leaves the server. */
export const listAccounts = () => rows<Account>("SELECT provider, key_end, live, account_name FROM payment_accounts ORDER BY provider");

export async function getConnection(provider: ProviderName): Promise<Connection | null> {
  const [row] = await rows<{ sealed: string }>("SELECT sealed FROM payment_accounts WHERE provider = $1", [provider]);
  return row ? JSON.parse(unlock(row.sealed)) : null;
}

/** The account that takes payments right now, or null when none is connected. */
export async function activePayments(settings?: Settings) {
  const name = (settings ?? (await getSettings())).payment_provider;
  const connection = name && (await getConnection(name));
  return connection ? { name, connection, provider: providers[name] } : null;
}

export async function saveConnection(provider: ProviderName, c: Connection) {
  await rows(
    `INSERT INTO payment_accounts (provider, sealed, key_end, live, account_name) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (provider) DO UPDATE SET sealed = $2, key_end = $3, live = $4, account_name = $5, connected_at = NOW()`,
    [provider, lock(JSON.stringify(c)), c.key.slice(-4), c.live, c.accountName]);
  await rows("UPDATE settings SET payment_provider = COALESCE(payment_provider, $1) WHERE id = 1", [provider]);
}

/** Forgets the key. If another account is connected, it takes over. If not, customers stop being asked to pay online. */
export async function forgetConnection(provider: ProviderName) {
  await rows("DELETE FROM payment_accounts WHERE provider = $1", [provider]);
  await rows(
    `UPDATE settings SET payment_provider = (SELECT provider FROM payment_accounts LIMIT 1) WHERE id = 1 AND payment_provider = $1`, [provider]);
  await rows("UPDATE settings SET charge = 'nothing' WHERE id = 1 AND payment_provider IS NULL");
}

export const getPlans = () => rows<Plan>("SELECT id, name, price, about, free_days, hidden FROM plans ORDER BY position, id");

export type NewMember = { plan: Plan; name: string; phone: string; address: string; city: string; vehicle: string; consent: string; provider: ProviderName; inviteId: string | null };
export async function startMember(m: NewMember) {
  return (await rows<{ id: string; token: string }>(
    `INSERT INTO members (plan_name, price, name, phone, address, city, vehicle, consent, provider, invite_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, token`,
    [m.plan.name, m.plan.price, m.name, m.phone, m.address, m.city, m.vehicle, m.consent, m.provider, m.inviteId]))[0];
}

export type Member = {
  id: string; token: string; status: "started" | "trialing" | "active" | "past_due" | "canceled"; ending: boolean; plan_name: string; price: number;
  name: string; phone: string; address: string; city: string; vehicle: string; provider: ProviderName; subscription_id: string | null; next_charge_at: string | null;
};
const MEMBER = "SELECT id, token, status, ending, plan_name, price, name, phone, address, city, vehicle, provider, subscription_id, next_charge_at FROM members";
/** Signups that never reached the card step's end are left out. */
export const listMembers = () => rows<Member>(`${MEMBER} WHERE status <> 'started' ORDER BY created_at DESC LIMIT 500`);
export const getMember = async (by: "id" | "token", value: string) => (await rows<Member>(`${MEMBER} WHERE ${by} = $1`, [value]))[0] ?? null;
export const markEnding = (id: string) => rows("UPDATE members SET ending = TRUE WHERE id = $1", [id]);

export type Invite = InviteInput & { id: string; plan_name: string; price: number };
const JOINED = "EXISTS (SELECT 1 FROM members m WHERE m.invite_id = i.id AND m.status <> 'started')";
const INVITE = `SELECT i.id, i.plan_id, i.name, i.phone, i.starts_on::text AS starts_on, p.name AS plan_name, p.price, ${JOINED} AS joined FROM vip_invites i JOIN plans p ON p.id = i.plan_id`;
/** Clients Rey set up who haven't added a card yet. */
export const listInvites = () => rows<Invite>(`${INVITE} WHERE NOT ${JOINED} ORDER BY i.created_at DESC LIMIT 200`);
export const getInvite = async (id: string) => (await rows<Invite & { joined: boolean }>(`${INVITE} WHERE i.id = $1`, [id]))[0] ?? null;
export const removeInvite = (id: string) => rows("DELETE FROM vip_invites WHERE id = $1", [id]);
/** False when the plan was deleted. */
export const addInvite = async (i: InviteInput) => (await rows(
  "INSERT INTO vip_invites (plan_id, name, phone, starts_on) SELECT id, $2, $3, $4 FROM plans WHERE id = $1 RETURNING id", [i.plan_id, i.name, i.phone, i.starts_on])).length === 1;

export const listPayments = () => rows(
  `SELECT p.id, p.provider, p.cents, p.paid_at, COALESCE(b.name, m.name, '') AS name, COALESCE(m.plan_name, b.package_name, '') AS what
   FROM payments p LEFT JOIN bookings b ON b.id = p.booking_id LEFT JOIN members m ON m.id = p.member_id ORDER BY p.paid_at DESC LIMIT 100`);

export const addPaymentRequest = async (bookingId: string, cents: number) =>
  (await rows<{ id: string }>("INSERT INTO payment_requests (booking_id, cents) VALUES ($1, $2) RETURNING id", [bookingId, cents]))[0].id;
export const getPaymentRequest = async (id: string) => (await rows<{ id: string; booking_id: string; cents: number; paid: boolean; package_name: string }>(
  `SELECT r.id, r.booking_id, r.cents, r.paid_at IS NOT NULL AS paid, b.package_name FROM payment_requests r JOIN bookings b ON b.id = r.booking_id WHERE r.id = $1`, [id]))[0] ?? null;

/** Records what Stripe or Whop reported. Safe to run twice, because providers resend. */
export async function applyChange(provider: ProviderName, change: Change) {
  const { tags } = change;
  const booking = isUuid(tags.booking_id) ? tags.booking_id : null;
  if (change.type === "abandoned") {
    if (booking && tags.kind === "booking") await releaseHold(booking);
    return;
  }
  const memberId = isUuid(tags.member_id) ? tags.member_id : null;
  if (change.type === "member") {
    await rows(
      `UPDATE members SET status = $3, ending = $4, next_charge_at = $5::timestamptz, subscription_id = $2
       WHERE provider = $6 AND (subscription_id = $2 OR (id = $1 AND subscription_id IS NULL))`,
      [memberId, change.subscriptionId, change.status, change.ending, change.nextCharge, provider]);
    return;
  }
  // Rey's account can also take payments that have nothing to do with this site. Those are skipped.
  await rows(
    `INSERT INTO payments (id, provider, cents, booking_id, member_id)
     SELECT $1, $2, $3, b.id, m.id FROM (SELECT 1) one LEFT JOIN bookings b ON b.id = $4 LEFT JOIN members m ON m.provider = $2 AND (m.id = $5 OR m.subscription_id = $6)
     WHERE b.id IS NOT NULL OR m.id IS NOT NULL LIMIT 1 ON CONFLICT (id) DO NOTHING`,
    [change.paymentId, provider, change.cents, booking, memberId, change.subscriptionId]);
  // A payment that lands after the hold ran out still gets the time, unless someone else took it. Then it stays expired, and Rey sees it.
  if (booking && tags.kind === "booking") await changeTime("UPDATE bookings SET status = 'confirmed' WHERE id = $1 AND status IN ('pending_payment', 'expired')", [booking]);
  if (isUuid(tags.request_id)) await rows("UPDATE payment_requests SET paid_at = COALESCE(paid_at, NOW()) WHERE id = $1", [tags.request_id]);
}
