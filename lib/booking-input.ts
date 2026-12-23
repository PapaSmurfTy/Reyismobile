import { CITIES } from "./catalog.ts";

export type BookingInput = {
  packageId: string; addonIds: string[]; date: string; time: string;
  name: string; phone: string; address: string; city: string; vehicle: string; notes: string;
};

/** Ten digits, or null when it isn't a US number. */
export function usPhone(raw: unknown): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) ? digits : null;
}

/** The booking page runs this too, so customers see a mistake right on the field. */
export function parseBooking(body: any): { ok: true; value: BookingInput } | { ok: false; error: string; field: string } {
  const text = (key: string, max: number) => String(body?.[key] ?? "").trim().slice(0, max);
  const fail = (field: string, error: string) => ({ ok: false as const, error, field });

  const packageId = text("packageId", 40);
  if (!packageId) return fail("package", "Pick a package.");
  const date = text("date", 10);
  const time = text("time", 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return fail("time", "Pick a day and time.");
  const name = text("name", 80);
  if (name.length < 2) return fail("name", "Enter your name.");
  const phone = usPhone(body?.phone);
  if (!phone) return fail("phone", "Enter a 10-digit phone number so Rey can text you.");
  const address = text("address", 160);
  if (address.length < 5) return fail("address", "Enter the street address where the car will be.");
  const city = text("city", 40);
  if (!CITIES.includes(city)) return fail("city", "Pick your city.");
  const vehicle = text("vehicle", 80);
  if (vehicle.length < 3) return fail("vehicle", "Enter your car’s year, make and model.");

  const addonIds = Array.isArray(body.addonIds) ? body.addonIds.slice(0, 50).map(String) : [];
  return { ok: true, value: { packageId, addonIds, date, time, name, phone, address, city, vehicle, notes: text("notes", 500) } };
}
