import type { Config, Context } from "@netlify/functions";
import { forBot, keyMatches, SAMPLE } from "../../lib/bot.ts";
import { isUuid, json, problem } from "../../lib/http.ts";
import { bookingsToSend, markSent } from "../../lib/store.ts";

/**
 * The Grok bot's API.
 * GET  /api/bot/bookings           bookings Rey hasn't been messaged about yet (?test=1 gives a made-up one)
 * POST /api/bot/bookings/:id/sent  Rey has the message, so stop listing it
 */
export default async (req: Request, context: Context) => {
  if (!keyMatches(req.headers.get("authorization"), process.env.BOT_API_KEY)) return problem("Wrong or missing key.", 401);
  const { id } = context.params;
  if (req.method === "GET" && !id) {
    const bookings = new URL(req.url).searchParams.has("test") ? [SAMPLE] : await bookingsToSend();
    return json({ count: bookings.length, bookings: bookings.map(forBot) });
  }
  if (req.method === "POST" && id) {
    const known = id === SAMPLE.id || (isUuid(id) && (await markSent(id)));
    return known ? json({ ok: true }) : problem("No booking with that id.", 404);
  }
  return problem("Not found.", 404);
};

export const config: Config = {
  path: ["/api/bot/bookings", "/api/bot/bookings/:id/sent"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 60 },
};
