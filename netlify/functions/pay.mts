import type { Config, Context } from "@netlify/functions";
import { isUuid } from "../../lib/http.ts";
import { activePayments, getPaymentRequest } from "../../lib/store.ts";

/** The link Rey texts for the rest of a job. It opens a fresh payment page each time, so it never goes stale. */
export default async (req: Request, context: Context) => {
  const origin = new URL(req.url).origin;
  const go = (path: string) => Response.redirect(`${origin}${path}`, 303);
  const id = context.params.id ?? "";
  const request = isUuid(id) ? await getPaymentRequest(id) : null;
  if (!request) return go("/book/?pay=missing");
  if (request.paid) return go("/book/?pay=done");
  try {
    const active = await activePayments();
    if (!active) return go("/book/?pay=missing");
    return Response.redirect(await active.provider.checkout(active.connection, {
      cents: request.cents, title: `${request.package_name} by ReyisMobile`,
      tags: { kind: "balance", booking_id: request.booking_id, request_id: request.id },
      successUrl: `${origin}/book/?pay=done`, cancelUrl: `${origin}/book/?pay=later`,
    }), 303);
  } catch (error) {
    console.error("Payment link failed", (error as Error).message);
    return go("/book/?pay=missing");
  }
};

export const config: Config = {
  path: "/pay/:id", method: "GET",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 20 },
};
