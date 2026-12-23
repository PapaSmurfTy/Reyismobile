import type { Config } from "@netlify/functions";
import { findPackage } from "../../lib/catalog.ts";
import { json, problem } from "../../lib/http.ts";
import { openDays, riversideNow } from "../../lib/schedule.ts";
import { getCalendar, getSettings, releaseExpiredHolds } from "../../lib/store.ts";

export default async (req: Request) => {
  const pkg = findPackage(new URL(req.url).searchParams.get("package"));
  if (!pkg) return problem("Unknown package.", 400);
  await releaseExpiredHolds();
  const now = riversideNow();
  const [settings, { busy, off }] = await Promise.all([getSettings(), getCalendar(now.slice(0, 10))]);
  return json({
    depositCents: settings.deposits_on ? Math.min(settings.deposit_cents, pkg.price * 100) : 0,
    days: openDays(pkg.minutes, now, busy, off),
  });
};

export const config: Config = { path: "/api/availability", method: "GET" };
