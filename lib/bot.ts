import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { clock, shortDay } from "./schedule.ts";

/** What Rey's Grok bot gets about one booking. */
export type BotBooking = {
  id: string; package_name: string; addon_names: string[]; price_cents: number; paid_cents: number; starts_at: string; job_minutes: number;
  name: string; phone: string; address: string; city: string; vehicle: string; notes: string;
};

const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US")}`;
/** Instagram refuses messages over 1,000 bytes. */
const INSTAGRAM_BYTES = 1000;
const fit = (text: string) => {
  if (Buffer.byteLength(text) <= INSTAGRAM_BYTES) return text;
  const letters = [...text];
  while (Buffer.byteLength(`${letters.join("")}…`) > INSTAGRAM_BYTES) letters.pop();
  return `${letters.join("")}…`;
};

/** "message" is ready to send as it is, so the bot never has to write or work anything out. */
export function forBot(b: BotBooking) {
  const [date, time] = b.starts_at.split("T");
  const phone = `(${b.phone.slice(0, 3)}) ${b.phone.slice(3, 6)}-${b.phone.slice(6)}`;
  const line = (text: string) => text.replace(/\s+/g, " ").trim();
  const message = fit([
    "New booking on your site",
    `${shortDay(date)} at ${clock(time)}`,
    `${b.package_name}, ${dollars(b.price_cents)} total`,
    b.addon_names.length && `Add-ons: ${b.addon_names.join(", ")}`,
    b.paid_cents > 0 && `Paid online: ${dollars(b.paid_cents)}`,
    `Car: ${line(b.vehicle)}`,
    `${line(b.name)}, ${phone}`,
    `${line(b.address)}, ${b.city}`,
    b.notes && `Note: ${line(b.notes)}`,
  ].filter(Boolean).join("\n"));
  return {
    id: b.id, message, date, time, minutes: b.job_minutes, package: b.package_name, addons: b.addon_names,
    price: b.price_cents / 100, paid_online: b.paid_cents / 100,
    customer: { name: b.name, phone: b.phone, address: b.address, city: b.city }, vehicle: b.vehicle, notes: b.notes,
  };
}

/** For trying the connection before a real booking exists. */
export const SAMPLE: BotBooking = {
  id: "00000000-0000-0000-0000-000000000000", package_name: "Essentials Detail", addon_names: ["Headlight restoration"], price_cents: 29800, paid_cents: 0,
  starts_at: "2027-01-05T09:00", job_minutes: 150, name: "TEST, not a real customer", phone: "9515550142", address: "1 Test St", city: "Riverside",
  vehicle: "2021 Toyota Camry", notes: "This is only a test.",
};

const digest = (text: string) => createHash("sha256").update(text).digest();
export function keyMatches(header: string | null, key: string | undefined): boolean {
  return Boolean(key && key.length >= 32 && timingSafeEqual(digest(header ?? ""), digest(`Bearer ${key}`)));
}

/**
 * Wakes the Grok bot with a booking. True means Grok accepted it.
 * A Grok Bot routine gives a plain key. A Grok automation gives a signing secret that starts with whsec_.
 */
export async function tellBot(booking: BotBooking, url: string, secret: string): Promise<boolean> {
  const body = JSON.stringify({ event: "booking.created", booking: forBot(booking) });
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (secret.startsWith("whsec_")) {
    const stamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${booking.id}.${stamp}.${body}`).digest("base64");
    Object.assign(headers, { "webhook-id": booking.id, "webhook-timestamp": stamp, "webhook-signature": `v1,${signature}` });
  } else headers.Authorization = `Bearer ${secret}`;
  try {
    const response = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!response.ok) console.error("Grok bot answered", response.status);
    return response.ok;
  } catch (error) {
    console.error("Grok bot didn’t answer", (error as Error).name);
    return false;
  }
}
