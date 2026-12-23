import type { Config } from "@netlify/functions";
import { sendBookingAlerts } from "../../lib/booking-alerts.ts";

/** Catches any booking the Grok bot couldn't be told about right away. */
export default async () => {
  await sendBookingAlerts();
};

export const config: Config = { schedule: "*/10 * * * *" };
