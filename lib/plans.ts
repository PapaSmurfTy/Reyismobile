import { usPhone } from "./booking-input.ts";
import { addDays } from "./schedule.ts";

/** A monthly VIP plan. free_days is how long after joining the first charge happens. */
export type Plan = { id: string; name: string; price: number; about: string; free_days: number; hidden: boolean };
export type ProviderName = "stripe" | "whop";
/** What customers pay when they book. */
export type Charge = "nothing" | "deposit" | "full";
export const PROVIDERS: Record<ProviderName, string> = { stripe: "Stripe", whop: "Whop" };

export const STARTING_PLANS: Plan[] = [
  { id: "vip-clean", name: "VIP Clean", price: 149, about: "A Simple Detail every 2 weeks, plus priority booking.", free_days: 14, hidden: false },
  { id: "vip-protect", name: "VIP Protect", price: 249, about: "An Essentials Detail every 2 weeks, 15% off add-ons, and first pick of times.", free_days: 14, hidden: false },
];

/** What a booking costs up front. */
export const dueNow = (charge: Charge, depositCents: number, totalDollars: number) =>
  charge === "full" ? totalDollars * 100 : charge === "deposit" ? Math.min(depositCents, totalDollars * 100) : 0;

/** Stripe bills on the same day each month. Whop only counts days. */
export const cycle = (provider: ProviderName) => (provider === "whop" ? "every 30 days" : "every month");

export const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** How far ahead Rey can start a client's billing. It also catches a mistyped year. */
export const START_DAYS_AHEAD = 90;
export type InviteInput = { plan_id: string; name: string; phone: string; starts_on: string };

/** The plan with its first charge moved to the day Rey picked. A day that has passed means today. */
export const startingOn = (plan: Plan, startsOn: string, today: string): Plan =>
  ({ ...plan, free_days: Math.max(0, Math.round((Date.parse(startsOn) - Date.parse(today)) / 86_400_000)) });

/** The exact words a customer agrees to. They're saved with the membership as the record of consent. */
export function consentText(plan: Plan, provider: ProviderName, today: string): string {
  const first = plan.free_days ? `$0 today. My card is charged $${plan.price} on ${longDate(addDays(today, plan.free_days))}` : `My card is charged $${plan.price} today`;
  return `${first}, then $${plan.price} ${cycle(provider)} automatically until I cancel. I can cancel online any time before the next charge.`;
}

export function parsePlan(body: any): { ok: true; value: Omit<Plan, "id"> } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  const name = String(body?.name ?? "").trim().slice(0, 50);
  const about = String(body?.about ?? "").trim().slice(0, 200);
  const { price, free_days } = body ?? {};
  if (name.length < 2) return fail("Give the plan a name.");
  if (!Number.isInteger(price) || price < 1 || price > 5000) return fail("Pick a monthly price from $1 to $5,000, in whole dollars.");
  if (!Number.isInteger(free_days) || free_days < 0 || free_days > 31) return fail("Pick 0 to 31 days before the first charge.");
  return { ok: true, value: { name, about, price, free_days, hidden: body.hidden === true } };
}

const realDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

export function parseInvite(body: any, today: string): { ok: true; value: InviteInput } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  const name = String(body?.name ?? "").trim().slice(0, 80);
  const phone = usPhone(body?.phone);
  const plan_id = String(body?.plan_id ?? "");
  const starts_on = String(body?.starts_on ?? "");
  if (name.length < 2) return fail("Enter the client’s name.");
  if (!phone) return fail("Enter a 10-digit phone number.");
  if (!plan_id) return fail("Pick a plan.");
  if (!realDate(starts_on)) return fail("Pick the day billing starts.");
  if (starts_on < today || starts_on > addDays(today, START_DAYS_AHEAD)) return fail(`Pick a day from today to ${longDate(addDays(today, START_DAYS_AHEAD))}.`);
  return { ok: true, value: { plan_id, name, phone, starts_on } };
}
