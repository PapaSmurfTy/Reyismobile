import type { Booking, Overview } from "./admin.ts";
import { STARTING_CATALOG, type Banner, type Catalog } from "../lib/catalog.ts";
import { addDays, riversideNow } from "../lib/schedule.ts";

type Sample = Catalog & { banner: Banner };
const KEY = "sample-catalog-2";

/** Package edits in the #demo view last until the tab closes. */
export function keepSample({ packages, addons, sections, banner }: Sample) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ packages, addons, sections, banner })); } catch { /* storage is blocked */ }
}
export function sampleCatalog(): Sample {
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) return JSON.parse(saved);
  } catch { /* storage is blocked */ }
  return structuredClone({ ...STARTING_CATALOG, banner: { text: "", ends: null } });
}

/** Made-up bookings with 555 numbers for the #demo view. */
export function sampleData(): Overview {
  const today = riversideNow().slice(0, 10);
  const job = (id: string, days: number, time: string, over: Partial<Booking>): Booking => ({
    id, status: "new", package_name: "Essentials Detail", addon_names: [], price_cents: 19900, starts_at: `${addDays(today, days)}T${time}`,
    name: "", phone: "", address: "100 Sample St", city: "Riverside", vehicle: "", notes: "", deposit_cents: 0, deposit_paid: false, in_detailermade: false, job_minutes: 120, break_minutes: 0, ...over,
  });
  return {
    ...sampleCatalog(),
    settings: { deposits_on: false, deposit_cents: 2500, break_minutes: 0 }, stripeReady: true,
    bookings: [
      job("1", 2, "11:00", { name: "Sample Customer A", phone: "9515550101", vehicle: "2021 Toyota Camry", notes: "Dog hair in the back seat." }),
      job("2", 3, "08:30", { name: "Sample Customer B", phone: "9515550102", vehicle: "2019 Ford F-150", package_name: "Deep Clean Detail", job_minutes: 270, price_cents: 44800, addon_names: ["Headlight restoration"], city: "Corona" }),
      job("3", 1, "14:00", { name: "Sample Customer C", phone: "9515550103", vehicle: "2023 Tesla Model Y", status: "confirmed", break_minutes: 30, in_detailermade: true, deposit_cents: 2500, deposit_paid: true, city: "Eastvale" }),
      job("4", -3, "08:30", { name: "Sample Customer D", phone: "9515550104", vehicle: "2017 Honda Accord", status: "done", package_name: "Simple Detail", job_minutes: 90, price_cents: 13900 }),
    ],
    timeOff: [{ id: 1, starts_at: `${addDays(today, 4)}T13:00`, ends_at: `${addDays(today, 4)}T15:30` }],
    messages: [{ id: 1, phone: "9515550103", body: "Hi, it's Rey. You're confirmed for tomorrow.", created_at: new Date(Date.now() - 7_200_000).toISOString() }],
  };
}
