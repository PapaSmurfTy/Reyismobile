import type { Config, Context } from "@netlify/functions";
import { renderHome } from "../../lib/home.ts";
import { loadPageData, page, siteUrl } from "../../lib/live.ts";

export default async (req: Request, context: Context) => {
  const { catalog, banner, today, live, fresh } = await loadPageData();
  return page(renderHome(catalog, banner, today, live, siteUrl(req, context)), fresh);
};

export const config: Config = { path: "/", method: "GET" };
