import { ADDONS, addonPrice, CITIES, findPackage, PACKAGES } from "../lib/catalog.ts";
import type { Day } from "../lib/schedule.ts";

type Availability = { depositCents: number; days: Day[] };
const TEXT_REY = "sms:+17143415326";
const root = document.getElementById("booking")!;
const params = new URLSearchParams(location.search);
const state = {
  pkg: findPackage(params.get("package")) ?? PACKAGES[1],
  addons: new Set<string>(), date: "", time: "", month: "", data: null as Availability | null,
};

const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
const clock = (t: string) => `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3)} ${Number(t.slice(0, 2)) < 12 ? "AM" : "PM"}`;
const longDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

const choice = (type: string, name: string, value: string, checked: boolean, inner: string) =>
  `<label class="choice"><input type="${type}" name="${name}" value="${value}" ${checked ? "checked" : ""}><span>${inner}</span></label>`;

function layout() {
  root.innerHTML = `
    <h1>Book a detail</h1>
    <p>Rey comes to you, 7 days a week.</p>
    ${params.has("canceled") ? '<p class="err" role="status">Your deposit wasn’t paid, so nothing is booked yet. Pick a time to try again.</p>' : ""}
    <form novalidate>
      <fieldset class="card"><legend><h2>1. Your package</h2></legend>
        ${PACKAGES.map((p) => choice("radio", "package", p.id, p === state.pkg,
          `<span><b>${p.name}</b><small>${p.bestFor}. ${p.time}.</small></span><strong>$${p.price}</strong>`)).join("")}
        <details style="margin-top:18px"><summary>Add something extra</summary>
          <div class="pills">${ADDONS.map((a) => choice("checkbox", "addon", a.id, false, `${a.name}<b>${addonPrice(a)}</b>`)).join("")}</div>
        </details>
      </fieldset>
      <fieldset class="card"><legend><h2>2. Day and time</h2></legend><div id="when"><p>Loading open times…</p></div></fieldset>
      <fieldset class="card"><legend><h2>3. You and your car</h2></legend>
        <div class="fields">
          <label class="f">Name<input name="name" autocomplete="name"></label>
          <label class="f">Cell phone<input name="phone" type="tel" autocomplete="tel" inputmode="tel"></label>
          <label class="f">Street address<input name="address" autocomplete="street-address"></label>
          <label class="f">City<select name="city">${CITIES.map((c) => `<option>${c}</option>`).join("")}</select></label>
          <label class="f wide">Car (year, make and model)<input name="vehicle"></label>
          <label class="f wide">Anything Rey should know? (optional)<textarea name="notes" maxlength="500" placeholder="Pet hair, stains, gate code"></textarea></label>
        </div>
        <label class="trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
      </fieldset>
      <div class="card"><div id="summary"></div>
        <div id="error" role="alert"></div>
        <button class="btn btn-main submit">Request this time</button>
        <p class="fine">By booking, you agree Rey can text you about this appointment. <a href="/privacy/">Privacy</a></p>
      </div>
    </form>`;
  root.addEventListener("change", onChange);
  $("form").addEventListener("submit", submit);
}

function onChange(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.name === "addon") {
    if (input.checked) state.addons.add(input.value); else state.addons.delete(input.value);
    drawSummary();
  }
  if (input.name === "package") {
    state.pkg = findPackage(input.value)!;
    void loadTimes();
  }
}

function drawWhen() {
  const days = state.data!.days;
  const months = [...new Set(days.map((d) => d.date.slice(0, 7)))];
  const free = (d?: Day) => Boolean(d?.slots.some((s) => s.open));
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
    ${chosen ? `<p style="margin-top:20px;font-weight:700">${longDay(chosen.date)}</p><div class="times">${chosen.slots.map((s) =>
      `<button type="button" data-time="${s.time}" aria-pressed="${s.time === state.time}" ${s.open ? "" : "disabled"}>${clock(s.time)}</button>`).join("")}</div>` : ""}`;
  $("#when").onclick = (event) => {
    const { month, date, time } = (event.target as HTMLElement).closest("button")?.dataset ?? {};
    if (month) state.month = month;
    if (date) { state.date = date; state.time = ""; }
    if (time) state.time = time;
    if (month || date || time) { drawWhen(); drawSummary(); showError(""); }
  };
}

function drawSummary() {
  const extras = ADDONS.filter((a) => state.addons.has(a.id));
  const total = extras.reduce((sum, a) => sum + a.price, state.pkg.price);
  const deposit = state.data?.depositCents ?? 0;
  const row = (a: string, b: string, cls = "") => `<div class="sum ${cls}"><span>${a}</span><span>${b}</span></div>`;
  $("#summary").innerHTML = `
    ${row(state.pkg.name, `$${state.pkg.price}`)}
    ${extras.map((a) => row(a.name, addonPrice(a))).join("")}
    ${state.time ? row("When", `${longDay(state.date)}, ${clock(state.time)}`) : ""}
    ${row(extras.some((a) => a.priceMax) ? "Starts at" : "Total", `$${total}`, "total")}
    ${deposit ? row("Deposit due now", dollars(deposit)) + `<p class="fine">Your deposit goes toward the total. You pay the rest after the job.</p>`
      : `<p class="fine">You pay after the job. The price can change with size, condition, pet hair and stains, and Rey tells you before starting.</p>`}`;
  $(".submit").textContent = deposit ? `Pay ${dollars(deposit)} deposit` : "Request this time";
}

const showError = (message: string) => { $("#error").innerHTML = message ? '<p class="err"></p>' : ""; if (message) $("#error p").textContent = message; };

async function loadTimes() {
  try {
    const response = await fetch(`/api/availability?package=${state.pkg.id}`);
    if (!response.ok) throw new Error(String(response.status));
    state.data = await response.json();
  } catch {
    $("#when").innerHTML = `<p>Open times didn’t load. <a href="${TEXT_REY}">Text Rey</a> to book, or refresh the page.</p>`;
    return;
  }
  const slot = state.data!.days.find((d) => d.date === state.date)?.slots.find((s) => s.time === state.time);
  if (!slot?.open) state.time = "";
  drawWhen();
  drawSummary();
}

/** Netlify emails this form to Rey. The booking is already saved, so a failure here never blocks the customer. */
async function alertRey(b: { name: string; phone: string; address: string; city: string; vehicle: string; notes: string; date: string; time: string }) {
  const body = new URLSearchParams({
    "form-name": "new-booking", when: `${longDay(b.date)}, ${clock(b.time)}`, package: state.pkg.name,
    addons: ADDONS.filter((a) => state.addons.has(a.id)).map((a) => a.name).join(", "),
    name: b.name, phone: b.phone, address: `${b.address}, ${b.city}`, vehicle: b.vehicle, notes: b.notes,
  });
  await fetch("/book/", { method: "POST", body, signal: AbortSignal.timeout(4000) }).catch(() => {});
}

async function submit(event: Event) {
  event.preventDefault();
  const form = new FormData(event.target as HTMLFormElement);
  if (!state.time) return showError("Pick a day and time first.");
  const field = (name: string) => String(form.get(name) ?? "");
  const booking = {
    packageId: state.pkg.id, addonIds: [...state.addons], date: state.date, time: state.time,
    name: field("name"), phone: field("phone"), address: field("address"), city: field("city"),
    vehicle: field("vehicle"), notes: field("notes"), website: field("website"),
  };
  const button = $<HTMLButtonElement>(".submit");
  button.disabled = true;
  showError("");
  try {
    const response = await fetch("/api/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(booking) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      showError(result.error ?? "That didn’t go through. Try again, or text Rey to book.");
      if (response.status === 409) await loadTimes();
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
  const text = encodeURIComponent(`Hi Rey, it's ${name}. I just requested a ${state.pkg.name} on ${when}.`);
  root.innerHTML = `<div class="card done"><h1>Request sent.</h1><p>Your ${state.pkg.name} is held for <b>${when}</b>. Rey will text you to confirm.</p>
    <a class="btn btn-main" href="${TEXT_REY}?&body=${text}">Text Rey now</a></div>`;
  scrollTo(0, 0);
}

if (params.has("paid")) {
  root.innerHTML = `<div class="card done"><h1>Deposit paid.</h1><p>Your time is held. Rey will text you to confirm.</p><a class="btn btn-main" href="${TEXT_REY}">Text Rey</a></div>`;
} else {
  layout();
  drawSummary();
  void loadTimes();
}
