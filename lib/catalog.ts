export type Package = {
  id: string; name: string; price: number;
  /** minutes is the time a booking takes up. min_minutes only sets the short end of the range customers see. */
  min_minutes: number; minutes: number;
  best_for: string; outside: string; inside: string; protection: string;
  best_seller: boolean; promo: string; sale_price: number | null; sale_ends: string | null; hidden: boolean;
};
export type Addon = { id: string; name: string; price: number; price_max: number | null;
  /** Added to the job. time_is_guess stays true until Rey saves the add-on, because the starting minutes are ours. */
  minutes: number; time_is_guess: boolean; hidden: boolean;
};
export type Catalog = { packages: Package[]; addons: Addon[] };
export type Banner = { text: string; ends: string | null };

const pkg = (id: string, name: string, price: number, min_minutes: number, minutes: number, best_for: string, outside: string, inside: string, protection: string): Package =>
  ({ id, name, price, min_minutes, minutes, best_for, outside, inside, protection, best_seller: id === "essentials", promo: "", sale_price: null, sale_ends: null, hidden: false });
const addon = (id: string, name: string, price: number, minutes: number, price_max: number | null = null): Addon =>
  ({ id, name, price, price_max, minutes, time_is_guess: true, hidden: false });

/** What the site starts with. The first migration saves the same list, and Rey edits it from there. */
export const STARTING_CATALOG: Catalog = {
  packages: [
    pkg("simple", "Simple Detail", 139, 60, 90, "Well-kept cars that need a refresh",
      "Foam pre-wash, two-bucket hand wash, bug and tar removal, wheels, tires and door jambs",
      "Vacuum, light wipe-down, streak-free glass", "Paint sealant that lasts up to 3 months"),
    pkg("essentials", "Essentials Detail", 199, 90, 120, "Cars that need a real reset",
      "Everything in the Simple wash, with wheels, wells and jambs detailed",
      "Detailed vacuum, every surface and crevice cleaned and conditioned, light steam", "Ceramic sealant that lasts 3 to 4 months"),
    pkg("deep-clean", "Deep Clean Detail", 349, 180, 240, "Stains, pet hair and buildup",
      "Full wash, plus clay and iron remover to pull out stuck-on grime",
      "Full steam cleaning, seats and carpet shampooed, stains treated", "Paint sealant that lasts up to 3 months"),
    pkg("signature", "Signature Detail", 469, 240, 300, "The full restoration",
      "Full wash, clay and iron remover, machine polish, black trim restored",
      "Deep steam and shampoo, stain and odor removal, fabric and leather protected", "Ceramic protection on the paint, ceramic coating on the glass"),
  ],
  addons: [
    addon("headlights", "Headlight restoration", 99, 30),
    addon("trim", "Black trim restoration", 59, 30),
    addon("water-spots", "Hard water spot removal", 99, 45, 179),
    addon("clay-iron", "Clay and iron decontamination", 69, 30),
    addon("engine-bay", "Engine bay cleaning", 89, 30),
    addon("scratches", "Light scratch removal", 119, 60, 199),
    addon("ceramic-glass", "Ceramic glass coating", 99, 30),
    addon("interior-protection", "Interior protection", 49, 15),
    addon("interior-conditioning", "Interior conditioning", 49, 15),
    addon("leather-protection", "Leather protection", 89, 30),
    addon("leather-ceramic", "Leather ceramic coating", 159, 60),
    addon("fabric", "Fabric protection", 69, 30),
  ],
};

export const CITIES = ["Riverside", "Corona", "Moreno Valley", "Jurupa Valley", "Eastvale", "Norco", "Somewhere nearby"];

export const visible = <T extends { hidden: boolean }>(list: T[]) => list.filter((x) => !x.hidden);
export const isCurrent = (ends: string | null, today: string) => !ends || ends >= today;
export const onSale = (p: Package, today: string) => p.sale_price !== null && isCurrent(p.sale_ends, today);
export const priceNow = (p: Package, today: string) => (onSale(p, today) ? p.sale_price! : p.price);
export const addonPrice = (a: Addon) => (a.price_max ? `$${a.price}–$${a.price_max}` : `$${a.price}`);

export const totalMinutes = (p: Package, addons: Addon[]) => addons.reduce((sum, a) => sum + a.minutes, p.minutes);

export function timeLabel(p: { min_minutes: number; minutes: number }): string {
  if (p.minutes < 60) return p.min_minutes < p.minutes ? `${p.min_minutes} to ${p.minutes} minutes` : `${p.minutes} minutes`;
  const hours = (m: number) => String(Math.round((m / 60) * 100) / 100);
  const range = p.min_minutes < p.minutes ? `${hours(p.min_minutes)} to ${hours(p.minutes)}` : hours(p.minutes);
  return `${range} ${range === "1" ? "hour" : "hours"}`;
}

export const shortDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
