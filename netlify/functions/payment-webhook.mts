import type { Config, Context } from "@netlify/functions";
import { alertSafely } from "../../lib/booking-alerts.ts";
import { isProvider, providers } from "../../lib/payments.ts";
import { applyChange, getConnection } from "../../lib/store.ts";

/** Stripe and Whop report payments and plan changes here. A failure answers 500, so they send it again. */
export default async (req: Request, context: Context) => {
  const name = context.params.provider;
  if (!isProvider(name)) return new Response("Not found", { status: 404 });
  const connection = await getConnection(name);
  if (!connection) return new Response("Not connected", { status: 410 });
  const changes = await providers[name].readWebhook(connection, req.headers, await req.text());
  if (!changes) return new Response("Bad signature", { status: 400 });
  for (const change of changes) await applyChange(name, change);
  context.waitUntil(alertSafely());
  return new Response("ok");
};

export const config: Config = { path: "/api/webhooks/:provider", method: "POST" };
