import { offered, priceNow, visible, type Catalog } from "./catalog.ts";
import type { Plan } from "./plans.ts";

/**
 * False keeps every page out of search results. At launch set this to true AND delete the noindex block in netlify.toml.
 * robots.txt stays open either way, because search engines have to read a page to see that it says noindex.
 */
export const SITE_IS_PUBLIC = false;

const DESCRIPTION = "Mobile auto detailing at homes and offices in Riverside County, California. Rey brings the water, power and products.";
export const CITY_NAMES = ["Riverside", "Corona", "Moreno Valley", "Jurupa Valley", "Eastvale", "Norco"];

/** `<` is escaped so text Rey types in the admin can't close the script tag. */
export const jsonLd = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`;

export type Head = { site: string; path: string; title: string; description: string; data: object[] };

/** Everything in <head>. `site` is the address the page is served from, so a new domain needs no code change. Pass title and description escaped. */
export const headHtml = ({ site, path, title, description, data }: Head) => `<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${site}${path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="ReyisMobile">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${site}${path}">
<meta property="og:image" content="${site}/img/share.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#a5dbfb">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/bricolage.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site.css">
${jsonLd({ "@context": "https://schema.org", "@graph": data })}
</head>`;

export const businessId = (site: string) => `${site}/#business`;

/**
 * The business as search engines read it. Prices are the live ones. There's no street address because Rey goes to customers,
 * and no rating because Google doesn't allow a business to mark up its own reviews or ones copied from Yelp.
 */
export function businessData(site: string, c: Catalog, plans: Plan[], today: string): object[] {
  const offer = (name: string, description: string, price: number, url: string) =>
    ({ "@type": "Offer", price, priceCurrency: "USD", url, itemOffered: { "@type": "Service", name, description } });
  const packages = offered(c);
  const prices = packages.map((p) => priceNow(p, today));
  return [
    { "@type": "WebSite", "@id": `${site}/#website`, url: `${site}/`, name: "ReyisMobile", alternateName: "Rey Is Mobile", publisher: { "@id": businessId(site) } },
    {
      "@type": "AutoWash", "@id": businessId(site), name: "ReyisMobile", alternateName: "Rey Is Mobile", url: `${site}/`, description: DESCRIPTION,
      telephone: "+1-714-341-5326", image: `${site}/img/share.jpg`, logo: `${site}/logo.svg`,
      ...(prices.length && { priceRange: `$${Math.min(...prices)}-$${Math.max(...prices)}` }),
      address: { "@type": "PostalAddress", addressRegion: "CA", addressCountry: "US" },
      areaServed: CITY_NAMES.map((name) => ({ "@type": "City", name: `${name}, CA` })),
      openingHoursSpecification: { "@type": "OpeningHoursSpecification", opens: "08:00", closes: "19:00",
        dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] },
      sameAs: ["https://www.instagram.com/reyismobile", "https://www.facebook.com/share/1AHxoWXDBV/"],
      hasOfferCatalog: { "@type": "OfferCatalog", name: "Detailing packages and VIP plans", itemListElement: [
        ...packages.map((p) => offer(p.name, [p.best_for, p.outside, p.inside, p.protection].filter(Boolean).join(". "), priceNow(p, today), `${site}/book/?package=${p.id}`)),
        ...visible(plans).map((p) => ({ ...offer(p.name, p.about, p.price, `${site}/#vip`),
          priceSpecification: { "@type": "UnitPriceSpecification", price: p.price, priceCurrency: "USD", unitCode: "MON" } })),
      ] },
    },
  ];
}

/** Only these sites may show ours in a frame. PrimeSites has a live view in its case study. */
export const FRAME_ANCESTORS = "frame-ancestors 'self' https://primesites.io https://www.primesites.io";
