import type { Config } from "@netlify/functions";
import { visible } from "../../lib/catalog.ts";
import { json } from "../../lib/http.ts";
import { getCatalog } from "../../lib/store.ts";

export default async () => {
  const { packages, addons } = await getCatalog();
  return json({ packages: visible(packages), addons: visible(addons) });
};

export const config: Config = { path: "/api/catalog", method: "GET" };
