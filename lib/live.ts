import type { Context } from "@netlify/functions";
import { offered, STARTING_CATALOG, type Banner, type Catalog } from "./catalog.ts";
import type { Live } from "./home.ts";
import { STARTING_PLANS } from "./plans.ts";
import { nextOpening, riversideNow } from "./schedule.ts";
import { FRAME_ANCESTORS, SITE_IS_PUBLIC } from "./site.ts";
import { getBanner, getBusy, getCatalog, getPlans, getSettings } from "./store.ts";

export type PageData = { catalog: Catalog; banner: Banner; today: string; live: Live; fresh: boolean };

/** What every public page shows: packages, specials, plans and the next opening. */
export async function loadPageData(): Promise<PageData> {
  const now = riversideNow();
  const today = now.slice(0, 10);
  try {
    const [catalog, banner, settings, busy, plans] = await Promise.all([getCatalog(), getBanner(), getSettings(), getBusy(today), getPlans()]);
    const lengths = offered(catalog).map((p) => p.minutes);
    const nextOpen = lengths.length ? nextOpening(Math.min(...lengths), settings.break_minutes, now, busy) : null;
    return { catalog, banner, today, fresh: true,
      live: { nextOpen, charge: settings.payment_provider ? settings.charge : "nothing", plans, joinOnline: settings.payment_provider !== null } };
  } catch (error) {
    // Pages stay up with the standard packages if the database is down.
    console.error("Page fell back to the starting catalog", error);
    return { catalog: STARTING_CATALOG, banner: { text: "", ends: null }, today, fresh: false,
      live: { nextOpen: null, charge: "nothing", plans: STARTING_PLANS, joinOnline: false } };
  }
}

/** The address people see. Netlify gives the main domain, so changing it there changes it everywhere. */
export const siteUrl = (req: Request, context: Context) => context.site.url ?? new URL(req.url).origin;

/** Function pages don't get the headers in netlify.toml, so they're set here. */
export const page = (html: string, fresh: boolean) => new Response(html, { headers: {
  "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate",
  "Netlify-CDN-Cache-Control": fresh ? "public, max-age=30, stale-while-revalidate=300" : "no-store",
  ...(!SITE_IS_PUBLIC && { "X-Robots-Tag": "noindex" }),
  "X-Content-Type-Options": "nosniff", "Content-Security-Policy": FRAME_ANCESTORS, "Referrer-Policy": "strict-origin-when-cross-origin",
} });
