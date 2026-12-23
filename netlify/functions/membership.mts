import type { Config, Context } from "@netlify/functions";
import { parseContact } from "../../lib/booking-input.ts";
import { isUuid, json, problem, readJson } from "../../lib/http.ts";
import { consentText } from "../../lib/plans.ts";
import { providers } from "../../lib/payments.ts";
import { riversideNow } from "../../lib/schedule.ts";
import { activePayments, getConnection, getMember, getPlans, getSettings, markEnding, startMember } from "../../lib/store.ts";

const today = () => riversideNow().slice(0, 10);

/** What the join page needs. No plans means signing up online is off. */
async function listPlans() {
  const [plans, settings] = await Promise.all([getPlans(), getSettings()]);
  const provider = settings.payment_provider;
  if (!provider) return json({ plans: [] });
  return json({ plans: plans.filter((p) => !p.hidden).map((p) => ({ ...p, terms: consentText(p, provider, today()) })) });
}

async function join(req: Request) {
  const body = await readJson(req);
  if (body?.website) return json({ url: null });
  const contact = parseContact(body);
  if (!contact.ok) return problem(contact.error, 400);
  const plan = (await getPlans()).find((p) => p.id === body.planId && !p.hidden);
  if (!plan) return problem("That plan isn’t offered anymore. Refresh the page to see the current ones.", 409);
  const active = await activePayments();
  if (!active) return problem("Joining online isn’t open right now. Text Rey to join.", 409);
  const terms = consentText(plan, active.name, today());
  // The customer agreed to the exact words on their screen, so a change since then needs a fresh yes.
  if (body.agreed !== terms) return problem("The plan just changed. Refresh the page and check the terms again.", 409);

  const member = await startMember({ plan, ...contact.value, consent: terms, provider: active.name });
  const origin = new URL(req.url).origin;
  try {
    const url = await active.provider.subscribe(active.connection, {
      price: plan.price, freeDays: plan.free_days, title: `ReyisMobile ${plan.name}`, tags: { kind: "member", member_id: member.id },
      successUrl: `${origin}/join/?member=${member.token}&joined=1`, cancelUrl: `${origin}/join/?plan=${encodeURIComponent(plan.id)}&canceled=1`,
    });
    return json({ url });
  } catch (error) {
    console.error("Plan signup failed", (error as Error).message);
    return problem("The card page didn’t open. Try again, or text Rey to join.", 502);
  }
}

/** A member's private link works like a password, so it only ever shows and cancels their own plan. */
async function ownPlan(req: Request, token: string) {
  const member = isUuid(token) ? await getMember("token", token) : null;
  if (!member) return problem("We couldn’t find that plan. Text Rey for your link.", 404);
  if (req.method === "DELETE") {
    if (!member.subscription_id || member.status === "canceled") return problem("This plan isn’t active.", 409);
    const connection = await getConnection(member.provider);
    if (!connection) return problem("Online canceling is down right now. Text Rey and it’ll be canceled for you.", 503);
    try {
      if (!member.ending) await providers[member.provider].cancel(connection, member.subscription_id);
    } catch (error) {
      console.error("Plan cancel failed", (error as Error).message);
      return problem("That didn’t go through. Try again, or text Rey to cancel.", 502);
    }
    await markEnding(member.id);
    member.ending = true;
  }
  const { status, ending, plan_name, price, next_charge_at } = member;
  return json({ status, ending, plan_name, price, next_charge_at, first: member.name.split(" ")[0] });
}

export default async (req: Request, context: Context) => {
  const { token } = context.params;
  if (token) return req.method === "GET" || req.method === "DELETE" ? ownPlan(req, token) : problem("Not found.", 404);
  if (req.method === "GET") return listPlans();
  if (req.method === "POST") return join(req);
  return problem("Not found.", 404);
};

export const config: Config = {
  path: ["/api/membership", "/api/membership/:token"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 30 },
};
