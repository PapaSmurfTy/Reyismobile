import type { Config } from "@netlify/functions";
import { offered, priceNow, totalMinutes, visible } from "../../lib/catalog.ts";
import { json, problem } from "../../lib/http.ts";
import { dueNow } from "../../lib/plans.ts";
import { openDays, riversideNow } from "../../lib/schedule.ts";
import { getBusy, getCatalog, getSettings, releaseExpiredHolds } from "../../lib/store.ts";

export default async (req: Request) => {
  const query = new URL(req.url).searchParams;
  const catalog = await getCatalog();
  const pkg = offered(catalog).find((p) => p.id === query.get("package"));
  if (!pkg) return problem("Unknown package.", 400);
  const wanted = (query.get("addons") ?? "").split(",");
  const addons = visible(catalog.addons).filter((a) => wanted.includes(a.id));
  await releaseExpiredHolds();
  const now = riversideNow();
  const [settings, busy] = await Promise.all([getSettings(), getBusy(now.slice(0, 10))]);
  const charge = settings.payment_provider ? settings.charge : "nothing";
  const total = addons.reduce((sum, a) => sum + a.price, priceNow(pkg, now.slice(0, 10)));
  return json({
    charge,
    dueNowCents: dueNow(charge, settings.deposit_cents, total),
    days: openDays(totalMinutes(pkg, addons), settings.break_minutes, now, busy),
  });
};

export const config: Config = { path: "/api/availability", method: "GET" };
