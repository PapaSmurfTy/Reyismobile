import type { Config, Context } from "@netlify/functions";
import { getUser } from "@netlify/identity";
import { usPhone } from "../../lib/booking-input.ts";
import { json, problem, readJson } from "../../lib/http.ts";
import { riversideNow, SLOTS } from "../../lib/schedule.ts";
import * as store from "../../lib/store.ts";

const UUID = /^[0-9a-f-]{36}$/;
const STATUSES = ["new", "confirmed", "done", "canceled"];
const stripeReady = () => Boolean(Netlify.env.get("STRIPE_SECRET_KEY") && Netlify.env.get("STRIPE_WEBHOOK_SECRET"));

async function overview() {
  await store.releaseExpiredHolds();
  const [settings, bookings, timeOff, messages] = await Promise.all([
    store.getSettings(), store.listBookings(), store.listTimeOff(riversideNow().slice(0, 10)), store.listMessages()]);
  return json({ settings, stripeReady: stripeReady(), bookings, timeOff, messages });
}

async function updateSettings(body: any) {
  const cents = body?.deposit_cents;
  if (!Number.isInteger(cents) || cents < 100 || cents > 50000) return problem("Pick a deposit between $1 and $500.", 400);
  if (typeof body.deposits_on !== "boolean") return problem("Deposits must be on or off.", 400);
  if (body.deposits_on && !stripeReady()) return problem("Connect Stripe before turning deposits on.", 409);
  await store.saveSettings({ deposits_on: body.deposits_on, deposit_cents: cents });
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
  if (route === "PATCH bookings") {
    if (UUID.test(id ?? "") && typeof body?.in_detailermade === "boolean") {
      await store.setInDetailermade(id!, body.in_detailermade);
      return json({ ok: true });
    }
    if (!UUID.test(id ?? "") || !STATUSES.includes(body?.status)) return problem("Unknown booking or status.", 400);
    return (await store.setBookingStatus(id!, body.status)) ? json({ ok: true }) : problem("Another job is already on that time.", 409);
  }
  if (route === "POST time-off") {
    const slot = body?.slot ?? null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body?.day ?? "") || Number.isNaN(Date.parse(body.day)) || (slot !== null && !SLOTS.includes(slot))) {
      return problem("Pick a day.", 400);
    }
    await store.addTimeOff(body.day, slot);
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
