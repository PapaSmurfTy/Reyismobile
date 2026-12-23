import type { Config, Context } from "@netlify/functions";
import { alertSafely } from "../../lib/booking-alerts.ts";
import { parseBooking } from "../../lib/booking-input.ts";
import { offered, priceNow, totalMinutes, visible } from "../../lib/catalog.ts";
import { json, problem, readJson } from "../../lib/http.ts";
import { dueNow } from "../../lib/plans.ts";
import { addDays, DAYS_AHEAD, openTimes, riversideNow } from "../../lib/schedule.ts";
import { activePayments, getBusy, getCatalog, getSettings, insertBooking, releaseExpiredHolds, releaseHold } from "../../lib/store.ts";

const TAKEN = "That time was just taken. Pick another one.";

export default async (req: Request, context: Context) => {
  const body = await readJson(req);
  // Real customers never see or fill this field.
  if (body?.website) return json({ id: null });
  const parsed = parseBooking(body);
  if (!parsed.ok) return problem(parsed.error, 400);
  const booking = parsed.value;
  const catalog = await getCatalog();
  const pkg = offered(catalog).find((p) => p.id === booking.packageId);
  if (!pkg) return problem("That package isn't offered anymore. Refresh the page to see the current ones.", 409);
  const addons = visible(catalog.addons).filter((a) => booking.addonIds.includes(a.id));

  await releaseExpiredHolds();
  const now = riversideNow();
  const [settings, busy] = await Promise.all([getSettings(), getBusy(now.slice(0, 10))]);
  const jobMinutes = totalMinutes(pkg, addons);
  const packagePrice = priceNow(pkg, now.slice(0, 10));
  const tooFar = booking.date > addDays(now.slice(0, 10), DAYS_AHEAD);
  if (tooFar || !openTimes(booking.date, jobMinutes, settings.break_minutes, now, busy).includes(booking.time)) return problem(TAKEN, 409);

  const price = addons.reduce((sum, a) => sum + a.price, packagePrice);
  const active = settings.charge === "nothing" ? null : await activePayments(settings);
  const due = active ? dueNow(settings.charge, settings.deposit_cents, price) : 0;
  const id = await insertBooking(booking, {
    packageName: pkg.name, addonNames: addons.map((a) => a.name), price, jobMinutes, breakMinutes: settings.break_minutes, dueNowCents: due,
  });
  if (!id) return problem(TAKEN, 409);
  if (!active || !due) {
    context.waitUntil(alertSafely());
    return json({ id });
  }

  const origin = new URL(req.url).origin;
  try {
    const checkoutUrl = await active.provider.checkout(active.connection, {
      cents: due, title: settings.charge === "full" ? pkg.name : `Deposit for ${pkg.name}`, tags: { kind: "booking", booking_id: id }, expiresInMinutes: 31,
      successUrl: `${origin}/book/?paid=1`, cancelUrl: `${origin}/book/?package=${encodeURIComponent(pkg.id)}&canceled=1`,
    });
    return json({ id, checkoutUrl });
  } catch (error) {
    console.error("Checkout failed", (error as Error).message);
    await releaseHold(id);
    return problem("The payment page didn’t open. Try again, or text Rey to book.", 502);
  }
};

export const config: Config = {
  path: "/api/bookings",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 6 },
};
