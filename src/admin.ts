import { acceptInvite, getUser, handleAuthCallback, login, logout, recoverPassword, requestPasswordRecovery } from "@netlify/identity";
import { addonPrice, CATEGORIES, escapeHtml as esc, isCurrent, onSale, shortDate, timeLabel, type Addon, type Banner, type Catalog, type Category, type Package } from "../lib/catalog.ts";
import { parseAddon, parseBanner, parsePackage } from "../lib/catalog-input.ts";
import { addDays, addMinutes, clock, CLOSE, OPEN, riversideNow, shortDay as dayName } from "../lib/schedule.ts";
import { keepSample, sampleData } from "./admin-sample.ts";

export type Booking = {
  id: string; status: "new" | "confirmed" | "done" | "canceled" | "expired"; package_name: string; addon_names: string[]; price_cents: number;
  starts_at: string; name: string; phone: string; address: string; city: string; vehicle: string; notes: string;
  deposit_cents: number; deposit_paid: boolean; in_detailermade: boolean; job_minutes: number; break_minutes: number;
};
export type Overview = Catalog & {
  banner: Banner;
  settings: { deposits_on: boolean; deposit_cents: number; break_minutes: number }; stripeReady: boolean; bookings: Booking[];
  timeOff: { id: number; starts_at: string; ends_at: string }[];
  messages: { id: number; phone: string; body: string; created_at: string }[];
};
type Tab = "Bookings" | "Calendar" | "Packages" | "Messages" | "Settings";

const TABS: Tab[] = ["Bookings", "Calendar", "Packages", "Messages", "Settings"];
// Sample data lives only in this browser tab. It lets people look around before logins are switched on.
const isDemo = location.hash === "#demo";
const app = document.getElementById("app")!;
let data: Overview;
let tab: Tab = "Bookings";
let person = "";
let draft = "";
let blockingDay = "";
/** The open editor, such as "packages/simple" or "addons/new". */
let editing = "";
/** Which list the Packages page shows. */
let section: Category | "addons" | "special" = "full";

const phoneText = (p: string) => `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}`;
const when = (b: Booking) => `${dayName(b.starts_at.slice(0, 10))} at ${clock(b.starts_at.slice(11))}`;
const addonNames = (b: Booking) => b.addon_names.join(", ");
const jobEnd = (b: Booking) => addMinutes(b.starts_at, b.job_minutes);
const freeAt = (b: Booking) => addMinutes(b.starts_at, b.job_minutes + b.break_minutes);
const span = (start: string, end: string) => `${clock(start.slice(11))} to ${clock(end.slice(11))}`;
const isLive = (b: Booking) => b.status === "new" || b.status === "confirmed";

function toast(message: string) {
  document.querySelector(".toast")?.remove();
  const el = Object.assign(document.createElement("p"), { className: "toast", textContent: message });
  el.setAttribute("role", "status");
  document.body.append(el);
  setTimeout(() => el.remove(), 4000);
}

async function api(method: string, path: string, body?: unknown) {
  if (isDemo) return {};
  const response = await fetch(`/api/admin/${path}`, {
    method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "That didn’t save. Try again.");
  return result;
}

/** Saves, then shows the saved state. In the demo, `local` stands in for the server. A failed save redraws, except in an open editor, where it would wipe what Rey typed. */
async function change(method: string, path: string, body: unknown, local: () => void, keepTyping = false) {
  try {
    await api(method, path, body);
    if (isDemo) { local(); keepSample(data); } else data = await api("GET", "overview");
    if (keepTyping) editing = "";
    draw();
    return true;
  } catch (error) {
    if (!keepTyping) draw();
    toast((error as Error).message);
    return false;
  }
}

function draw() {
  const waiting = data.bookings.filter((b) => b.status === "new").length;
  app.innerHTML = `${isDemo ? '<p class="demo">Sample data, not real customers. Changes last until you close this tab.</p>' : ""}
    <header class="head"><a class="logo" href="/" aria-label="ReyisMobile site"></a>
      <nav class="tabs" aria-label="Admin">${TABS.map((t) =>
        `<button data-tab="${t}" ${t === tab ? 'aria-current="page"' : ""}>${t}${t === "Bookings" && waiting ? `<i>${waiting}</i>` : ""}</button>`).join("")}</nav>
      ${isDemo ? "" : '<button class="out" data-do="logout">Log out</button>'}</header>
    <div class="page">${{ Bookings: bookingsPage, Calendar: calendarPage, Packages: packagesPage, Messages: messagesPage, Settings: settingsPage }[tab]()}</div>`;
}

function bookingCard(b: Booking) {
  const extras = addonNames(b);
  const deposit = b.deposit_paid ? `<p><b>$${b.deposit_cents / 100} deposit paid</b></p>` : "";
  const buttons = {
    new: '<button class="btn btn-main" data-status="confirmed">Accept</button>',
    confirmed: '<button class="btn btn-main" data-status="done">Mark done</button>',
    done: "", canceled: "", expired: "<p>Paid after the hold ran out. Text the customer.</p>",
  }[b.status];
  return `<article class="job" data-id="${b.id}">
    <div class="when">${dayName(b.starts_at.slice(0, 10))}<small>${span(b.starts_at, jobEnd(b))}</small></div>
    <div><h3>${esc(b.name)}</h3>
      <p><b>${esc(b.package_name)}</b>, from $${b.price_cents / 100}${extras ? `<br>With ${esc(extras)}` : ""}</p>
      <p>${esc(b.vehicle)}</p>
      <p><a href="https://maps.google.com/?q=${encodeURIComponent(`${b.address}, ${b.city}, CA`)}" target="_blank" rel="noopener">${esc(b.address)}, ${esc(b.city)}</a></p>
      <p><a href="tel:+1${b.phone}">${phoneText(b.phone)}</a></p>${deposit}
      ${b.notes ? `<p class="note">${esc(b.notes)}</p>` : ""}
      ${isLive(b) ? `<label class="break">Break after <input type="number" data-break min="0" max="240" step="5" inputmode="numeric" value="${b.break_minutes}"> minutes. Next open time is <b>${clock(freeAt(b).slice(11))}</b>.</label>` : ""}</div>
    <div class="side">${buttons}
      <button class="btn btn-soft" data-do="text">Text ${esc(b.name.split(" ")[0])}</button>
      ${isLive(b) ? `<button class="btn btn-soft" data-do="copy">Copy for DetailerMade</button>
      <label class="tick"><input type="checkbox" data-do="added" ${b.in_detailermade ? "checked" : ""}>In DetailerMade</label>
      <button class="link" data-status="canceled">Cancel booking</button>` : ""}</div>
  </article>`;
}

function bookingsPage() {
  const soonest = [...data.bookings].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const group = (title: string, list: Booking[]) => (list.length ? `<section class="group"><h2>${title}</h2>${list.map(bookingCard).join("")}</section>` : "");
  const waiting = soonest.filter((b) => b.status === "new" || b.status === "expired");
  const past = soonest.filter((b) => b.status === "done" || b.status === "canceled").reverse();
  return `<h1>Bookings</h1>
    ${data.bookings.length ? "" : '<p class="empty">No bookings yet. New ones from the website show up here.</p>'}
    ${group("Waiting for you", waiting)}${group("Coming up", soonest.filter((b) => b.status === "confirmed"))}${group("Done and canceled", past)}`;
}

function calendarPage() {
  const today = riversideNow().slice(0, 10);
  const row = (day: string) => {
    const jobs = data.bookings.filter((b) => isLive(b) && b.starts_at.startsWith(day)).map((b) => ({
      at: b.starts_at, html: `<button class="slot job-on" data-tab="Bookings"><b>${span(b.starts_at, jobEnd(b))}</b> ${esc(b.name)}${b.break_minutes ? `, then ${b.break_minutes} min break` : ""}</button>` }));
    const blocks = data.timeOff.filter((o) => o.starts_at.startsWith(day)).map((o) => ({
      at: o.starts_at, html: `<span class="slot off"><b>${o.starts_at.endsWith(OPEN) && o.ends_at.endsWith(CLOSE) ? "Blocked all day" : `Blocked ${span(o.starts_at, o.ends_at)}`}</b> <button class="link" data-unblock="${o.id}">Open it back up</button></span>` }));
    const items = [...jobs, ...blocks].sort((a, b) => a.at.localeCompare(b.at)).map((i) => i.html).join("");
    const form = `<form class="block" data-form="block"><label class="f">From<input type="time" name="from" value="${OPEN}" required></label>
      <label class="f">To<input type="time" name="to" value="${CLOSE}" required></label><button class="btn btn-main">Block</button></form>`;
    return `<div class="day"><b>${dayName(day)}</b><div>${items || '<span class="free">Open all day</span>'}${day === blockingDay ? form : ""}</div>
      ${day === blockingDay ? "" : `<button class="link" data-block="${day}">Block time</button>`}</div>`;
  };
  return `<h1>Calendar</h1><p>Block days off, and the jobs you already have in DetailerMade, so nobody books over them.</p>
    ${Array.from({ length: 30 }, (_, i) => row(addDays(today, i))).join("")}`;
}

const people = () => {
  const seen = new Map<string, Booking>();
  for (const b of [...data.bookings].sort((a, c) => c.starts_at.localeCompare(a.starts_at))) if (!seen.has(b.phone)) seen.set(b.phone, b);
  return [...seen.values()];
};

function quickTexts(b: Booking) {
  const first = b.name.split(" ")[0];
  return {
    Confirm: `Hi ${first}, it's Rey with ReyisMobile. You're confirmed for ${when(b)}: ${b.package_name} on your ${b.vehicle}. See you then!`,
    "On my way": `Hi ${first}, it's Rey. I'm on my way to you now.`,
    "All done": `Hi ${first}, your ${b.vehicle} is all done and ready for you to look over.`,
  } as Record<string, string>;
}

function messagesPage() {
  const list = people();
  if (!list.length) return '<h1>Messages</h1><p class="empty">Clients show up here after they book.</p>';
  const chosen = list.find((b) => b.phone === person) ?? list[0];
  person = chosen.phone;
  const sent = data.messages.filter((m) => m.phone === person).sort((a, b) => a.created_at.localeCompare(b.created_at));
  return `<h1>Messages</h1><div class="chat">
    <div class="people">${list.map((b) => `<button data-person="${b.phone}" aria-current="${b.phone === person}"><b>${esc(b.name)}</b>${esc(b.vehicle)}</button>`).join("")}</div>
    <section class="thread"><h2>${esc(chosen.name)}</h2><p>${phoneText(chosen.phone)}</p>
      <div class="msgs">${sent.map((m) => `<p>${esc(m.body)}<small>${new Date(m.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</small></p>`).join("")}</div>
      <div class="quick-texts">${Object.keys(quickTexts(chosen)).map((k) => `<button class="btn btn-soft" data-quick="${k}">${k}</button>`).join("")}</div>
      <textarea aria-label="Message" placeholder="Write a message">${esc(draft)}</textarea>
      <button class="btn btn-main" data-do="send">Open in my texts</button>
      <p class="fine">This opens your phone’s texting app with the message ready to send, and keeps a copy here. Replies come to your phone.</p></section></div>`;
}

const tag = (text: string, cls = "") => `<i class="tag ${cls}">${esc(text)}</i>`;
const field = (label: string, name: string, value: string | number, attrs = "", cls = "") =>
  `<label class="f ${cls}">${label}<input name="${name}" value="${esc(String(value))}" ${attrs}></label>`;
const area = (label: string, name: string, value: string) => `<label class="f wide">${label}<textarea name="${name}" maxlength="300">${esc(value)}</textarea></label>`;
const check = (label: string, name: string, on: boolean) => `<label class="tick"><input type="checkbox" name="${name}" ${on ? "checked" : ""}>${label}</label>`;
const WHOLE = 'type="number" min="1" max="10000" step="1" inputmode="numeric"';
const MINUTES = 'type="number" step="5" inputmode="numeric"';

function editor(table: "packages" | "addons", id: string, fields: string, hidden: boolean) {
  return `<form class="set edit" data-form="item" data-table="${table}" data-id="${id}"><div class="fields">${fields}</div>
    ${check("Show it on the website", "shown", !hidden)}
    <div class="edit-end"><button class="btn btn-main">Save</button><button type="button" class="btn btn-soft" data-edit="">Close without saving</button>
      ${id ? `<button type="button" class="link" data-remove="${table}/${id}">Delete</button>` : ""}</div></form>`;
}

function packageEditor(p?: Package) {
  const category = p?.category ?? (section as Category);
  return editor("packages", p?.id ?? "", `<input type="hidden" name="category" value="${category}">
    ${field("Name", "name", p?.name ?? "", 'required maxlength="50"', "wide")}
    ${field("Price ($)", "price", p?.price ?? "", `${WHOLE} required`)}
    ${field("Best for", "best_for", p?.best_for ?? "", 'maxlength="120"')}
    ${field("Shortest time (minutes)", "min_minutes", p?.min_minutes ?? 60, `${MINUTES} min="15" max="660" required`)}
    ${field("Longest time (minutes)", "minutes", p?.minutes ?? 90, `${MINUTES} min="15" max="660" required`)}
    <p class="fine wide">Customers see both times. The calendar sets aside the longest one.</p>
    ${category === "interior" ? "" : area("What’s done outside", "outside", p?.outside ?? "")}${category === "exterior" ? "" : area("What’s done inside", "inside", p?.inside ?? "")}${area("Protection", "protection", p?.protection ?? "")}
    <h3 class="wide">Make it stand out</h3>
    <div class="wide">${check("Best seller", "best_seller", p?.best_seller ?? false)}</div>
    ${field("Promotion label (optional)", "promo", p?.promo ?? "", 'maxlength="30" placeholder="New Year special"', "wide")}
    ${field("Special price ($, optional)", "sale_price", p?.sale_price ?? "", WHOLE)}
    ${field("Last day of the special price", "sale_ends", p?.sale_ends ?? "", 'type="date"')}`, p?.hidden ?? false);
}

function addonEditor(a?: Addon) {
  return editor("addons", a?.id ?? "", `
    ${field("Name", "name", a?.name ?? "", 'required maxlength="50"', "wide")}
    ${field("Price ($)", "price", a?.price ?? "", `${WHOLE} required`)}
    ${field("Highest price ($, if it varies)", "price_max", a?.price_max ?? "", WHOLE)}
    ${field("Time it adds (minutes)", "minutes", a?.minutes ?? 0, `${MINUTES} min="0" max="480" required`)}`, a?.hidden ?? false);
}

function itemRow(table: "packages" | "addons", item: Package | Addon, at: number, count: number, line: string, tags: string) {
  const path = `${table}/${item.id}`;
  return `<div class="item ${item.hidden ? "is-hidden" : ""}"><div><h3>${esc(item.name)}${tags}${item.hidden ? tag("Hidden") : ""}</h3><p>${line}</p></div>
    <div class="item-do"><button class="arrow" data-move="-1" data-path="${path}" aria-label="Move ${esc(item.name)} up" ${at ? "" : "disabled"}>↑</button>
      <button class="arrow" data-move="1" data-path="${path}" aria-label="Move ${esc(item.name)} down" ${at < count - 1 ? "" : "disabled"}>↓</button>
      <button class="btn btn-soft" data-edit="${path}" aria-label="Edit ${esc(item.name)}">Edit</button></div></div>`;
}

function packagesPage() {
  const sections = [...CATEGORIES, { id: "addons" as const, name: "Add-ons" }, { id: "special" as const, name: "Special" }];
  const body = section === "addons" ? addonsSection() : section === "special" ? specialSection() : packageSection(section);
  return `<h1>Packages</h1><p>What you save here shows on your website and booking calendar. Jobs already booked keep their price and time.</p>
    <nav class="pkg-tabs" aria-label="Kinds of packages">${sections.map((x) =>
      `<button data-section="${x.id}" ${x.id === section ? 'aria-current="true"' : ""}>${x.name}</button>`).join("")}</nav>${body}`;
}

function itemList<T extends { id: string }>(table: string, items: T[], row: (x: T, i: number) => string, edit: (x?: T) => string, add: string) {
  return items.map((x, i) => (editing === `${table}/${x.id}` ? edit(x) : row(x, i))).join("")
    + (editing === `${table}/new` ? edit() : `<button class="btn btn-main add" data-edit="${table}/new">${add}</button>`);
}

const CHECK_TIMES = '<p class="hint">The times marked “Check the time” are our guesses. Open each one, set your own minutes and save.</p>';

function packageSection(category: Category) {
  const today = riversideNow().slice(0, 10);
  const packages = data.packages.filter((p) => p.category === category);
  const kind = category === "full" ? "full detail" : category;
  const on = category === "full" || data.sections[category];
  const row = (p: Package, i: number) => {
    const sale = p.sale_price === null ? "" : onSale(p, today) ? `, special $${p.sale_price}${p.sale_ends ? ` through ${shortDate(p.sale_ends)}` : ""}` : ", special ended";
    const tags = (p.best_seller ? tag("Best seller", "top") : "") + (p.promo ? tag(p.promo, "promo") : "") + (p.time_is_guess ? tag("Check the time", "warn") : "");
    return itemRow("packages", p, i, packages.length, `$${p.price}${sale} · ${timeLabel(p)}`, tags);
  };
  return `${category === "full" ? "" : `<div class="set show-set"><div class="row"><div><h2>Show ${kind} packages</h2><p>${on ? "On. Customers can see and book them." : "Off. They’re hidden from your website, and saved here."}</p></div>
      <label class="switch"><input type="checkbox" role="switch" data-show="${category}" aria-label="Show ${kind} packages" ${on ? "checked" : ""}><span></span></label></div></div>`}
    ${packages.some((p) => p.time_is_guess) ? CHECK_TIMES : ""}
    ${itemList("packages", packages, row, packageEditor, `Add ${category === "full" ? "a" : "an"} ${kind} package`)}`;
}

function addonsSection() {
  const { addons } = data;
  const row = (a: Addon, i: number) =>
    itemRow("addons", a, i, addons.length, `${addonPrice(a)} · ${a.minutes ? `adds ${a.minutes} min` : "adds no time"}`, a.time_is_guess ? tag("Check the time", "warn") : "");
  return `${addons.some((a) => a.time_is_guess) ? CHECK_TIMES : ""}${itemList("addons", addons, row, addonEditor, "Add an add-on")}`;
}

function specialSection() {
  const { banner } = data;
  const status = !banner.text ? "Nothing showing. Type a line to turn it on." : isCurrent(banner.ends, riversideNow().slice(0, 10)) ? "Showing now." : "Ended, so it’s not showing.";
  return `<form class="set" data-form="banner"><h2>Special at the top of your site</h2><p>${status}</p>
      <div class="fields">${field("What it says", "text", banner.text, 'maxlength="120" placeholder="New Year special: Essentials Detail for $179"', "wide")}
      ${field("Last day (optional)", "ends", banner.ends ?? "", 'type="date"')}</div><button class="btn btn-main">Save special</button></form>`;
}

/** The demo's stand-in for the database. */
function saveLocally(table: "packages" | "addons", id: string, value: object) {
  const items = data[table] as { id: string }[];
  const at = items.findIndex((x) => x.id === id);
  if (at < 0) items.push({ id: `new-${Date.now()}`, ...value }); else items[at] = { id, ...value };
}

function settingsPage() {
  const { deposits_on, deposit_cents, break_minutes } = data.settings;
  return `<h1>Settings</h1>
    <form class="set" data-form="deposit"><div class="row"><div><h2>Ask for a deposit</h2><p>${deposits_on ? "On. Customers pay it to hold their time." : "Off. Customers book without paying first."}</p></div>
      <label class="switch"><input type="checkbox" role="switch" data-do="deposits" aria-label="Ask for a deposit" ${deposits_on ? "checked" : ""} ${data.stripeReady ? "" : "disabled"}><span></span></label></div>
      <label class="money" for="amount">$<input id="amount" type="number" min="1" max="500" step="1" inputmode="numeric" value="${deposit_cents / 100}" aria-label="Deposit amount in dollars"></label>
      <button class="btn btn-main">Save amount</button>
      <p class="fine">${data.stripeReady ? "Deposits go to your Stripe account. Refunds are made in Stripe." : "The switch unlocks once Stripe is connected. You can set the amount now."}</p></form>
    <form class="set" data-form="times"><h2>Break between jobs</h2><p>Added after every new booking. You can change it on any single booking too.</p>
      <label class="mins"><span><b>Break after every job</b></span><input type="number" name="break" min="0" max="240" step="5" inputmode="numeric" value="${break_minutes}"> min</label>
      <button class="btn btn-main">Save break</button><p class="fine">How long each job takes is set under Packages.</p></form>`;
}

const saveSettings = (next: Overview["settings"], message: string) =>
  change("PUT", "settings", next, () => { data.settings = next; }).then((ok) => ok && toast(message));

function details(b: Booking) {
  return [b.name, phoneText(b.phone), `${b.address}, ${b.city}, CA`, b.vehicle, when(b), b.package_name, addonNames(b) && `Add-ons: ${addonNames(b)}`,
    b.deposit_paid && `Deposit paid: $${b.deposit_cents / 100}`, b.notes && `Notes: ${b.notes}`].filter(Boolean).join("\n");
}

app.addEventListener("click", async (event) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>("button, input");
  if (!target || !data) return;
  const d = target.dataset;
  const booking = data.bookings.find((b) => b.id === target.closest<HTMLElement>(".job")?.dataset.id);

  if (d.tab) { tab = d.tab as Tab; draw(); scrollTo(0, 0); }
  if (d.person) { person = d.person; draft = ""; draw(); }
  if (d.quick) { draft = quickTexts(people().find((b) => b.phone === person)!)[d.quick]; draw(); }
  if (d.do === "logout") { await logout(); location.reload(); }

  if (booking && d.status) {
    if (d.status === "canceled" && !d.sure) {
      d.sure = "1";
      target.textContent = "Tap again to cancel";
      return toast("Canceling opens the time back up. It doesn’t text them or refund a deposit.");
    }
    const status = d.status as Booking["status"];
    const ok = await change("PATCH", `bookings/${booking.id}`, { status }, () => { booking.status = status; });
    if (ok && status === "confirmed") {
      tab = "Messages"; person = booking.phone; draft = quickTexts(booking).Confirm; draw();
      toast("Accepted. Send them the confirmation.");
    }
  }
  if (booking && d.do === "text") { tab = "Messages"; person = booking.phone; draft = ""; draw(); }
  if (booking && d.do === "copy") {
    await navigator.clipboard.writeText(details(booking)).then(() => toast("Copied. Paste it into DetailerMade."), () => toast("Copying is blocked in this browser."));
  }
  if (booking && d.do === "added") {
    const added = (target as HTMLInputElement).checked;
    await change("PATCH", `bookings/${booking.id}`, { in_detailermade: added }, () => { booking.in_detailermade = added; });
  }
  if (d.section) { section = d.section as typeof section; editing = ""; draw(); }
  if (d.show) {
    const sections = { ...data.sections, [d.show]: (target as HTMLInputElement).checked };
    const ok = await change("PUT", "sections", sections, () => { data.sections = sections; });
    if (ok) toast(`${d.show === "interior" ? "Interior" : "Exterior"} packages are ${(sections as Record<string, boolean>)[d.show] ? "on" : "off"}.`);
  }
  if (d.edit !== undefined) {
    editing = d.edit;
    draw();
    app.querySelector<HTMLInputElement>(".edit [name=name]")?.focus();
  }
  if (d.move) {
    const by = Number(d.move);
    const [table, id] = d.path!.split("/") as ["packages" | "addons", string];
    await change("PATCH", d.path!, { move: by }, () => {
      const items = data[table] as { id: string; category?: string }[];
      const from = items.findIndex((x) => x.id === id);
      let to = from + by;
      while (items[to] && items[to].category !== items[from].category) to += by;
      if (items[to]) [items[from], items[to]] = [items[to], items[from]];
    });
  }
  if (d.remove) {
    if (!d.sure) {
      d.sure = "1";
      target.textContent = "Tap again to delete";
      return toast("Deleting can’t be undone. To take it down for now, untick “Show it on the website”.");
    }
    const [table, id] = d.remove.split("/") as ["packages" | "addons", string];
    const ok = await change("DELETE", d.remove, undefined, () => { data[table] = (data[table] as any[]).filter((x) => x.id !== id); }, true);
    if (ok) toast("Deleted.");
  }
  if (d.block) { blockingDay = d.block; draw(); }
  if (d.unblock) {
    const id = Number(d.unblock);
    await change("DELETE", `time-off/${id}`, undefined, () => { data.timeOff = data.timeOff.filter((o) => o.id !== id); });
  }
  if (d.do === "send") {
    const body = app.querySelector("textarea")!.value.trim();
    if (!body) return toast("Write a message first.");
    const client = people().find((b) => b.phone === person)!;
    if (isDemo) toast("This is the sample, so no text was opened.");
    else location.href = `sms:+1${person}?&body=${encodeURIComponent(body)}`;
    draft = "";
    await change("POST", "messages", { phone: person, booking_id: client.id, body },
      () => { data.messages.push({ id: Date.now(), phone: person, body, created_at: new Date().toISOString() }); });
  }
  if (d.do === "deposits") {
    const on = (target as HTMLInputElement).checked;
    await saveSettings({ ...data.settings, deposits_on: on }, on ? "Deposits are on." : "Deposits are off.");
  }
});

app.addEventListener("input", (event) => {
  if (event.target instanceof HTMLTextAreaElement) draft = event.target.value;
});

app.addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement;
  const booking = data?.bookings.find((b) => b.id === input.closest<HTMLElement>(".job")?.dataset.id);
  if (!booking || !("break" in input.dataset)) return;
  const minutes = Number(input.value);
  const ok = await change("PATCH", `bookings/${booking.id}`, { break_minutes: minutes }, () => { booking.break_minutes = minutes; });
  if (ok) toast(`Saved. You’re open again at ${clock(addMinutes(booking.starts_at, booking.job_minutes + minutes).slice(11))}.`);
});

app.addEventListener("submit", async (event) => {
  event.preventDefault();
  const target = event.target as HTMLFormElement;
  const form = new FormData(target);
  if (target.dataset.form === "block") {
    const block = { starts_at: `${blockingDay}T${form.get("from")}`, ends_at: `${blockingDay}T${form.get("to")}` };
    if (block.ends_at <= block.starts_at) return toast("The end time has to be after the start time.");
    blockingDay = "";
    await change("POST", "time-off", block, () => { data.timeOff.push({ id: Date.now(), ...block }); });
  }
  if (target.dataset.form === "item") {
    const table = target.dataset.table as "packages" | "addons";
    const id = target.dataset.id!;
    const raw: Record<string, unknown> = { ...Object.fromEntries(form), best_seller: form.has("best_seller"), hidden: !form.has("shown") };
    for (const key of ["price", "price_max", "sale_price", "minutes", "min_minutes"]) if (key in raw) raw[key] = raw[key] === "" ? null : Number(raw[key]);
    const parsed = table === "packages" ? parsePackage(raw) : parseAddon(raw);
    if (!parsed.ok) return toast(parsed.error);
    const ok = await change(id ? "PUT" : "POST", id ? `${table}/${id}` : table, parsed.value, () => saveLocally(table, id, parsed.value), true);
    if (ok) toast("Saved. Your website updates within a minute.");
    return;
  }
  if (target.dataset.form === "banner") {
    const parsed = parseBanner(Object.fromEntries(form));
    if (!parsed.ok) return toast(parsed.error);
    if (await change("PUT", "banner", parsed.value, () => { data.banner = parsed.value; }, true)) toast("Special saved.");
    return;
  }
  if (target.dataset.form === "times") {
    await saveSettings({ ...data.settings, break_minutes: Number(form.get("break")) }, "Break saved.");
  }
  if (target.dataset.form !== "deposit") return;
  const amount = Number(app.querySelector<HTMLInputElement>("#amount")!.value);
  if (!Number.isInteger(amount) || amount < 1 || amount > 500) return toast("Pick a whole dollar amount from $1 to $500.");
  await saveSettings({ ...data.settings, deposit_cents: amount * 100 }, `Deposit set to $${amount}.`);
});

function authForm(title: string, fields: string, button: string, onSubmit: (form: FormData) => Promise<unknown>, extra = "") {
  app.innerHTML = `<form class="login"><span class="logo"></span><h1>${title}</h1>${fields}<div role="alert"></div><button class="btn btn-main">${button}</button>${extra}</form>`;
  const form = app.querySelector("form")!;
  form.onsubmit = async (event) => {
    event.preventDefault();
    try {
      await onSubmit(new FormData(form));
      await start();
    } catch (error) {
      form.querySelector("[role=alert]")!.innerHTML = `<p class="err">${esc((error as Error).message)}</p>`;
    }
  };
}

const passwordField = (label: string, autocomplete: string) =>
  `<label class="f">${label}<input name="password" type="password" required minlength="8" autocomplete="${autocomplete}"></label>`;

function showLogin() {
  authForm("Rey’s admin", `<label class="f">Email<input name="email" type="email" required autocomplete="username"></label>${passwordField("Password", "current-password")}`,
    "Log in", (form) => login(String(form.get("email")), String(form.get("password"))), '<button type="button" class="link">Forgot password</button>');
  app.querySelector<HTMLButtonElement>(".link")!.onclick = async () => {
    const email = app.querySelector<HTMLInputElement>("[name=email]")!.value;
    if (!email) return toast("Type your email first.");
    await requestPasswordRecovery(email).then(() => toast("Check your email for a reset link."), () => toast("Wait 15 minutes, then try again."));
  };
}

async function start() {
  if (isDemo) { data = sampleData(); return draw(); }
  if (!(await getUser())) return showLogin();
  try {
    data = await api("GET", "overview");
    draw();
  } catch (error) {
    app.innerHTML = `<div class="login"><h1>Can’t open the admin</h1><p>${esc((error as Error).message)}</p><button class="btn btn-main">Log out</button></div>`;
    app.querySelector("button")!.onclick = async () => { await logout(); location.reload(); };
  }
}

async function open() {
  const recovery = new URLSearchParams(location.hash.slice(1)).get("recovery_token");
  if (recovery) {
    history.replaceState(null, "", location.pathname);
    return authForm("Pick a new password", passwordField("New password", "new-password"), "Save password", (form) => recoverPassword(recovery, String(form.get("password"))));
  }
  const callback = isDemo ? null : await handleAuthCallback().catch(() => null);
  if (callback?.type === "invite" && callback.token) {
    const token = callback.token;
    return authForm("Welcome. Pick a password.", passwordField("Password", "new-password"), "Open my admin", (form) => acceptInvite(token, String(form.get("password"))));
  }
  return start();
}

void open();
