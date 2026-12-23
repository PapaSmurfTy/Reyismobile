import { addonPrice, escapeHtml as esc, offered, priceNow, visible, type Catalog, type Category, type Package } from "./catalog.ts";
import { cardsHtml, footerHtml, nextOpenHtml, type Live } from "./home.ts";
import { pairHtml, type PairId } from "./photos.ts";
import { REVIEWS, reviewCard } from "./reviews.ts";
import { clock, shortDay } from "./schedule.ts";
import { businessData, businessId, headHtml } from "./site.ts";

/** Addresses match the old site's, so links and rankings it already has keep working if the domain moves here. */
export type SitePage = {
  path: string; name: string; kind: "city" | "service";
  /** What the page sells. Its page is taken down while Rey has it switched off. */
  category: Category; addon?: string;
  title: string; h1: string; intro: string; photos: PairId[]; reviewBy: string;
  /** The part only this page has. Every fact about a city needs a source. */
  aboutTitle: string; about: (c: Catalog) => string[];
  questions: (c: Catalog, today: string) => [string, string][];
};

const range = (packages: Package[], today: string) => {
  const prices = packages.map((p) => priceNow(p, today));
  const low = Math.min(...prices), high = Math.max(...prices);
  return low === high ? `$${low}` : `$${low} to $${high}`;
};
const ofKind = (c: Catalog, category: Category) => offered(c).filter((p) => p.category === category);
const lowest = (packages: Package[], today: string) => Math.min(...packages.map((p) => priceNow(p, today)));

/** The live price range of each kind of package, in one sentence people and AI search can quote. */
export function costAnswer(c: Catalog, today: string): string {
  const say = (category: Category, text: (r: string) => string) => {
    const list = ofKind(c, category);
    return list.length ? text(range(list, today)) : "";
  };
  return [say("full", (r) => `A full detail, inside and out, is ${r}.`), say("interior", (r) => `Interior only is ${r}.`), say("exterior", (r) => `Exterior only is ${r}.`),
    "Size, condition, pet hair and stains can change the price, and Rey tells you before starting."].filter(Boolean).join(" ");
}

/** An add-on by name with its live price, or just the name if Rey has hidden it. */
const extra = (c: Catalog, id: string, name: string) => {
  const found = visible(c.addons).find((a) => a.id === id);
  return found ? `${name} (${addonPrice(found)})` : name;
};

type City = Pick<SitePage, "name" | "intro" | "photos" | "reviewBy" | "aboutTitle" | "about"> & { question: (c: Catalog) => [string, string] };
const city = ({ question, ...c }: City): SitePage => ({
  ...c, kind: "city", category: "full", path: `/mobile-detailing-${c.name.toLowerCase().replaceAll(" ", "-")}-ca`,
  title: `Mobile Detailing in ${c.name}, CA`, h1: `Mobile detailing in ${c.name}`,
  questions: (catalog, today) => [[`How much does mobile detailing cost in ${c.name}?`, costAnswer(catalog, today)], question(catalog)],
});

const PAGES: SitePage[] = [
  city({
    name: "Riverside", photos: ["paint", "cup"], reviewBy: "Alisha C.",
    intro: "Rey details cars at homes and offices across Riverside, with the water, power and products already on board.",
    aboutTitle: "Riverside water leaves spots",
    about: (c) => [
      `Tap water in Riverside is hard. The city measured an average of 202 mg/L, about 12 grains per gallon, in its <a href="https://riversideca.gov/utilities/sites/riversideca.gov.utilities/files/Water%20Quality%20Report%202022_Digital_EnglishSpanish.pdf" target="_blank" rel="noopener">2022 water quality report</a>. When a sprinkler hits your car and dries in the sun, those minerals stay behind as white spots.`,
      `If wiping doesn’t move them, add ${extra(c, "water-spots", "hard water spot removal")} when you book. To slow down the next round, park clear of the sprinklers and keep a sealant on the paint.`,
    ],
    question: (c) => ["Can you remove hard water spots?", `Yes. Add ${extra(c, "water-spots", "hard water spot removal")} to your package. The price depends on how many spots there are and how long they’ve been there.`],
  }),
  city({
    name: "Corona", photos: ["light", "floor"], reviewBy: "Andrew L.",
    intro: "Rey details cars in Corona driveways and office parking lots, so the job gets done while you work.",
    aboutTitle: "For cars that live on the 91 and the 15",
    about: (c) => [
      "Two freeways cross in Corona, and a daily commute on either one leaves bugs on the bumper, tar behind the wheels and brake dust on the rims. Bug and tar removal is part of the wash, so you don’t pay extra for it.",
      `Cloudy headlights are common on cars that see a lot of road and sun. Add ${extra(c, "headlights", "headlight restoration")} and Rey clears them on the same visit.`,
    ],
    question: () => ["Can you detail my car while I’m at work?", "Yes. Book with your office address and tell Rey where you park. Rey needs the keys and room to open the doors, and brings everything else."],
  }),
  city({
    name: "Moreno Valley", photos: ["cup", "seat"], reviewBy: "TMeria S.",
    intro: "Rey comes to your home or work in Moreno Valley, 7 days a week, so you never sit in a wash line in the heat.",
    aboutTitle: "Summer is hard on a car here",
    about: (c) => [
      `July and August highs average in the 90s in Moreno Valley, and there’s <a href="https://weatherspark.com/y/1875/Average-Weather-in-Moreno-Valley-California-United-States-Year-Round" target="_blank" rel="noopener">almost no rain from mid-April to the end of October</a>. Dust settles and stays, and the sun dries out dashboards and black trim.`,
      `Ask for a package that conditions the inside surfaces, and look at ${extra(c, "trim", "black trim restoration")} if your plastics have gone gray. In summer, a morning time keeps your car and the products out of the worst heat.`,
    ],
    question: () => ["What time of day is best in summer?", "Morning. Rey starts at 8 AM, and cooler paint is easier to wash without water drying on it."],
  }),
  city({
    name: "Jurupa Valley", photos: ["paint", "floor"], reviewBy: "Mommy Of 2 D.",
    intro: "Rey details cars, trucks and SUVs at homes and job sites in Jurupa Valley.",
    aboutTitle: "When washed paint still feels rough",
    about: (c) => [
      "Jurupa Valley sits where the 60 meets the 15, with a lot of freight moving through. Dust and tiny bits of brake metal land on your paint and bond to it, and a normal wash leaves them there.",
      `Slide your fingers over a clean, dry door. If it feels gritty, you want clay and iron remover. It’s part of the bigger packages, or you can add ${extra(c, "clay-iron", "clay and iron decontamination")} to a smaller one.`,
    ],
    question: () => ["Do you detail work trucks?", "Yes. A bigger or dirtier truck can cost more than the listed price. Tell Rey the make and model when you book, and you’ll know the price before Rey starts."],
  }),
  city({
    name: "Eastvale", photos: ["seat", "cup"], reviewBy: "Robert Q.",
    intro: "Rey details the family car in your Eastvale driveway while you stay home with the kids.",
    aboutTitle: "Made for the car the kids eat in",
    about: () => [
      "Eastvale is a family town, and the back seat usually shows it. Crumbs under the car seats, juice in the cup holders and dirt from practice all need more than a vacuum.",
      "Pick a package with steam and shampoo if there are stains or smells. Take the car seats out first if you can, so Rey can reach everything underneath.",
    ],
    question: () => ["Do I need to clean out the car first?", "Take out anything you’d hate to lose, plus car seats if you can. Leave the crumbs, the dust and the pet hair to Rey."],
  }),
  city({
    name: "Norco", photos: ["floor", "paint"], reviewBy: "K D.",
    intro: "Rey comes to homes in Norco and details your car or truck where it’s parked.",
    aboutTitle: "Dust and hay come with the town",
    about: () => [
      `Norco calls itself Horsetown USA, with about <a href="https://www.wideopencountry.com/norco-california/" target="_blank" rel="noopener">140 miles of horse trails</a> around town. That means trail dust in the door jambs, and hay and animal hair worked into the carpet.`,
      "Door jambs are cleaned with every full detail. For hair and ground-in dirt, choose a package with steam and shampoo, and mention it when you book so Rey sets aside enough time.",
    ],
    question: () => ["Can you get hay and animal hair out of the carpet?", "Most of it, yes. Choose a package with steam and shampoo and tell Rey how bad it is. Heavy hair can add to the price, and you’ll hear the price before Rey starts."],
  }),
  {
    path: "/interior-detailing-riverside", name: "Interior detailing", kind: "service", category: "interior",
    title: "Mobile Interior Car Detailing in Riverside, CA", h1: "Interior detailing in Riverside",
    intro: "Rey vacuums, steams and shampoos the inside of your car in your driveway, anywhere from Riverside to Corona and Moreno Valley.",
    photos: ["seat", "cup"], reviewBy: "Robert Q.",
    aboutTitle: "Which interior package fits?",
    about: () => [
      "Go by what you can see. If the inside is dusty but has no stains, the lightest package is enough. If there are light stains, you want carpet and seats shampooed. If there are deep stains, a smell that won’t leave or years of buildup, pick the top one.",
      "Pet hair takes time because it weaves into the carpet. Tell Rey how much there is when you book.",
    ],
    questions: (c, today) => [
      ["How much does interior detailing cost?", `Interior packages are ${range(ofKind(c, "interior"), today)}. Size, condition, pet hair and stains can change the price, and Rey tells you before starting.`],
      ["Will you get out every stain?", "Most come out with steam and shampoo. Some dyes and old stains leave a mark, and Rey will tell you what to expect after looking at yours."],
      ["Do you clean the outside too?", "A full detail covers both. Interior packages are for when the outside is already fine."],
    ],
  },
  {
    path: "/mobile-car-wash-riverside", name: "Car wash and exterior detailing", kind: "service", category: "exterior",
    title: "Mobile Car Wash and Exterior Detailing in Riverside, CA", h1: "Mobile car wash in Riverside, by hand",
    intro: "Rey hand washes and protects your paint at your home or office in Riverside and nearby cities, with no brushes and no line.",
    photos: ["paint", "light"], reviewBy: "TMeria S.",
    aboutTitle: "Wash, clay or polish?",
    about: () => [
      "A hand wash takes off loose dirt, bugs and tar. Clay and iron remover pull out what’s stuck to the paint after a wash. A machine polish works on the paint itself, so it’s the one that brings back shine on dull paint and softens light swirls.",
      "Each step includes the one before it. If your paint feels smooth and looks bright, the wash is all you need.",
    ],
    questions: (c, today) => [
      ["How much does a mobile car wash cost?", `Exterior packages are ${range(ofKind(c, "exterior"), today)}. Every one is a hand wash with protection for the paint.`],
      ["Will a polish remove deep scratches?", "No. If your fingernail catches in it, polish won’t remove it. Light scratches and swirls can be improved a lot."],
      ["Do you need my hose?", "No. Rey brings water and power."],
    ],
  },
  {
    path: "/headlight-restoration-riverside", name: "Headlight restoration", kind: "service", category: "full", addon: "headlights",
    title: "Mobile Headlight Restoration in Riverside, CA", h1: "Headlight restoration in Riverside",
    intro: "Rey clears cloudy, yellowed headlights in your driveway as part of your detail, in Riverside, Corona, Moreno Valley and nearby.",
    photos: ["light"], reviewBy: "Jennifer L.",
    aboutTitle: "Why headlights go cloudy",
    about: () => [
      "Headlight covers are plastic with a clear coating. Sun breaks that coating down, and the plastic under it turns hazy and yellow. The haze scatters your light, so you see less of the road at night.",
      "Restoring them removes the damaged layer. The photos here are the same Honda CR-V before and after Rey worked on it.",
    ],
    questions: (c, today) => {
      const light = visible(c.addons).find((a) => a.id === "headlights");
      return [
        ["How much does headlight restoration cost?", light ? `It’s ${addonPrice(light)} on top of any package. Packages start at $${lowest(offered(c), today)}.` : "Text Rey a photo for a price."],
        ["How do I add it?", "Pick a package on the booking page, open “Add something extra” and check Headlight restoration."],
        ["When should I replace them instead?", "If a headlight is cracked or has water inside, restoring the outside won’t fix it. Text Rey a photo and ask."],
      ];
    },
  },
];

/** Pages for things Rey offers right now. */
export const openPages = (c: Catalog) =>
  PAGES.filter((p) => ofKind(c, p.category).length > 0 && (!p.addon || visible(c.addons).some((a) => a.id === p.addon)));

export function pageLinks(c: Catalog, kind: SitePage["kind"], except = ""): string {
  return openPages(c).filter((p) => p.kind === kind && p.path !== except).map((p) => `<a href="${p.path}">${p.name}</a>`).join("");
}

export function renderPage(p: SitePage, c: Catalog, today: string, live: Live, site: string): string {
  const packages = ofKind(c, p.category);
  const from = p.addon ? null : lowest(p.kind === "city" ? offered(c) : packages, today);
  const soon: [string, string] = ["How soon can Rey come?", live.nextOpen
    ? `The next opening is ${shortDay(live.nextOpen.slice(0, 10))} at ${clock(live.nextOpen.slice(11))}. The booking page shows every open time.`
    : "The booking page shows every open time. Rey works 7 days a week, 8 AM to 7 PM."];
  const questions = [...p.questions(c, today), soon];
  const review = REVIEWS.find((r) => r.name === p.reviewBy)!;
  const other = pageLinks(c, "service", p.path);
  return `<!doctype html>
<html lang="en">
${headHtml({ site, path: p.path, title: `${p.title}${from ? `, From $${from}` : ""} | ReyisMobile`, description: `${p.intro} ${from ? `From $${from}. ` : ""}Book online.`, data: [
  ...businessData(site, c, live.plans, today),
  { "@type": "Service", name: p.title, serviceType: p.kind === "city" ? "Mobile auto detailing" : p.name, url: `${site}${p.path}`, provider: { "@id": businessId(site) },
    areaServed: p.kind === "city" ? { "@type": "City", name: `${p.name}, CA` } : { "@type": "AdministrativeArea", name: "Riverside County, CA" } },
  { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${site}/` }, { "@type": "ListItem", position: 2, name: p.name, item: `${site}${p.path}` }] },
] })}
<body class="page">
<a class="skip" href="#main">Skip to content</a>
<div class="top">
<header class="nav"><a class="logo" href="/" aria-label="ReyisMobile home"></a><a class="nav-call" href="tel:+17143415326">(714) 341-5326</a></header>
<div class="page-hero">
  <h1>${p.h1}</h1>
  <p class="lead">${p.intro}${from ? ` Prices start at $${from}.` : ""}</p>
  <div class="actions"><a class="btn btn-book" href="/book/">Book my detail</a><a class="btn btn-white" href="sms:+17143415326?&amp;body=Hi%20Rey%2C%20I%20have%20a%20question%20about%20a%20detail.">Text Rey</a></div>
  ${nextOpenHtml(live)}
  <ul class="facts"><li>★ 4.5 on Yelp, 21 reviews</li><li>Fully insured</li><li>7 days, 8 AM–7 PM</li></ul>
</div>
</div>
<main id="main">
<section class="wrap page-about">
  <div class="page-text"><h2>${p.aboutTitle}</h2>${p.about(c).map((t) => `<p>${t}</p>`).join("")}</div>
  <div class="page-photos${p.photos.length === 1 ? " one" : ""}">${p.photos.map(pairHtml).join("")}</div>
</section>
<section class="packages" id="packages">
  <div class="wrap">
    <h2>${p.addon ? "Start with a package" : p.category === "full" ? "Full details, inside and out" : "Packages and prices"}</h2>
    <p class="lead">Price can change with size, condition, pet hair and stains. Rey tells you before starting.${p.kind === "city" ? ` Want just the inside or just the outside? <a href="/#packages">See every package</a>.` : ""}</p>
    <div class="pkgs">${cardsHtml(packages, today)}</div>
  </div>
</section>
<section class="wrap two page-end">
  <div>
    <h2>Questions</h2>
    ${questions.map(([q, a], i) => `<details${i ? "" : " open"}><summary>${esc(q)}</summary><p>${a}</p></details>`).join("\n    ")}
  </div>
  <div>
    <h2>From a Yelp review</h2>
    <ul class="page-review">${reviewCard(review)}</ul>
    ${other ? `<h2 class="area-h">${p.kind === "city" ? "Just need one thing?" : "Other services"}</h2>
    <p class="page-links">${other}</p>` : ""}
    <h2 class="area-h">${p.kind === "city" ? "Nearby cities" : "Where Rey goes"}</h2>
    <p class="page-links">${pageLinks(c, "city", p.path)}</p>
  </div>
</section>
<section class="last">
  <h2>Ready for a clean car?</h2>
  ${nextOpenHtml(live)}
  <div class="actions"><a class="btn btn-book" href="/book/">Book my detail</a><a class="btn btn-white" href="tel:+17143415326">Call (714) 341-5326</a></div>
</section>
</main>
${footerHtml(c)}
</body>
</html>
`;
}
