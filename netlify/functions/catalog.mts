import type { Config } from "@netlify/functions";
import { offered, visible } from "../../lib/catalog.ts";
import { json } from "../../lib/http.ts";
import { getBanner, getCatalog } from "../../lib/store.ts";

export default async () => {
  const [catalog, banner] = await Promise.all([getCatalog(), getBanner()]);
  return json({ ...catalog, packages: offered(catalog), addons: visible(catalog.addons), banner });
};

export const config: Config = { path: "/api/catalog", method: "GET" };
