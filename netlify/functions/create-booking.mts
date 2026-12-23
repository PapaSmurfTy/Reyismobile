import type { Config } from "@netlify/functions";
import Stripe from "stripe";
import { parseBooking } from "../../lib/booking-input.ts";
import { priceNow, totalMinutes, visible } from "../../lib/catalog.ts";
import { json, problem, readJson } from "../../lib/http.ts";
import { addDays, DAYS_AHEAD, openTimes, riversideNow } from "../../lib/schedule.ts";
import { attachCheckout, getBusy, getCatalog, getSettings, insertBooking, releaseExpiredHolds, releaseHold } from "../../lib/store.ts";

const TAKEN = "That time was just taken. Pick another one.";

export default async (req: Request) => {
  const body = await readJson(req);
  // Real customers never see or fill this field.
  if (body?.website) return json({ id: null });
  const parsed = parseBooking(body);
  if (!parsed.ok) return problem(parsed.error, 400);
  const booking = parsed.value;
  const catalog = await getCatalog();
  const pkg = visible(catalog.packages).find((p) => p.id === booking.packageId);
  if (!pkg) return problem("That package isn't offered anymore. Refresh the page to see the current ones.", 409);
  const addons = visible(catalog.addons).filter((a) => booking.addonIds.includes(a.id));

  await releaseExpiredHolds();
  const now = riversideNow();
  const [settings, busy] = await Promise.all([getSettings(), getBusy(now.slice(0, 10))]);
  const jobMinutes = totalMinutes(pkg, addons);
  const packagePrice = priceNow(pkg, now.slice(0, 10));
  const tooFar = booking.date > addDays(now.slice(0, 10), DAYS_AHEAD);
  if (tooFar || !openTimes(booking.date, jobMinutes, settings.break_minutes, now, busy).includes(booking.time)) return problem(TAKEN, 409);

  const stripeKey = Netlify.env.get("STRIPE_SECRET_KEY");
  const deposit = settings.deposits_on && stripeKey ? Math.min(settings.deposit_cents, packagePrice * 100) : 0;
  const id = await insertBooking(booking, {
    packageName: pkg.name, addonNames: addons.map((a) => a.name), price: addons.reduce((sum, a) => sum + a.price, packagePrice),
    jobMinutes, breakMinutes: settings.break_minutes, depositCents: deposit,
  });
  if (!id) return problem(TAKEN, 409);
  if (!deposit) return json({ id });

  const origin = new URL(req.url).origin;
  try {
    const session = await new Stripe(stripeKey!).checkout.sessions.create({
      mode: "payment",
      line_items: [{
        quantity: 1,
        price_data: { currency: "usd", unit_amount: deposit, product_data: { name: `Deposit for ${pkg.name}` } },
      }],
      metadata: { booking_id: id },
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${origin}/book/?paid=1`,
      cancel_url: `${origin}/book/?package=${encodeURIComponent(pkg.id)}&canceled=1`,
    });
    await attachCheckout(id, session.id);
    return json({ id, checkoutUrl: session.url });
  } catch (error) {
    console.error("Stripe checkout failed", error);
    await releaseHold(id);
    return problem("The deposit page didn't open. Try again, or text Rey to book.", 502);
  }
};

export const config: Config = {
  path: "/api/bookings",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 6 },
};
