import { acceptInvite, getUser, handleAuthCallback, login, logout, recoverPassword, requestPasswordRecovery } from "@netlify/identity";
import { ADDONS, findPackage, PACKAGES } from "../lib/catalog.ts";
import { addDays, addMinutes, CLOSE, jobLength, OPEN, riversideNow } from "../lib/schedule.ts";
import { sampleData } from "./admin-sample.ts";

export type Booking = {
  id: string; status: "new" | "confirmed" | "done" | "canceled" | "expired"; package_id: string; addon_ids: string[]; price_cents: number;
  starts_at: string; name: string; phone: string; address: string; city: string; vehicle: string; notes: string;
  deposit_cents: number; deposit_paid: boolean; in_detailermade: boolean; job_minutes: number; break_minutes: number;
};
export type Overview = {
  settings: { deposits_on: boolean; deposit_cents: number; break_minutes: number; job_minutes: Record<string, number> }; stripeReady: boolean; bookings: Booking[];
  timeOff: { id: number; starts_at: string; ends_at: string }[];
  messages: { id: number; phone: string; body: string; created_at: string }[];
};
type Tab = "Bookings" | "Calendar" | "Messages" | "Settings";

const TABS: Tab[] = ["Bookings", "Calendar", "Messages", "Settings"];
// Sample data lives only in this browser tab. It lets people look around before logins are switched on.
const isDemo = location.hash === "#demo";
const app = document.getElementById("app")!;
let data: Overview;
let tab: Tab = "Bookings";
let person = "";
let draft = "";
let blockingDay = "";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (t: string) => `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3)} ${Number(t.slice(0, 2)) < 12 ? "AM" : "PM"}`;
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const phoneText = (p: string) => `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}`;
const when = (b: Booking) => `${dayName(b.starts_at.slice(0, 10))} at ${clock(b.starts_at.slice(11))}`;
const packageName = (b: Booking) => findPackage(b.package_id)?.name ?? b.package_id;
const addonNames = (b: Booking) => ADDONS.filter((a) => b.addon_ids.includes(a.id)).map((a) => a.name).join(", ");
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

/** Saves, then shows the saved state. In the demo, `local` stands in for the server. */
async function change(method: string, path: string, body: unknown, local: () => void) {
  try {
    await api(method, path, body);
    if (isDemo) local(); else data = await api("GET", "overview");
    draw();
    return true;
  } catch (error) {
    draw();
    toast((error as Error).message);
    return false;
  }
}

function draw() {
  const waiting = data.bookings.filter((b) => b.status === "new").length;
  app.innerHTML = `${isDemo ? '<p class="demo">Sample bookings, not real customers. Nothing you change here is saved.</p>' : ""}
    <header class="head"><a class="logo" href="/" aria-label="ReyisMobile site"></a>
      <nav class="tabs" aria-label="Admin">${TABS.map((t) =>
        `<button data-tab="${t}" ${t === tab ? 'aria-current="page"' : ""}>${t}${t === "Bookings" && waiting ? `<i>${waiting}</i>` : ""}</button>`).join("")}</nav>
      ${isDemo ? "" : '<button class="out" data-do="logout">Log out</button>'}</header>
    <div class="page">${{ Bookings: bookingsPage, Calendar: calendarPage, Messages: messagesPage, Settings: settingsPage }[tab]()}</div>`;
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
      <p><b>${packageName(b)}</b>, from $${b.price_cents / 100}${extras ? `<br>With ${esc(extras)}` : ""}</p>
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
    Confirm: `Hi ${first}, it's Rey with ReyisMobile. You're confirmed for ${when(b)}: ${packageName(b)} on your ${b.vehicle}. See you then!`,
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

function settingsPage() {
  const { deposits_on, deposit_cents, break_minutes, job_minutes } = data.settings;
  return `<h1>Settings</h1>
    <form class="set" data-form="deposit"><div class="row"><div><h2>Ask for a deposit</h2><p>${deposits_on ? "On. Customers pay it to hold their time." : "Off. Customers book without paying first."}</p></div>
      <label class="switch"><input type="checkbox" role="switch" data-do="deposits" aria-label="Ask for a deposit" ${deposits_on ? "checked" : ""} ${data.stripeReady ? "" : "disabled"}><span></span></label></div>
      <label class="money" for="amount">$<input id="amount" type="number" min="1" max="500" step="1" inputmode="numeric" value="${deposit_cents / 100}" aria-label="Deposit amount in dollars"></label>
      <button class="btn btn-main">Save amount</button>
      <p class="fine">${data.stripeReady ? "Deposits go to your Stripe account. Refunds are made in Stripe." : "The switch unlocks once Stripe is connected. You can set the amount now."}</p></form>
    <form class="set" data-form="times"><h2>How long jobs take</h2><p>The calendar uses these to work out what’s still open. Changes apply to new bookings.</p>
      ${PACKAGES.map((p) => `<label class="mins"><span>${p.name}</span><input type="number" name="${p.id}" min="15" max="660" step="5" inputmode="numeric" value="${jobLength(p.id, job_minutes)}"> min</label>`).join("")}
      <label class="mins top-line"><span><b>Break after every job</b></span><input type="number" name="break" min="0" max="240" step="5" inputmode="numeric" value="${break_minutes}"> min</label>
      <button class="btn btn-main">Save times</button><p class="fine">You can also change the break on any single booking.</p></form>`;
}

const saveSettings = (next: Overview["settings"], message: string) =>
  change("PUT", "settings", next, () => { data.settings = next; }).then((ok) => ok && toast(message));

function details(b: Booking) {
  return [b.name, phoneText(b.phone), `${b.address}, ${b.city}, CA`, b.vehicle, when(b), packageName(b), addonNames(b) && `Add-ons: ${addonNames(b)}`,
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
  if (target.dataset.form === "times") {
    const job_minutes = Object.fromEntries(PACKAGES.map((p) => [p.id, Number(form.get(p.id))]));
    await saveSettings({ ...data.settings, job_minutes, break_minutes: Number(form.get("break")) }, "Times saved.");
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
