import { CATEGORIES, type Addon, type Banner, type Package, type Sections } from "./catalog.ts";

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const text = (raw: unknown, max: number) => String(raw ?? "").trim().slice(0, max);
const whole = (n: unknown, min: number, max: number): n is number => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

export function parsePackage(body: any): Parsed<Omit<Package, "id">> {
  const name = text(body?.name, 50);
  if (!name) return fail("Give the package a name.");
  const category = CATEGORIES.find((c) => c.id === body.category)?.id;
  if (!category) return fail("Pick full detail, interior or exterior.");
  if (!whole(body.price, 1, 10000)) return fail("Enter the price in whole dollars.");
  if (!whole(body.minutes, 15, 660)) return fail("The time has to be from 15 minutes to 11 hours.");
  if (!whole(body.min_minutes, 15, body.minutes)) return fail("The shortest time can't be longer than the longest.");
  const sale_price = body.sale_price ?? null;
  if (sale_price !== null && (!whole(sale_price, 1, 10000) || sale_price >= body.price)) return fail("The special price has to be lower than the regular price.");
  const sale_ends = body.sale_ends || null;
  if (sale_ends !== null && !isDate(sale_ends)) return fail("Pick the last day of the special.");
  return { ok: true, value: {
    category, name, price: body.price, time_is_guess: false, minutes: body.minutes, min_minutes: body.min_minutes, best_for: text(body.best_for, 120),
    outside: text(body.outside, 300), inside: text(body.inside, 300), protection: text(body.protection, 300),
    best_seller: body.best_seller === true, promo: text(body.promo, 30), sale_price, sale_ends, hidden: body.hidden === true,
  } };
}

export function parseAddon(body: any): Parsed<Omit<Addon, "id">> {
  const name = text(body?.name, 50);
  if (!name) return fail("Give the add-on a name.");
  if (!whole(body.price, 1, 10000)) return fail("Enter the price in whole dollars.");
  const price_max = body.price_max ?? null;
  if (price_max !== null && (!whole(price_max, 1, 10000) || price_max <= body.price)) return fail("The highest price has to be more than the starting price.");
  if (!whole(body.minutes, 0, 480)) return fail("The added time has to be from 0 minutes to 8 hours.");
  return { ok: true, value: { name, price: body.price, price_max, minutes: body.minutes, time_is_guess: false, hidden: body.hidden === true } };
}

export function parseBanner(body: any): Parsed<Banner> {
  const ends = body?.ends || null;
  if (ends !== null && !isDate(ends)) return fail("Pick the last day of the special.");
  return { ok: true, value: { text: text(body?.text, 120), ends } };
}

export function parseSections(body: any): Parsed<Sections> {
  if (typeof body?.interior !== "boolean" || typeof body?.exterior !== "boolean") return fail("Pick on or off.");
  return { ok: true, value: { interior: body.interior, exterior: body.exterior } };
}
