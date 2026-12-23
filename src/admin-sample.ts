import type { Booking, Overview } from "./admin.ts";
import { STARTING_CATALOG, type Banner, type Catalog } from "../lib/catalog.ts";
import { STARTING_PLANS } from "../lib/plans.ts";
import { addDays, riversideNow } from "../lib/schedule.ts";

type Sample = Catalog & Pick<Overview, "banner" | "plans" | "accounts" | "settings">;
const KEY = "sample-3";

/** Package edits in the #demo view last until the tab closes. */
export function keepSample({ packages, addons, sections, banner, plans, accounts, settings }: Sample) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ packages, addons, sections, banner, plans, accounts, settings })); } catch { /* storage is blocked */ }
}
export function sampleCatalog(): Sample {
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) return JSON.parse(saved);
  } catch { /* storage is blocked */ }
  return structuredClone({
    ...STARTING_CATALOG, banner: { text: "", ends: null }, plans: STARTING_PLANS,
    accounts: [{ provider: "stripe", key_end: "demo", live: false, account_name: "" }],
    settings: { charge: "nothing", payment_provider: "stripe", deposit_cents: 2500, break_minutes: 0 },
  } as Sample);
}

/** Made-up bookings with 555 numbers for the #demo view. */
export function sampleData(): Overview {
  const today = riversideNow().slice(0, 10);
  const job = (id: string, days: number, time: string, over: Partial<Booking>): Booking => ({
    id, status: "confirmed", package_name: "Essentials Detail", addon_names: [], price_cents: 19900, starts_at: `${addDays(today, days)}T${time}`,
    name: "", phone: "", address: "100 Sample St", city: "Riverside", vehicle: "", notes: "", paid_cents: 0, in_detailermade: false, job_minutes: 120, break_minutes: 0, ...over,
  });
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const member = (id: string, days: number, over: Partial<Overview["members"][number]>): Overview["members"][number] => ({
    id, token: id, status: "active", ending: false, plan_name: "VIP Clean", price: 149, name: "", phone: "", address: "100 Sample St", city: "Riverside",
    vehicle: "", provider: "stripe", subscription_id: id, next_charge_at: ago(-days), ...over,
  });
  return {
    ...sampleCatalog(),
    invites: [{ id: "i1", plan_id: "vip-clean", plan_name: "VIP Clean", price: 149, name: "Sample Client E", phone: "9515550113", starts_on: addDays(today, 14) }],
    members: [
      member("m1", 9, { name: "Sample Member A", phone: "9515550111", vehicle: "2022 BMW X5", plan_name: "VIP Protect", price: 249, status: "trialing" }),
      member("m2", 21, { name: "Sample Member B", phone: "9515550112", vehicle: "2020 Lexus RX", city: "Corona" }),
    ],
    payments: [
      { id: "p1", provider: "stripe", cents: 14900, paid_at: ago(9), name: "Sample Member B", what: "VIP Clean" },
      { id: "p2", provider: "stripe", cents: 2500, paid_at: ago(1), name: "Sample Customer C", what: "Essentials Detail" },
    ].reverse() as Overview["payments"],
    bookings: [
      job("1", 2, "11:00", { name: "Sample Customer A", phone: "9515550101", vehicle: "2021 Toyota Camry", notes: "Dog hair in the back seat." }),
      job("2", 3, "08:30", { name: "Sample Customer B", phone: "9515550102", vehicle: "2019 Ford F-150", package_name: "Deep Clean Detail", job_minutes: 270, price_cents: 44800, addon_names: ["Headlight restoration"], city: "Corona" }),
      job("3", 1, "14:00", { name: "Sample Customer C", phone: "9515550103", vehicle: "2023 Tesla Model Y", status: "confirmed", break_minutes: 30, in_detailermade: true, paid_cents: 2500, city: "Eastvale" }),
      job("4", -3, "08:30", { name: "Sample Customer D", phone: "9515550104", vehicle: "2017 Honda Accord", status: "done", package_name: "Simple Detail", job_minutes: 90, price_cents: 13900 }),
    ],
    timeOff: [{ id: 1, starts_at: `${addDays(today, 4)}T13:00`, ends_at: `${addDays(today, 4)}T15:30` }],
    messages: [{ id: 1, phone: "9515550103", body: "Hi, it's Rey. You're confirmed for tomorrow.", created_at: new Date(Date.now() - 7_200_000).toISOString() }],
  };
}
