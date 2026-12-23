import type { Config } from "@netlify/functions";
import { STARTING_CATALOG } from "../../lib/catalog.ts";
import { renderHome } from "../../lib/home.ts";
import { riversideNow } from "../../lib/schedule.ts";
import { getBanner, getCatalog } from "../../lib/store.ts";

export default async () => {
  const today = riversideNow().slice(0, 10);
  let html: string;
  let cdn = "public, max-age=30, stale-while-revalidate=300";
  try {
    const [catalog, banner] = await Promise.all([getCatalog(), getBanner()]);
    html = renderHome(catalog, banner, today);
  } catch (error) {
    // The homepage stays up with the standard packages if the database is down.
    console.error("Homepage fell back to the starting catalog", error);
    html = renderHome(STARTING_CATALOG, { text: "", ends: null }, today);
    cdn = "no-store";
  }
  return new Response(html, { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate", "Netlify-CDN-Cache-Control": cdn,
    // Function pages don't get the headers in netlify.toml. Remove this one at launch too.
    "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN", "Referrer-Policy": "strict-origin-when-cross-origin",
  } });
};

export const config: Config = { path: "/", method: "GET" };
