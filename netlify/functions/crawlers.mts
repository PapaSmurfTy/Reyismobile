import type { Config, Context } from "@netlify/functions";
import { loadPageData, siteUrl } from "../../lib/live.ts";
import { openPages } from "../../lib/pages.ts";

/** robots.txt lets every search engine and AI search tool in. sitemap.xml lists the pages worth finding. */
export default async (req: Request, context: Context) => {
  const site = siteUrl(req, context);
  if (new URL(req.url).pathname === "/robots.txt") {
    return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const { catalog } = await loadPageData();
  const paths = ["/", "/book/", ...openPages(catalog).map((p) => p.path)];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `<url><loc>${site}${path}</loc></url>`).join("\n")}
</urlset>
`, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};

export const config: Config = { path: ["/robots.txt", "/sitemap.xml"], method: "GET" };
