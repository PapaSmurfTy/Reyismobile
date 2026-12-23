import type { Config, Context } from "@netlify/functions";
import { loadPageData, page, siteUrl } from "../../lib/live.ts";
import { openPages, renderPage } from "../../lib/pages.ts";

export default async (req: Request, context: Context) => {
  const { catalog, today, live, fresh } = await loadPageData();
  const path = new URL(req.url).pathname.replace(/\/$/, "");
  const found = openPages(catalog).find((p) => p.path === path);
  // Rey can switch a kind of package off. Its page comes back when the packages do, so this redirect is temporary.
  if (!found) return new Response(null, { status: 302, headers: { Location: "/#packages", "Cache-Control": "no-store" } });
  return page(renderPage(found, catalog, today, live, siteUrl(req, context)), fresh);
};

// Netlify reads this list without running the code, so it's written out. A test checks it against lib/pages.ts.
export const config: Config = { method: "GET", path: [
  "/mobile-detailing-riverside-ca{/}?", "/mobile-detailing-corona-ca{/}?", "/mobile-detailing-moreno-valley-ca{/}?",
  "/mobile-detailing-jurupa-valley-ca{/}?", "/mobile-detailing-eastvale-ca{/}?", "/mobile-detailing-norco-ca{/}?",
  "/interior-detailing-riverside{/}?", "/mobile-car-wash-riverside{/}?", "/headlight-restoration-riverside{/}?",
] };
