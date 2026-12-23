import type { Config } from "@netlify/functions";
import Stripe from "stripe";
import { markDepositPaid, releaseHold } from "../../lib/store.ts";

export default async (req: Request) => {
  const key = Netlify.env.get("STRIPE_SECRET_KEY");
  const secret = Netlify.env.get("STRIPE_WEBHOOK_SECRET");
  if (!key || !secret) return new Response("Stripe is not connected", { status: 503 });

  let event: Stripe.Event;
  try {
    event = await new Stripe(key).webhooks.constructEventAsync(await req.text(), req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return new Response("Bad signature", { status: 400 });
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") {
    const session = event.data.object;
    const id = session.metadata?.booking_id;
    if (id && event.type === "checkout.session.expired") await releaseHold(id);
    if (id && session.payment_status === "paid") await markDepositPaid(id, session.id, session.amount_total ?? 0);
  }
  return new Response("ok");
};

export const config: Config = { path: "/api/stripe-webhook", method: "POST" };
