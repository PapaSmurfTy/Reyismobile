import { clock, shortDay } from "./schedule.ts";
import type { Charge, Plan } from "./plans.ts";
import { arrowsHtml, reviewsHtml, REVIEWS } from "./reviews.ts";
import { addonPrice, CATEGORIES, escapeHtml as esc, isCurrent, offered, onSale, priceHtml, priceNow, savingText, timeLabel, visible, type Banner, type Catalog, type Package } from "./catalog.ts";

/** Facts read live from the calendar and settings. nextOpen is a "YYYY-MM-DDTHH:MM" start time. */
export type Live = { nextOpen: string | null; charge: Charge; plans: Plan[]; joinOnline: boolean };

const badges = (p: Package) =>
  `${p.best_seller ? " <em>Best seller</em>" : ""}${p.promo ? ` <em class="promo">${esc(p.promo)}</em>` : ""}`;
const shortName = (p: Package) => p.name.replace(/ Detail$/, "");

export function bannerHtml(banner: Banner, today: string): string {
  return banner.text && isCurrent(banner.ends, today) ? `<p class="banner"><a href="/book/"><span>${esc(banner.text)}</span> <b>Book it</b></a></p>` : "";
}

export function quickHtml(c: Catalog, today: string): string {
  const all = offered(c);
  const full = all.filter((p) => p.category === "full");
  const list = full.length ? full : all;
  // Four fit across. Best sellers and specials always make it in, in Rey's order.
  const top = new Set([...list].sort((a, b) => Number(b.best_seller || onSale(b, today)) - Number(a.best_seller || onSale(a, today))).slice(0, 4));
  return `<div class="quick">${list.filter((p) => top.has(p)).map((p) =>
    `<a href="/book/?package=${p.id}"><b>${esc(shortName(p))}</b><strong>${priceHtml(p, today)}</strong><span>${timeLabel(p)}</span>${p.best_seller ? " <em>Best seller</em>" : ""}</a>`).join("")}</div>`;
}

function cardsHtml(packages: Package[], today: string): string {
  return packages.map((p) => {
    const rows = [["Outside", p.outside], ["Inside", p.inside], ["Protection", p.protection]].filter(([, text]) => text);
    const featured = p.best_seller || Boolean(p.promo) || onSale(p, today);
    return `
      <article class="pkg${featured ? " pkg-top" : ""}">
        <h3>${esc(shortName(p))}${badges(p)}</h3>
        <p class="price">${priceHtml(p, today)}</p>
        ${onSale(p, today) ? `<p class="ends">${savingText(p, today)}</p>` : ""}
        <p class="time">${timeLabel(p)}</p>
        <p class="for">${esc(p.best_for)}</p>
        <dl>${rows.map(([label, text]) => `<dt>${label}</dt><dd>${esc(text)}</dd>`).join("")}</dl>
        <a class="btn btn-book" href="/book/?package=${p.id}" data-price="${priceNow(p, today)}">Book ${esc(shortName(p))}</a>
      </article>`;
  }).join("");
}

/** One tab for each kind of package that has something to show. A single kind needs no tabs. */
export function packagesHtml(c: Catalog, today: string): string {
  const groups = CATEGORIES.map((g) => ({ ...g, packages: offered(c).filter((p) => p.category === g.id) })).filter((g) => g.packages.length);
  if (groups.length < 2) return `<div class="pkgs">${cardsHtml(groups[0]?.packages ?? [], today)}</div>`;
  return `<div class="pkg-tabs" role="tablist" aria-label="Kinds of packages">${groups.map((g, i) =>
    `<button role="tab" id="tab-${g.id}" aria-controls="panel-${g.id}" aria-selected="${!i}"${i ? ' tabindex="-1"' : ""}>${g.name}</button>`).join("")}</div>
    ${groups.map((g, i) => `<div class="pkgs" role="tabpanel" id="panel-${g.id}" aria-labelledby="tab-${g.id}"${i ? " hidden" : ""}>${cardsHtml(g.packages, today)}</div>`).join("")}`;
}

export function addonsHtml(c: Catalog): string {
  const list = visible(c.addons);
  return `<details class="addon-list"><summary>See all ${list.length} add-ons and prices</summary><ul class="addons">
        ${list.map((a) => `<li><span>${esc(a.name)}</span><b>${addonPrice(a)}</b></li>`).join("")}</ul></details>`;
}

export function nextOpenHtml({ nextOpen }: Live): string {
  return nextOpen ? `<p class="next">Next opening: <b>${shortDay(nextOpen.slice(0, 10))} at ${clock(nextOpen.slice(11))}</b></p>` : "";
}

const PAY_ANSWER: Record<Charge, string> = {
  nothing: "Cash, Zelle, Venmo, Cash App or card, after the job is done.",
  deposit: "A deposit holds your time when you book, and it goes toward the total. Pay the rest after the job with cash, Zelle, Venmo, Cash App or card.",
  full: "You pay by card when you book. If your car needs more than the package covers, Rey tells you the difference before starting.",
};

/** With a payment account connected, people join and save a card online. Without one, the buttons text Rey. */
export function vipHtml({ plans, joinOnline }: Live): string {
  const shown = plans.filter((p) => !p.hidden);
  if (!shown.length) return "";
  const days = [...new Set(shown.map((p) => p.free_days))];
  const free = Math.min(...days) > 0;
  const billing = !free ? "It renews every month until you cancel, and you can cancel online any time."
    : `Your card is saved when you join, and the first charge comes ${days.length === 1 ? `${days[0]} days` : "a little"} later. Cancel online any time.`;
  return `<section id="vip" class="vip">
  <div class="wrap vip-grid">
    <div class="vip-text">
      <h2>Keep it clean all year.${free ? "<br>The first one’s free." : ""}</h2>
      <p>VIP members get a detail every two weeks and get booked first. ${billing}</p>
    </div>
    <div class="vip-plans">${shown.map((p) => `
      <article><h3>${esc(p.name)}</h3><p class="price">$${p.price}<small> a month</small></p><p>${esc(p.about)}</p>${joinOnline
        ? `<a class="btn btn-book" href="/join/?plan=${encodeURIComponent(p.id)}">Join ${esc(p.name)}</a>`
        : `<a class="btn btn-book" href="sms:+17143415326?&amp;body=${encodeURIComponent(`Hi Rey, I want to join ${p.name} at $${p.price} a month.`)}">Text to join ${esc(p.name)}</a>`}</article>`).join("")}
    </div>
  </div>
</section>`;
}

const timesAnswer = (c: Catalog) => CATEGORIES.map((g) => {
  const packages = offered(c).filter((p) => p.category === g.id);
  if (!packages.length) return "";
  const range = { min_minutes: Math.min(...packages.map((p) => p.min_minutes)), minutes: Math.max(...packages.map((p) => p.minutes)) };
  return `${g.name} packages take ${timeLabel(range)}. `;
}).join("") + "Each package shows its own time.";

export const renderHome = (c: Catalog, banner: Banner, today: string, live: Live) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mobile Auto Detailing in Riverside, CA | ReyisMobile</title>
<meta name="description" content="Rey details your car in your driveway in Riverside, Corona, Moreno Valley and nearby. Open 7 days. Book online.">
<meta name="theme-color" content="#a5dbfb">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/bricolage.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site.css">
<script type="application/ld+json">{"@context": "https://schema.org", "@type": "AutoDetailing", "name": "ReyisMobile", "telephone": "+1-714-341-5326", "description": "Mobile auto detailing in Riverside County, California.", "areaServed": ["Riverside", "Corona", "Moreno Valley", "Jurupa Valley", "Eastvale", "Norco"], "openingHours": "Mo-Su 08:00-19:00", "sameAs": ["https://www.instagram.com/reyismobile"]}</script>
</head>
<body class="home">
<a class="skip" href="#main">Skip to content</a>
${bannerHtml(banner, today)}
<div class="top">
<header class="nav">
  <a class="logo" href="/" aria-label="ReyisMobile home"></a>
  <nav id="menu" aria-label="Main">
    <a href="#packages">Packages</a><a href="#results">Results</a><a href="#vip">VIP</a><a href="#reviews">Reviews</a><a href="#questions">Questions</a>
  </nav>
  <a class="btn btn-book nav-book" href="/book/">Book Now</a>
  <button class="menu-btn" aria-label="Menu" aria-expanded="false" aria-controls="menu"><i></i></button>
</header>
<main id="main">
<section class="hero">
  <div class="hero-text">
    <h1>Your car, detailed in your driveway.</h1>
    <p class="big-only">Rey comes to your home or office in Riverside, Corona, Moreno Valley and nearby. Pick a package, pick a time, and stay put.</p>
    <p class="phone-only">Rey comes to you in Riverside, Corona, Moreno Valley and nearby.</p>
    <div class="actions"><a class="btn btn-book" href="/book/">Book my detail</a><a class="btn btn-white" href="sms:+17143415326?&amp;body=Hi%20Rey%2C%20I%20have%20a%20question%20about%20a%20detail.">Text Rey</a></div>
    ${nextOpenHtml(live)}
    <ul class="facts"><li>★ 4.5 on Yelp, 21 reviews</li><li>Fully insured</li><li>7 days, 8 AM–7 PM</li></ul>
  </div>
  <div class="hero-photo"><picture><source media="(max-width: 540px)" srcset="/img/vette-blue.webp" width="1000" height="1454"><source media="(min-width: 541px) and (max-width: 760px)" srcset="/img/mazda-wide.webp" width="798" height="430"><img src="/img/vette.webp" width="887" height="1290" fetchpriority="high" alt="Shiny car parked in a driveway"></picture></div>
</section>
${quickHtml(c, today)}
</div>

<section id="results" class="results">
  <div class="wrap results-top"><div><h2>What Rey walks up to, and what you get back.</h2><p class="lead">Every photo is a real customer’s car, straight from Rey’s jobs.</p></div>
    ${arrowsHtml("pairs", "photos")}</div>
  <div class="pairs" id="pairs" tabindex="0" role="group" aria-label="Before and after photos, scroll sideways for more">
      <figure class="pair">
        <div class="pair-photos">
          <div><img src="/img/cup-before.webp" width="716" height="955" loading="lazy" alt="Range Rover Sport, cup holders before"><span>Before</span></div>
          <div><img src="/img/cup-after.webp" width="716" height="955" loading="lazy" alt="Range Rover Sport, cup holders after"><span>After</span></div>
        </div>
        <figcaption><b>Range Rover Sport</b> Cup holders <a href="https://www.instagram.com/reel/DQmcI6XCel0/" target="_blank" rel="noopener">Watch the video</a></figcaption>
      </figure>
      <figure class="pair">
        <div class="pair-photos">
          <div><img src="/img/floor-before.webp" width="716" height="955" loading="lazy" alt="Range Rover Evoque, driver’s floor before"><span>Before</span></div>
          <div><img src="/img/floor-after.webp" width="716" height="955" loading="lazy" alt="Range Rover Evoque, driver’s floor after"><span>After</span></div>
        </div>
        <figcaption><b>Range Rover Evoque</b> Driver’s floor <a href="https://www.instagram.com/reel/DSf4yp-kmRh/" target="_blank" rel="noopener">Watch the video</a></figcaption>
      </figure>
      <figure class="pair">
        <div class="pair-photos">
          <div><img src="/img/light-before.webp" width="716" height="955" loading="lazy" alt="Honda CR-V, headlight restoration before"><span>Before</span></div>
          <div><img src="/img/light-after.webp" width="716" height="955" loading="lazy" alt="Honda CR-V, headlight restoration after"><span>After</span></div>
        </div>
        <figcaption><b>Honda CR-V</b> Headlight restoration </figcaption>
      </figure>
      <figure class="pair">
        <div class="pair-photos">
          <div><img src="/img/paint-before.webp" width="716" height="955" loading="lazy" alt="Chevy Silverado, paint correction before"><span>Before</span></div>
          <div><img src="/img/paint-after.webp" width="716" height="955" loading="lazy" alt="Chevy Silverado, paint correction after"><span>After</span></div>
        </div>
        <figcaption><b>Chevy Silverado</b> Paint correction <a href="https://www.instagram.com/reel/DUWP7PxkuNE/" target="_blank" rel="noopener">Watch the video</a></figcaption>
      </figure>
      <figure class="pair">
        <div class="pair-photos">
          <div><img src="/img/seat-before.webp" width="716" height="955" loading="lazy" alt="Chevy Malibu, back seat and floor before"><span>Before</span></div>
          <div><img src="/img/seat-after.webp" width="716" height="955" loading="lazy" alt="Chevy Malibu, back seat and floor after"><span>After</span></div>
        </div>
        <figcaption><b>Chevy Malibu</b> Back seat and floor <a href="https://www.instagram.com/reel/DSf1b5NEiAX/" target="_blank" rel="noopener">Watch the video</a></figcaption>
      </figure>
  </div>
</section>

${reviewsHtml(REVIEWS)}

<section id="packages" class="packages">
  <div class="wrap">
    <h2>Pick your package.</h2>
    <p class="lead">Price can change with size, condition, pet hair and stains. Rey tells you before starting.</p>
    <div id="package-list">${packagesHtml(c, today)}</div>
  </div>
</section>

${vipHtml(live)}

<section class="wrap split">
  <div class="split-photo"><video id="wash" muted loop playsinline preload="none" poster="/img/wash-still.webp" width="540" height="524" data-animated="/video/wash.webp" aria-label="Foaming, rinsing and finishing a white Corvette in a driveway"><source src="/video/wash.mp4" type="video/mp4"></video></div>
  <div>
    <h2>You don’t have to go anywhere.</h2>
    <ol class="steps">
      <li><b>Book online.</b> Choose a package, then any open day and time.</li>
      <li><b>You’re booked.</b> The time is yours right away, with no waiting to hear back.</li>
      <li><b>Hand over the keys.</b> Rey brings the water, power and products, and works right where you’re parked.</li>
    </ol>
    <a class="btn btn-book" href="/book/">See open times</a>
  </div>
</section>

<section class="wrap">
  <div class="cars">
    <img src="/img/g-porsche.webp" loading="lazy" width="710" height="680" alt="White Porsche 911 with gold wheels, detailed by Rey">
    <img src="/img/g-harley.webp" loading="lazy" width="710" height="680" alt="Grey Harley-Davidson with polished chrome, detailed by Rey">
    <img src="/img/g-challenger.webp" loading="lazy" width="710" height="680" alt="Yellow Dodge Challenger, detailed by Rey">
    <img src="/img/g-mercedes.webp" loading="lazy" width="710" height="680" alt="White Mercedes-Benz sedan, detailed by Rey">
    <img src="/img/g-mazda.webp" loading="lazy" width="710" height="680" alt="Grey Mazda 3, detailed by Rey">
    <img src="/img/g-tesla.webp" loading="lazy" width="710" height="680" alt="Clean interior of a red Tesla, detailed by Rey">
  </div>
</section>

<section class="extras">
  <div class="wrap two">
    <div>
      <h2>Add-ons</h2>
      ${addonsHtml(c)}
      <h2 class="area-h">Where Rey goes</h2>
      <p>Riverside, Corona, Moreno Valley, Jurupa Valley, Eastvale and Norco. A little outside that? <a href="sms:+17143415326?&amp;body=Hi%20Rey%2C%20do%20you%20come%20out%20to%20">Text your address</a> and ask.</p>
    </div>
    <div id="questions">
      <h2>Questions</h2>
      <details><summary>Do you really come to me?</summary><p>Yes. Rey works at homes, apartments, offices and job sites, and brings the water and power.</p></details>
      <details><summary>How long does it take?</summary><p>${timesAnswer(c)}</p></details>
      <details><summary>Can the price change?</summary><p>It can. Size, condition, pet hair and stains all affect the work. If your car needs more, Rey tells you the price before starting.</p></details>
      <details><summary>How do I pay?</summary><p>${PAY_ANSWER[live.charge]}</p></details>
      <details><summary>Can you get out pet hair, stains and smells?</summary><p>Yes, that’s a specialty. Tell Rey about it when you book, and look for a package with steam and shampoo.</p></details>
      <details><summary>How soon can I get in?</summary><p>Often the same week. The booking page shows every open time.</p></details>
    </div>
  </div>
</section>

<section class="last">
  <h2>Ready for a clean car?</h2>
  ${nextOpenHtml(live)}
  <div class="actions"><a class="btn btn-book" href="/book/">Book my detail</a><a class="btn btn-white" href="tel:+17143415326">Call (714) 341-5326</a></div>
</section>
</main>
<footer>
  <div class="foot">
    <div><a class="logo" href="/" aria-label="ReyisMobile home"></a><p><a href="tel:+17143415326">(714) 341-5326</a><br>7 days a week, 8 AM–7 PM</p></div>
    <div class="foot-end"><p class="social"><a href="https://www.instagram.com/reyismobile" target="_blank" rel="noopener" aria-label="ReyisMobile on Instagram"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" stroke="none"/></svg></a><a href="https://www.facebook.com/share/1AHxoWXDBV/" target="_blank" rel="noopener" aria-label="ReyisMobile on Facebook"><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M13.6 21.5v-8h2.7l.5-3.3h-3.2V8.100c0-1 .4-1.700 1.800-1.700H17V3.600c-.3 0-1.300-.1-2.400-.1-2.500 0-4.200 1.500-4.200 4.200v2.500H7.600v3.300h2.800v8z"/></svg></a></p><p>© 2026 ReyisMobile, <a href="/privacy/">Privacy</a></p></div>
  </div>
  <p class="made"><a href="https://primesites.io" target="_blank" rel="noopener">Made with Primesites</a></p>
</footer>
<div class="bar away"><a class="btn btn-book" href="/book/">Ready to book? <span aria-hidden="true">→</span></a><a class="btn btn-soft" href="sms:+17143415326?&amp;body=Hi%20Rey%2C%20I%20have%20a%20question%20about%20a%20detail.">Text</a><a class="btn btn-soft" href="tel:+17143415326">Call</a></div>
<script>
const button = document.querySelector(".menu-btn"), menu = document.getElementById("menu");
const show = (open) => { button.setAttribute("aria-expanded", open); menu.classList.toggle("open", open); };
button.onclick = () => show(button.getAttribute("aria-expanded") !== "true");
menu.onclick = () => show(false);
document.addEventListener("click", (event) => { if (!event.target.closest(".nav")) show(false); });
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && menu.classList.contains("open")) { show(false); button.focus(); } });

const list = document.getElementById("package-list");
const openTab = (tab) => list.querySelectorAll("[role=tab]").forEach((t) => {
  const on = t === tab;
  t.setAttribute("aria-selected", on);
  t.tabIndex = on ? 0 : -1;
  document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
});
list.addEventListener("click", (event) => { const tab = event.target.closest("[role=tab]"); if (tab) openTab(tab); });
list.addEventListener("keydown", (event) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step || !event.target.matches("[role=tab]")) return;
  const tabs = [...list.querySelectorAll("[role=tab]")];
  const next = tabs[(tabs.indexOf(event.target) + step + tabs.length) % tabs.length];
  openTab(next);
  next.focus();
});

// iPhones in Low Power Mode refuse to start any video. An animated picture still moves there, so it takes over.
const wash = document.getElementById("wash");
const swap = () => {
  if (!wash.isConnected) return;
  const picture = new Image(540, 524);
  picture.alt = wash.getAttribute("aria-label");
  picture.src = wash.dataset.animated;
  wash.replaceWith(picture);
};
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  new IntersectionObserver((seen, observer) => {
    if (!seen.some((s) => s.isIntersecting)) return;
    observer.disconnect();
    wash.muted = true;
    wash.play().catch(swap);
    setTimeout(() => { if (wash.paused) swap(); }, 2500);
  }, { rootMargin: "300px" }).observe(wash);
}
document.querySelectorAll(".arrows").forEach((box) => {
  const row = document.getElementById(box.dataset.row), arrows = box.children;
  box.addEventListener("click", (event) => {
    const arrow = event.target.closest("button");
    if (!arrow) return;
    const step = row.children[1].offsetLeft - row.children[0].offsetLeft;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollBy({ left: arrow.dataset.move * step * Math.max(1, Math.floor(row.clientWidth / step) - 1), behavior: smooth ? "smooth" : "auto" });
  });
  const update = () => { arrows[0].disabled = row.scrollLeft < 8; arrows[1].disabled = row.scrollLeft + row.clientWidth > row.scrollWidth - 8; };
  row.addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  update();
});

// On computers the button follows along, and steps aside while the first or last big booking button is on screen.
const bar = document.querySelector(".bar"), big = new Set();
const watcher = new IntersectionObserver((seen) => {
  seen.forEach((s) => big[s.isIntersecting ? "add" : "delete"](s.target));
  bar.classList.toggle("away", big.size > 0);
});
document.querySelectorAll(".hero .btn-book, .last .btn-book").forEach((b) => watcher.observe(b));
</script>
</body>
</html>
`;
