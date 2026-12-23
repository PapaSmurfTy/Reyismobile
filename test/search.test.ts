import assert from "node:assert/strict";
import { test } from "node:test";
import { STARTING_CATALOG, type Catalog } from "../lib/catalog.ts";
import { renderHome } from "../lib/home.ts";
import { openPages, renderPage } from "../lib/pages.ts";
import { STARTING_PLANS } from "../lib/plans.ts";
import { config } from "../netlify/functions/pages.mts";
import crawlers from "../netlify/functions/crawlers.mts";

const SITE = "https://example.test";
const DAY = "2027-01-05";
const live = { nextOpen: `${DAY}T11:00`, charge: "nothing" as const, plans: STARTING_PLANS, joinOnline: true };
const none = { text: "", ends: null };
const render = (c: Catalog) => new Map([["/", renderHome(c, none, DAY, live, SITE)], ...openPages(c).map((p) => [p.path, renderPage(p, c, DAY, live, SITE)] as const)]);
const all = render(STARTING_CATALOG);
const graph = (html: string): any[] => JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1])["@graph"];
const context = { site: { url: SITE } } as any;

test("Netlify's route list matches the pages", () => {
  assert.deepEqual((config.path as string[]).map((p) => p.replace("{/}?", "")).sort(), openPages(STARTING_CATALOG).map((p) => p.path).sort());
});

test("every page has its own title, description and address, one h1 and valid data", () => {
  for (const pattern of [/<title>(.*?)<\/title>/, /name="description" content="(.*?)"/, /rel="canonical" href="(.*?)"/]) {
    const found = [...all.values()].map((html) => html.match(pattern)![1]);
    assert.equal(new Set(found).size, all.size, String(pattern));
  }
  for (const [path, html] of all) {
    assert.ok(html.includes(`rel="canonical" href="${SITE}${path}"`), path);
    assert.equal(html.match(/<h1>/g)?.length, 1, path);
    assert.ok(!/undefined|NaN|Infinity/.test(html), path);
    const business = graph(html).find((x) => x["@type"] === "AutoWash");
    assert.ok(business && !business.aggregateRating && !business.address.streetAddress, path);
  }
});

test("every inside link goes to a page that exists", () => {
  const known = new Set([...all.keys(), "/book/", "/join/", "/privacy/", "/admin/"]);
  for (const [path, html] of all) for (const [, link] of html.matchAll(/href="(\/[^"?#]*)["?#]/g)) {
    assert.ok(known.has(link) || /\.(css|svg|woff2)$/.test(link), `${path} links to ${link}`);
  }
});

test("prices in titles, answers and data follow what Rey saves", () => {
  const packages = STARTING_CATALOG.packages.map((p) => (p.id === "exterior-essentials" ? { ...p, name: "</script><b>", sale_price: 75, sale_ends: DAY } : p));
  const html = render({ ...STARTING_CATALOG, packages }).get("/mobile-detailing-corona-ca")!;
  assert.ok(html.includes("<title>Mobile Detailing in Corona, CA, From $75 | ReyisMobile</title>") && html.includes("Exterior only is $75 to $299."));
  const offers = graph(html).find((x) => x["@type"] === "AutoWash").hasOfferCatalog.itemListElement;
  assert.equal(offers.find((o: any) => o.url.endsWith("exterior-essentials")).price, 75);
});

test("a service Rey switches off loses its page and every link to it", () => {
  const off = render({ ...STARTING_CATALOG, sections: { interior: false, exterior: true }, addons: STARTING_CATALOG.addons.map((a) => ({ ...a, hidden: a.id === "headlights" })) });
  assert.ok(!off.has("/interior-detailing-riverside") && !off.has("/headlight-restoration-riverside") && off.has("/mobile-car-wash-riverside"));
  for (const html of off.values()) assert.ok(!html.includes("/interior-detailing-riverside") && !html.includes("/headlight-restoration-riverside"));
});

test("robots.txt lets search and AI tools in and points to the sitemap", async () => {
  const text = await (await crawlers(new Request(`${SITE}/robots.txt`), context)).text();
  assert.ok(!text.includes("Disallow") && text.includes(`Sitemap: ${SITE}/sitemap.xml`));
});
