import { addonPrice, CATEGORIES, CITIES, escapeHtml as esc, isCurrent, priceHtml, priceNow, savingText, timeLabel, totalMinutes, type Banner, type Catalog, type Package } from "../lib/catalog.ts";
import { parseBooking } from "../lib/booking-input.ts";
import { clearFieldError, contactFields, isLiveView, LIVE_VIEW_NOTE, showFieldError } from "./contact-form.ts";
import type { Charge } from "../lib/plans.ts";
import { clock, CLOSE, OPEN, riversideNow, shortDay, type Day } from "../lib/schedule.ts";

type Availability = { charge: Charge; dueNowCents: number; days: Day[] };
const TEXT_REY = "sms:+17143415326";
const root = document.getElementById("booking")!;
const params = new URLSearchParams(location.search);
const state = {
  pkg: null as unknown as Package,
  addons: new Set<string>(), date: "", time: "", month: "", data: null as Availability | null,
};

const today = riversideNow().slice(0, 10);
let catalog: Catalog & { banner?: Banner };

const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
const longDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

const choice = (type: string, name: string, value: string, checked: boolean, inner: string) =>
  `<label class="choice"><input type="${type}" name="${name}" value="${value}" ${checked ? "checked" : ""}><span>${inner}</span></label>`;

function layout() {
  const { banner } = catalog;
  root.innerHTML = `
    <h1>Book a detail</h1>
    ${banner?.text && isCurrent(banner.ends, today) ? `<p class="special">${esc(banner.text)}</p>` : ""}
    <p>Rey comes to you, 7 days a week. No account needed.</p>
    ${params.has("canceled") ? '<p class="err" role="status">The payment didn’t go through, so nothing is booked yet. Pick a time to try again.</p>' : ""}
    <form novalidate>
      <fieldset class="card"><legend><h2>1. Your package</h2></legend>
        <div id="packages"></div>
        ${catalog.addons.length ? `<details style="margin-top:18px"><summary>Add something extra</summary>
          <div class="pills">${catalog.addons.map((a) => choice("checkbox", "addon", a.id, false, `${esc(a.name)}<b>${addonPrice(a)}</b>`)).join("")}</div>
        </details>` : ""}
      </fieldset>
      <fieldset class="card"><legend><h2>2. Day and time</h2></legend><div id="when"><p>Loading open times…</p></div></fieldset>
      <fieldset class="card"><legend><h2>3. You and your car</h2></legend>
        <div class="fields">
          ${contactFields(CITIES)}
          <label class="f wide">Anything Rey should know? (optional)<textarea name="notes" maxlength="500" placeholder="Pet hair, stains, gate code"></textarea></label>
        </div>
        <label class="trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
      </fieldset>
      <div class="card"><div id="summary"></div>
        <div id="error" role="alert"></div>
        <button class="btn btn-book submit">Book my detail</button>
        <ul class="calm"><li>Your time is booked right away</li><li>You know the price before Rey starts</li></ul>
        <p class="fine">By booking, you agree Rey can text you about this appointment. <a href="/privacy/">Privacy</a></p>
      </div>
    </form>`;
  drawPackages();
  root.addEventListener("change", onChange);
  $("form").addEventListener("submit", submit);
}

const inCategory = (id: string) => catalog.packages.filter((p) => p.category === id);
const favorite = (list: Package[]) => list.find((p) => p.best_seller) ?? list[0];

function drawPackages() {
  const groups = CATEGORIES.filter((g) => inCategory(g.id).length);
  $("#packages").innerHTML = `
    ${groups.length > 1 ? `<div class="pkg-tabs" role="group" aria-label="Kinds of packages">${groups.map((g) =>
      `<button type="button" data-category="${g.id}" aria-pressed="${g.id === state.pkg.category}">${g.name}</button>`).join("")}</div>` : ""}
    ${inCategory(state.pkg.category).map((p) => choice("radio", "package", p.id, p === state.pkg,
      `<span><b>${esc(p.name)}${p.promo ? `<em>${esc(p.promo)}</em>` : ""}</b>${savingText(p, today) ? `<small class="save">${savingText(p, today)}</small>` : ""}<small>${p.best_for ? `${esc(p.best_for)}<br>` : ""}${timeLabel(p)}</small></span><strong>${priceHtml(p, today)}</strong>`)).join("")}`;
  $("#packages").onclick = (event) => {
    const category = (event.target as HTMLElement).closest("button")?.dataset.category;
    if (!category || category === state.pkg.category) return;
    // The new tab starts on its best seller, so the total never shows a package that's out of sight.
    state.pkg = favorite(inCategory(category));
    drawPackages();
    $(`[data-category="${category}"]`).focus();
    drawSummary();
    void loadTimes();
  };
}

const picked = () => catalog.addons.filter((a) => state.addons.has(a.id));
const jobMinutes = () => totalMinutes(state.pkg, picked());
const DAY_MINUTES = (Number(CLOSE.slice(0, 2)) - Number(OPEN.slice(0, 2))) * 60;

function onChange(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.name === "addon") {
    if (input.checked) state.addons.add(input.value); else state.addons.delete(input.value);
    drawSummary();
    void loadTimes();
  }
  if (input.name === "package") {
    state.pkg = catalog.packages.find((p) => p.id === input.value)!;
    drawSummary();
    void loadTimes();
  }
}

function drawWhen() {
  const days = state.data!.days;
  if (!days.some((d) => d.times.length)) {
    $("#when").innerHTML = `<p>${jobMinutes() > DAY_MINUTES ? "That’s more than fits in one day. Take something off, or" : "Nothing is open online right now, but you can"} <a href="${TEXT_REY}">text Rey</a>.</p>`;
    return;
  }
  const months = [...new Set(days.map((d) => d.date.slice(0, 7)))];
  const free = (d?: Day) => Boolean(d?.times.length);
  if (!months.includes(state.month)) state.month = (days.find(free) ?? days[0]).date.slice(0, 7);
  const first = new Date(`${state.month}-01T12:00:00Z`);
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const at = months.indexOf(state.month);
  const chosen = days.find((d) => d.date === state.date);
  $("#when").innerHTML = `
    <div class="month"><button type="button" data-month="${months[at - 1] ?? ""}" aria-label="Previous month" ${at ? "" : "disabled"}>‹</button>
      <b>${first.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}</b>
      <button type="button" data-month="${months[at + 1] ?? ""}" aria-label="Next month" ${months[at + 1] ? "" : "disabled"}>›</button></div>
    <div class="cal">${["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => `<span>${d}</span>`).join("")}
      ${Array.from({ length: count }, (_, i) => {
        const date = `${state.month}-${String(i + 1).padStart(2, "0")}`;
        return `<button type="button" data-date="${date}" aria-label="${longDay(date)}" aria-pressed="${date === state.date}"
          ${i ? "" : `style="grid-column-start:${first.getUTCDay() + 1}"`} ${free(days.find((d) => d.date === date)) ? "" : "disabled"}>${i + 1}</button>`;
      }).join("")}</div>
    ${chosen ? `<p style="margin-top:20px;font-weight:700">${longDay(chosen.date)}${chosen.times.length < 3 ? `, only ${chosen.times.length} ${chosen.times.length === 1 ? "time" : "times"} left` : ""}</p><div class="times">${chosen.times.map((t) =>
      `<button type="button" data-time="${t}" aria-pressed="${t === state.time}">${clock(t)}</button>`).join("")}</div>` : ""}`;
  $("#when").onclick = (event) => {
    const { month, date, time } = (event.target as HTMLElement).closest("button")?.dataset ?? {};
    if (month) state.month = month;
    if (date) { state.date = date; state.time = ""; }
    if (time) state.time = time;
    if (month || date || time) {
      drawWhen();
      drawSummary();
      showError("");
      // Redrawing drops keyboard focus, so put it back where it was.
      $(time ? `[data-time="${time}"]` : date ? `[data-date="${date}"]` : ".month button:enabled")?.focus({ preventScroll: true });
    }
  };
}

function drawSummary() {
  const extras = picked();
  const total = extras.reduce((sum, a) => sum + a.price, priceNow(state.pkg, today));
  const due = state.data?.dueNowCents ?? 0;
  const full = state.data?.charge === "full";
  const row = (a: string, b: string, cls = "") => `<div class="sum ${cls}"><span>${a}</span><span>${b}</span></div>`;
  $("#summary").innerHTML = `
    ${row(esc(state.pkg.name), priceHtml(state.pkg, today))}
    ${extras.map((a) => row(esc(a.name), addonPrice(a))).join("")}
    ${extras.length ? row("Time set aside", timeLabel({ min_minutes: jobMinutes(), minutes: jobMinutes() })) : ""}
    ${state.time ? row("When", `${shortDay(state.date)} at ${clock(state.time)}`) : ""}
    ${row(extras.some((a) => a.price_max) ? "Starts at" : "Total", `$${total}`, "total")}
    ${savingText(state.pkg, today) ? `<p class="save">You save $${state.pkg.price - priceNow(state.pkg, today)} on this booking.</p>` : ""}
    ${due ? (full ? "" : row("Deposit due now", dollars(due))) + `<p class="fine">${full
      ? "You pay by card on the next page. If size, condition, pet hair or stains change the price, Rey tells you before starting."
      : "Your deposit goes toward the total. You pay the rest after the job."}</p>`
      : `<p class="fine">You pay after the job. The price can change with size, condition, pet hair and stains, and Rey tells you before starting.</p>`}`;
  const at = state.time ? `${shortDay(state.date)} at ${clock(state.time)}` : "";
  $(".submit").textContent = !due ? `Book ${at || "my detail"}` : full ? `Pay ${dollars(due)} and book` : `Hold ${at || "my time"} for ${dollars(due)}`;
}

const showError = (message: string) => { $("#error").innerHTML = message ? '<p class="err"></p>' : ""; if (message) $("#error p").textContent = message; };

async function loadTimes() {
  const wanted = () => `package=${encodeURIComponent(state.pkg.id)}&addons=${encodeURIComponent(picked().map((a) => a.id).join(","))}`;
  const asked = wanted();
  try {
    const response = await fetch(`/api/availability?${asked}`);
    if (!response.ok) throw new Error(String(response.status));
    const data = await response.json();
    if (asked !== wanted()) return;
    state.data = data;
  } catch {
    $("#when").innerHTML = `<p>Open times didn’t load. <a href="${TEXT_REY}">Text Rey</a> to book, or refresh the page.</p>`;
    return;
  }
  const times = state.data!.days.find((d) => d.date === state.date)?.times ?? [];
  if (state.time && !times.includes(state.time)) {
    showError(`${clock(state.time)} doesn’t fit anymore. Pick another time.`);
    state.time = "";
  }
  // Starting on the soonest open day saves everyone a step.
  if (!times.length) state.date = state.data!.days.find((d) => d.times.length)?.date ?? "";
  drawWhen();
  drawSummary();
}

/** Netlify emails this form to Rey. The booking is already saved, so a failure here never blocks the customer. */
async function alertRey(b: { name: string; phone: string; address: string; city: string; vehicle: string; notes: string; date: string; time: string }) {
  const body = new URLSearchParams({
    "form-name": "new-booking", when: `${longDay(b.date)}, ${clock(b.time)}`, package: state.pkg.name,
    addons: picked().map((a) => a.name).join(", "),
    name: b.name, phone: b.phone, address: `${b.address}, ${b.city}`, vehicle: b.vehicle, notes: b.notes,
  });
  // Not AbortSignal.timeout: iPhones before iOS 16 don't have it, and it would make a saved booking look failed.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 4000);
  await fetch("/book/", { method: "POST", body, signal: stop.signal }).catch(() => {});
  clearTimeout(timer);
}

async function submit(event: Event) {
  event.preventDefault();
  const form = new FormData(event.target as HTMLFormElement);
  root.querySelectorAll<HTMLElement>("[aria-invalid]").forEach(clearFieldError);
  if (!state.time) {
    showError("");
    $("#when .err")?.remove();
    const target = $(".times") ?? $("#when");
    target.insertAdjacentHTML("beforebegin", '<p class="err" role="alert">Pick a time to finish booking.</p>');
    target.previousElementSibling!.scrollIntoView({ block: "center" });
    target.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    return;
  }
  const field = (name: string) => String(form.get(name) ?? "");
  const booking = {
    packageId: state.pkg.id, addonIds: [...state.addons], date: state.date, time: state.time,
    name: field("name"), phone: field("phone"), address: field("address"), city: field("city"),
    vehicle: field("vehicle"), notes: field("notes"), website: field("website"),
  };
  const checked = parseBooking(booking);
  if (!checked.ok) {
    showError("");
    return showFieldError($(`[name="${checked.field}"]`), checked.error);
  }
  if (isLiveView) return showError(LIVE_VIEW_NOTE);
  const button = $<HTMLButtonElement>(".submit");
  button.disabled = true;
  showError("");
  try {
    const response = await fetch("/api/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(booking) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 409) await loadTimes();
      showError(result.error ?? "That didn’t go through. Try again, or text Rey to book.");
      return;
    }
    await alertRey(booking);
    if (result.checkoutUrl) { location.href = result.checkoutUrl; return; }
    showDone(`${longDay(booking.date)} at ${clock(booking.time)}`, booking.name);
  } catch {
    showError("You seem to be offline. Try again in a moment.");
  } finally {
    button.disabled = false;
  }
}

function showDone(when: string, name: string) {
  const text = encodeURIComponent(`Hi Rey, it's ${name}. I just booked a ${state.pkg.name} for ${when}.`);
  root.innerHTML = `<div class="card done"><h1>You’re booked.</h1><p>Your ${esc(state.pkg.name)} is set for <b>${when}</b>. Rey comes to you, so there’s nothing else to do.</p>
    <a class="btn btn-main" href="${TEXT_REY}?&body=${text}">Text Rey now</a></div>`;
  scrollTo(0, 0);
}

const RETURNED: Record<string, [string, string]> = {
  booked: ["You’re paid and booked.", "Your time is set, and Rey comes to you."],
  done: ["You’re paid up.", "Thanks. Rey can see your payment."],
  later: ["Not paid yet.", "Nothing was charged. Open Rey’s link again when you’re ready."],
  missing: ["That payment link isn’t working.", "Nothing was charged. Text Rey for a new one."],
};
const returned = RETURNED[params.has("paid") ? "booked" : params.get("pay") ?? ""];
if (returned) {
  root.innerHTML = `<div class="card done"><h1>${returned[0]}</h1><p>${returned[1]}</p><a class="btn btn-main" href="${TEXT_REY}">Text Rey</a></div>`;
} else {
  void start();
}

async function start() {
  try {
    const response = await fetch("/api/catalog");
    if (!response.ok) throw new Error(String(response.status));
    catalog = await response.json();
    const { packages } = catalog;
    const first = packages.find((p) => p.id === params.get("package")) ?? favorite(packages);
    if (!first) throw new Error("No packages are visible");
    state.pkg = first;
  } catch {
    root.innerHTML = `<h1>Book a detail</h1><p>Online booking isn’t loading right now. <a href="${TEXT_REY}">Text Rey</a> or call (714) 341-5326 to book.</p>`;
    return;
  }
  layout();
  drawSummary();
  void loadTimes();
}
