import { parseContact } from "../lib/booking-input.ts";
import { CITIES, escapeHtml as esc } from "../lib/catalog.ts";
import type { Contact } from "../lib/booking-input.ts";
import type { Plan } from "../lib/plans.ts";
import { clearFieldError, contactFields, isLiveView, LIVE_VIEW_NOTE, showFieldError } from "./contact-form.ts";

type Offer = Plan & { terms: string };
type Mine = { status: "started" | "trialing" | "active" | "past_due" | "canceled"; ending: boolean; plan_name: string; price: number; next_charge_at: string | null; first: string };
const TEXT_REY = "sms:+17143415326";
const root = document.getElementById("join")!;
const params = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });
const message = (title: string, text: string, button = `<a class="btn btn-main" href="${TEXT_REY}">Text Rey</a>`) => {
  root.innerHTML = `<div class="card done"><h1>${title}</h1><p>${text}</p>${button}</div>`;
};
const setError = (text: string) => { $("#error").innerHTML = text ? `<p class="err">${esc(text)}</p>` : ""; };

async function ask(method: string, path: string, body?: unknown) {
  const response = await fetch(`/api/membership${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "That didn’t go through. Try again, or text Rey.");
  return result;
}

/** With an invite, Rey already picked the plan and the day of the first charge. */
function showOffers(plans: Offer[], invite?: Pick<Contact, "name" | "phone">) {
  let plan = plans.find((p) => p.id === params.get("plan")) ?? plans[0];
  root.innerHTML = `<h1>${invite ? `Your VIP plan, ${esc(invite.name.split(" ")[0])}` : "Join VIP"}</h1><p>${invite ? "Rey set this up for you. Check it, then add your card." : "A detail every two weeks, billed automatically. Cancel online any time."}</p>
    ${params.has("canceled") ? '<p class="err" role="status">You haven’t joined yet, and nothing was charged. Pick up where you left off.</p>' : ""}
    <form novalidate>
      <fieldset class="card"><legend><h2>1. Your plan</h2></legend><div>${plans.map((p) =>
        `<label class="choice"><input type="radio" name="planId" value="${esc(p.id)}" ${p === plan ? "checked" : ""}><span><span><b>${esc(p.name)}</b><small>${esc(p.about)}</small></span><strong>$${p.price}<i>/mo</i></strong></span></label>`).join("")}</div></fieldset>
      <fieldset class="card"><legend><h2>2. You and your car</h2></legend><div class="fields">${contactFields(CITIES)}</div>
        <label class="trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label></fieldset>
      <div class="card"><h2>3. The terms</h2><label class="tick agree"><input type="checkbox" name="agreed"><span id="terms"></span></label>
        <div id="error" role="alert"></div><button class="btn btn-book submit"></button>
        <p class="fine">Your card goes in on a secure page run by our payment company. Rey never sees the number. <a href="/privacy/">Privacy</a></p></div>
    </form>`;
  const draw = () => {
    $("#terms").textContent = plan.terms;
    $(".submit").textContent = `Join ${plan.name}`;
  };
  draw();
  if (invite) {
    $<HTMLInputElement>("[name=name]").value = invite.name;
    $<HTMLInputElement>("[name=phone]").value = invite.phone;
  }
  root.addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    if (input.name !== "planId") return;
    plan = plans.find((p) => p.id === input.value)!;
    // New terms need a new yes.
    $<HTMLInputElement>("[name=agreed]").checked = false;
    draw();
  });
  $("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    root.querySelectorAll<HTMLElement>("[aria-invalid]").forEach(clearFieldError);
    setError("");
    const form = Object.fromEntries(new FormData(event.target as HTMLFormElement));
    const contact = parseContact(form);
    if (!contact.ok) return showFieldError($(`[name="${contact.field}"]`), contact.error);
    if (!form.agreed) return showFieldError($("[name=agreed]"), "Tick the box to agree to the monthly charge.");
    if (isLiveView) return setError(LIVE_VIEW_NOTE);
    const button = $<HTMLButtonElement>(".submit");
    button.disabled = true;
    try {
      const { url } = await ask("POST", "", { ...form, agreed: plan.terms, invite: invite && params.get("invite") });
      if (url) location.href = url;
    } catch (error) {
      setError((error as Error).message);
    } finally {
      button.disabled = false;
    }
  });
}

function showMine(mine: Mine, token: string) {
  const next = mine.next_charge_at ? longDate(mine.next_charge_at) : "";
  const live = mine.status !== "canceled" && mine.status !== "started";
  if (!live) {
    return mine.status === "canceled" ? message("Your plan has ended.", `You won’t be charged again for ${esc(mine.plan_name)}.`, '<a class="btn btn-book" href="/join/">See the plans</a>')
      : message("Almost there.", "Your card hasn’t been saved yet. If you just finished, give it a minute and refresh this page.");
  }
  const line = mine.ending ? `Canceled. You won’t be charged again${next ? `, and your plan runs through ${next}` : ""}.`
    : mine.status === "past_due" ? "Your last payment didn’t go through. Text Rey to update your card."
    : next ? `Your next charge is $${mine.price} on ${next}.` : `$${mine.price} a month.`;
  root.innerHTML = `<div class="card done">${params.has("joined") && !mine.ending ? `<h1>You’re in, ${esc(mine.first)}.</h1><p><b>${esc(mine.plan_name)}</b> is active. ${line}</p>
      <a class="btn btn-main" href="${TEXT_REY}?&body=${encodeURIComponent(`Hi Rey, it's ${mine.first}. I just joined ${mine.plan_name}. When can you do my first detail?`)}">Text Rey to set my first detail</a><p class="fine">Save this page. It’s your private link to see or cancel your plan.</p>`
    : `<h1>${esc(mine.plan_name)}</h1><p>${line}</p>`}
    ${mine.ending ? "" : '<button class="btn btn-soft" id="cancel">Cancel my plan</button>'}<div id="error" role="alert"></div></div>`;
  root.querySelector<HTMLButtonElement>("#cancel")?.addEventListener("click", async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    if (!button.dataset.sure) {
      button.dataset.sure = "1";
      button.textContent = "Tap again to cancel for good";
      return;
    }
    button.disabled = true;
    try {
      showMine(await ask("DELETE", `/${token}`), token);
    } catch (error) {
      setError((error as Error).message);
      button.disabled = false;
    }
  });
}

/** Right after paying, the provider's confirmation can take a few seconds to reach us. */
async function loadMine(token: string, tries = params.has("joined") ? 6 : 1): Promise<void> {
  const mine: Mine = await ask("GET", `/${token}`);
  if (mine.status === "started" && tries > 1) {
    await new Promise((done) => setTimeout(done, 2000));
    return loadMine(token, tries - 1);
  }
  showMine(mine, token);
}

async function start() {
  const token = params.get("member");
  try {
    if (token) return await loadMine(token);
    const invite = params.get("invite");
    const { plans, invite: client } = await ask("GET", invite ? `?invite=${encodeURIComponent(invite)}` : "");
    if (plans.length) showOffers(plans, client); else message("Join by text.", "Text Rey the plan you want, and you’ll get set up.");
  } catch (error) {
    message("That didn’t load.", esc((error as Error).message));
  }
}
void start();
