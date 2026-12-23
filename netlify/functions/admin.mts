import type { Config, Context } from "@netlify/functions";
import { getUser } from "@netlify/identity";
import { usPhone } from "../../lib/booking-input.ts";
import { json, problem, readJson } from "../../lib/http.ts";
import { parseAddon, parseBanner, parsePackage, parseSections } from "../../lib/catalog-input.ts";
import { riversideNow } from "../../lib/schedule.ts";
import * as store from "../../lib/store.ts";

const UUID = /^[0-9a-f-]{36}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const isMinutes = (n: unknown, min: number, max: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
const STATUSES = ["new", "confirmed", "done", "canceled"];
const stripeReady = () => Boolean(Netlify.env.get("STRIPE_SECRET_KEY") && Netlify.env.get("STRIPE_WEBHOOK_SECRET"));

async function overview() {
  await store.releaseExpiredHolds();
  const [settings, bookings, timeOff, messages, catalog, banner] = await Promise.all([
    store.getSettings(), store.listBookings(), store.listTimeOff(riversideNow().slice(0, 10)), store.listMessages(), store.getCatalog(), store.getBanner()]);
  return json({ settings, stripeReady: stripeReady(), bookings, timeOff, messages, ...catalog, banner });
}

async function updateSettings(body: any) {
  const cents = body?.deposit_cents;
  if (!Number.isInteger(cents) || cents < 100 || cents > 50000) return problem("Pick a deposit between $1 and $500.", 400);
  if (typeof body.deposits_on !== "boolean") return problem("Deposits must be on or off.", 400);
  if (body.deposits_on && !stripeReady()) return problem("Connect Stripe before turning deposits on.", 409);
  if (!isMinutes(body.break_minutes, 0, 240)) return problem("Pick a break from 0 to 240 minutes.", 400);
  await store.saveSettings({ deposits_on: body.deposits_on, deposit_cents: cents, break_minutes: body.break_minutes });
  return json({ ok: true });
}

async function editCatalog(method: string, table: "packages" | "addons", id: string | undefined, body: any) {
  if (id !== undefined && !/^[a-z0-9-]{1,40}$/.test(id)) return problem("Not found.", 404);
  if (id && method === "DELETE") await store.deleteItem(table, id);
  else if (id && method === "PATCH" && (body?.move === 1 || body?.move === -1)) await store.moveItem(table, id, body.move);
  else if ((id && method === "PUT") || (!id && method === "POST")) {
    if (table === "packages") {
      const parsed = parsePackage(body);
      if (!parsed.ok) return problem(parsed.error, 400);
      await store.savePackage(id ?? null, parsed.value);
    } else {
      const parsed = parseAddon(body);
      if (!parsed.ok) return problem(parsed.error, 400);
      await store.saveAddon(id ?? null, parsed.value);
    }
  } else return problem("Not found.", 404);
  return json({ ok: true });
}

export default async (req: Request, context: Context) => {
  const user = await getUser();
  if (!user) return problem("Log in first.", 401);
  if (!user.roles?.includes("admin")) return problem("This login isn't set up as an admin yet.", 403);

  const { resource, id } = context.params;
  const route = `${req.method} ${resource}`;
  if (route === "GET overview") return overview();

  const body = await readJson(req);
  if (route === "PUT settings") return updateSettings(body);
  if (resource === "packages" || resource === "addons") return editCatalog(req.method, resource, id, body);
  if (route === "PUT sections") {
    const parsed = parseSections(body);
    if (!parsed.ok) return problem(parsed.error, 400);
    await store.saveSections(parsed.value);
    return json({ ok: true });
  }
  if (route === "PUT banner") {
    const parsed = parseBanner(body);
    if (!parsed.ok) return problem(parsed.error, 400);
    await store.saveBanner(parsed.value);
    return json({ ok: true });
  }
  if (route === "PATCH bookings") {
    if (UUID.test(id ?? "") && typeof body?.in_detailermade === "boolean") {
      await store.setInDetailermade(id!, body.in_detailermade);
      return json({ ok: true });
    }
    if (UUID.test(id ?? "") && body?.break_minutes !== undefined) {
      if (!isMinutes(body.break_minutes, 0, 240)) return problem("Pick a break from 0 to 240 minutes.", 400);
      return (await store.setBreak(id!, body.break_minutes)) ? json({ ok: true }) : problem("That break runs into the next job.", 409);
    }
    if (!UUID.test(id ?? "") || !STATUSES.includes(body?.status)) return problem("Unknown booking or status.", 400);
    return (await store.setBookingStatus(id!, body.status)) ? json({ ok: true }) : problem("Another job is already on that time.", 409);
  }
  if (route === "POST time-off") {
    const { starts_at, ends_at } = body ?? {};
    const valid = [starts_at, ends_at].every((t) => STAMP.test(t ?? "") && !Number.isNaN(Date.parse(`${t}:00Z`)));
    if (!valid || ends_at <= starts_at) return problem("The end time has to be after the start time.", 400);
    await store.addTimeOff(starts_at, ends_at);
    return json({ ok: true });
  }
  if (route === "DELETE time-off" && /^\d+$/.test(id ?? "")) {
    await store.removeTimeOff(Number(id));
    return json({ ok: true });
  }
  if (route === "POST messages") {
    const phone = usPhone(body?.phone);
    const text = String(body?.body ?? "").trim().slice(0, 1000);
    if (!phone || !text) return problem("Write a message first.", 400);
    await store.logMessage(phone, UUID.test(body.booking_id ?? "") ? body.booking_id : null, text);
    return json({ ok: true });
  }
  return problem("Not found.", 404);
};

export const config: Config = { path: ["/api/admin/:resource", "/api/admin/:resource/:id"] };
