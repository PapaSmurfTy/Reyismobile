import type { Config } from "@netlify/functions";
import { offered, visible } from "../../lib/catalog.ts";
import { json } from "../../lib/http.ts";
import { getCatalog } from "../../lib/store.ts";

export default async () => {
  const catalog = await getCatalog();
  return json({ ...catalog, packages: offered(catalog), addons: visible(catalog.addons) });
};

export const config: Config = { path: "/api/catalog", method: "GET" };
