import type { Config } from "@netlify/functions";
import { findPackage } from "../../lib/catalog.ts";
import { json, problem } from "../../lib/http.ts";
import { jobLength, openDays, riversideNow } from "../../lib/schedule.ts";
import { getBusy, getSettings, releaseExpiredHolds } from "../../lib/store.ts";

export default async (req: Request) => {
  const pkg = findPackage(new URL(req.url).searchParams.get("package"));
  if (!pkg) return problem("Unknown package.", 400);
  await releaseExpiredHolds();
  const now = riversideNow();
  const [settings, busy] = await Promise.all([getSettings(), getBusy(now.slice(0, 10))]);
  return json({
    depositCents: settings.deposits_on ? Math.min(settings.deposit_cents, pkg.price * 100) : 0,
    days: openDays(jobLength(pkg.id, settings.job_minutes), settings.break_minutes, now, busy),
  });
};

export const config: Config = { path: "/api/availability", method: "GET" };
