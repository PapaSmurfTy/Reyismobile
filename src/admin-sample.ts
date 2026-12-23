import type { Booking, Overview } from "./admin.ts";
import { addDays, riversideNow } from "../lib/schedule.ts";

/** Made-up bookings with 555 numbers for the #demo view. */
export function sampleData(): Overview {
  const today = riversideNow().slice(0, 10);
  const job = (id: string, days: number, time: string, over: Partial<Booking>): Booking => ({
    id, status: "new", package_id: "essentials", addon_ids: [], price_cents: 19900, starts_at: `${addDays(today, days)}T${time}`,
    name: "", phone: "", address: "100 Sample St", city: "Riverside", vehicle: "", notes: "", deposit_cents: 0, deposit_paid: false, in_detailermade: false, job_minutes: 120, break_minutes: 0, ...over,
  });
  return {
    settings: { deposits_on: false, deposit_cents: 2500, break_minutes: 0, job_minutes: {} }, stripeReady: true,
    bookings: [
      job("1", 2, "11:00", { name: "Sample Customer A", phone: "9515550101", vehicle: "2021 Toyota Camry", notes: "Dog hair in the back seat." }),
      job("2", 3, "08:30", { name: "Sample Customer B", phone: "9515550102", vehicle: "2019 Ford F-150", package_id: "deep-clean", job_minutes: 240, price_cents: 44800, addon_ids: ["headlights"], city: "Corona" }),
      job("3", 1, "14:00", { name: "Sample Customer C", phone: "9515550103", vehicle: "2023 Tesla Model Y", status: "confirmed", break_minutes: 30, in_detailermade: true, deposit_cents: 2500, deposit_paid: true, city: "Eastvale" }),
      job("4", -3, "08:30", { name: "Sample Customer D", phone: "9515550104", vehicle: "2017 Honda Accord", status: "done", package_id: "simple", job_minutes: 90, price_cents: 13900 }),
    ],
    timeOff: [{ id: 1, starts_at: `${addDays(today, 4)}T13:00`, ends_at: `${addDays(today, 4)}T15:30` }],
    messages: [{ id: 1, phone: "9515550103", body: "Hi, it's Rey. You're confirmed for tomorrow.", created_at: new Date(Date.now() - 7_200_000).toISOString() }],
  };
}
