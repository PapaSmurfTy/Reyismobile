import type { Config } from "@netlify/functions";
import Stripe from "stripe";
import { parseBooking } from "../../lib/booking-input.ts";
import { findPackage } from "../../lib/catalog.ts";
import { json, problem, readJson } from "../../lib/http.ts";
import { isOpen, riversideNow } from "../../lib/schedule.ts";
import { attachCheckout, getCalendar, getSettings, insertBooking, releaseExpiredHolds, releaseHold } from "../../lib/store.ts";

const TAKEN = "That time was just taken. Pick another one.";

export default async (req: Request) => {
  const body = await readJson(req);
  // Real customers never see or fill this field.
  if (body?.website) return json({ id: null });
  const parsed = parseBooking(body);
  if (!parsed.ok) return problem(parsed.error, 400);
  const booking = parsed.value;
  const pkg = findPackage(booking.packageId)!;

  await releaseExpiredHolds();
  const now = riversideNow();
  const [settings, { busy, off }] = await Promise.all([getSettings(), getCalendar(now.slice(0, 10))]);
  if (!isOpen(booking.date, booking.time, pkg.minutes, now, busy, off)) return problem(TAKEN, 409);

  const stripeKey = Netlify.env.get("STRIPE_SECRET_KEY");
  const deposit = settings.deposits_on && stripeKey ? Math.min(settings.deposit_cents, pkg.price * 100) : 0;
  const id = await insertBooking(booking, deposit);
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
      cancel_url: `${origin}/book/?package=${pkg.id}&canceled=1`,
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
