import { tellBot } from "./bot.ts";
import { bookingsToTell, markTold } from "./store.ts";

/** Tells the Grok bot about every booking it hasn't been told about yet. Whatever fails is tried again on the next run. */
export async function sendBookingAlerts() {
  const url = process.env.GROK_BOT_URL;
  const secret = process.env.GROK_BOT_SECRET;
  if (!url || !secret) return;
  for (const booking of await bookingsToTell()) {
    if (await tellBot(booking, url, secret)) await markTold(booking.id);
  }
}

/** An alert problem must never make a saved booking look failed. */
export const alertSafely = () => sendBookingAlerts().catch((error) => console.error("Booking alert failed", (error as Error).message));
