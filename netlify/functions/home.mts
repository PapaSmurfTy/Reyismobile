import type { Config } from "@netlify/functions";
import { offered, STARTING_CATALOG } from "../../lib/catalog.ts";
import { renderHome } from "../../lib/home.ts";
import { STARTING_PLANS } from "../../lib/plans.ts";
import { nextOpening, riversideNow } from "../../lib/schedule.ts";
import { getBanner, getBusy, getCatalog, getPlans, getSettings } from "../../lib/store.ts";

export default async () => {
  const now = riversideNow();
  const today = now.slice(0, 10);
  let html: string;
  let cdn = "public, max-age=30, stale-while-revalidate=300";
  try {
    const [catalog, banner, settings, busy, plans] = await Promise.all([getCatalog(), getBanner(), getSettings(), getBusy(today), getPlans()]);
    const lengths = offered(catalog).map((p) => p.minutes);
    const nextOpen = lengths.length ? nextOpening(Math.min(...lengths), settings.break_minutes, now, busy) : null;
    html = renderHome(catalog, banner, today, { nextOpen, charge: settings.payment_provider ? settings.charge : "nothing", plans, joinOnline: settings.payment_provider !== null });
  } catch (error) {
    // The homepage stays up with the standard packages if the database is down.
    console.error("Homepage fell back to the starting catalog", error);
    html = renderHome(STARTING_CATALOG, { text: "", ends: null }, today, { nextOpen: null, charge: "nothing", plans: STARTING_PLANS, joinOnline: false });
    cdn = "no-store";
  }
  return new Response(html, { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate", "Netlify-CDN-Cache-Control": cdn,
    // Function pages don't get the headers in netlify.toml. Remove this one at launch too.
    "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN", "Referrer-Policy": "strict-origin-when-cross-origin",
  } });
};

export const config: Config = { path: "/", method: "GET" };
