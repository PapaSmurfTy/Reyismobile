export type Category = "full" | "interior" | "exterior";
export const CATEGORIES: { id: Category; name: string }[] = [
  { id: "full", name: "Full detail" }, { id: "interior", name: "Interior" }, { id: "exterior", name: "Exterior" },
];

export type Package = {
  id: string; category: Category; name: string; price: number;
  /** minutes is the time a booking takes up. min_minutes only sets the short end of the range customers see. */
  min_minutes: number; minutes: number;
  best_for: string; outside: string; inside: string; protection: string;
  best_seller: boolean; promo: string; sale_price: number | null; sale_ends: string | null; hidden: boolean;
  /** True while the starting time is ours, until Rey saves the package. */
  time_is_guess: boolean;
};
export type Addon = { id: string; name: string; price: number; price_max: number | null;
  /** Added to the job. time_is_guess stays true until Rey saves the add-on, because the starting minutes are ours. */
  minutes: number; time_is_guess: boolean; hidden: boolean;
};
/** Rey can take interior or exterior packages off the site as a group. Full details always show. */
export type Sections = { interior: boolean; exterior: boolean };
export type Catalog = { packages: Package[]; addons: Addon[]; sections: Sections };
export type Banner = { text: string; ends: string | null };

type PackageStart = Pick<Package, "id" | "category" | "name" | "price" | "min_minutes" | "minutes" | "best_for"> & Partial<Package>;
const pkg = (p: PackageStart): Package =>
  ({ outside: "", inside: "", protection: "", best_seller: false, promo: "", sale_price: null, sale_ends: null, hidden: false, time_is_guess: false, ...p });
const addon = (id: string, name: string, price: number, minutes: number, price_max: number | null = null): Addon =>
  ({ id, name, price, price_max, minutes, time_is_guess: true, hidden: false });

/** What the site starts with. The first migration saves the same list, and Rey edits it from there. */
export const STARTING_CATALOG: Catalog = {
  sections: { interior: true, exterior: true },
  packages: [
    pkg({ id: "simple", category: "full", name: "Simple Detail", price: 139, min_minutes: 60, minutes: 90, best_for: "Well-kept cars that need a refresh",
      outside: "Foam pre-wash, two-bucket hand wash, bug and tar removal, wheels, tires and door jambs",
      inside: "Vacuum, light wipe-down, streak-free glass",
      protection: "Paint sealant that lasts up to 3 months" }),
    pkg({ id: "essentials", category: "full", name: "Essentials Detail", price: 199, min_minutes: 90, minutes: 120, best_seller: true, best_for: "Cars that need a real reset",
      outside: "Everything in the Simple wash, with wheels, wells and jambs detailed",
      inside: "Detailed vacuum, every surface and crevice cleaned and conditioned, light steam",
      protection: "Ceramic sealant that lasts 3 to 4 months" }),
    pkg({ id: "deep-clean", category: "full", name: "Deep Clean Detail", price: 349, min_minutes: 180, minutes: 240, best_for: "Stains, pet hair and buildup",
      outside: "Full wash, plus clay and iron remover to pull out stuck-on grime",
      inside: "Full steam cleaning, seats and carpet shampooed, stains treated",
      protection: "Paint sealant that lasts up to 3 months" }),
    pkg({ id: "signature", category: "full", name: "Signature Detail", price: 469, min_minutes: 240, minutes: 300, best_for: "The full restoration",
      outside: "Full wash, clay and iron remover, machine polish, black trim restored",
      inside: "Deep steam and shampoo, stain and odor removal, fabric and leather protected",
      protection: "Ceramic protection on the paint, ceramic coating on the glass" }),
    pkg({ id: "interior-essentials", category: "interior", name: "Interior Essentials", price: 129, min_minutes: 90, minutes: 120, best_for: "Lightly used interiors that need a refresh",
      inside: "Carpets, seats and trunk vacuumed, dash, vents and crevices cleaned, floor mats deep cleaned, light steam, surfaces conditioned, glass cleaned, light odor treatment" }),
    pkg({ id: "interior-deep-clean", category: "interior", name: "Interior Deep Clean", price: 189, min_minutes: 180, minutes: 240, best_seller: true, best_for: "Visible dirt or light stains",
      inside: "Full vacuum and steam cleaning, carpet, seats and upholstery shampooed, light stains removed, floor mats deep cleaned, surfaces conditioned, glass cleaned, odor treatment" }),
    pkg({ id: "interior-signature", category: "interior", name: "Interior Signature", price: 259, min_minutes: 180, minutes: 240, time_is_guess: true, best_for: "Heavy use or years of buildup",
      inside: "Full vacuum, steam cleaning and sanitizing, carpet, seats and upholstery shampooed, deep stain and odor removal, floor mats deep cleaned, glass cleaned",
      protection: "Fabric and leather protected for up to 3 months" }),
    pkg({ id: "exterior-essentials", category: "exterior", name: "Exterior Essentials", price: 89, min_minutes: 45, minutes: 60, time_is_guess: true, best_for: "Well-kept cars that need a quick wash",
      outside: "Foam pre-wash, hand wash, bug and tar removal, wheels, tires, wells and door jambs, tire dressing, glass cleaned",
      protection: "Paint sealant that lasts up to 3 months" }),
    pkg({ id: "exterior-deep-clean", category: "exterior", name: "Exterior Deep Clean", price: 179, min_minutes: 90, minutes: 120, best_seller: true, time_is_guess: true, best_for: "Rough paint or buildup",
      outside: "Foam pre-wash, hand wash, bug and tar removal, clay and iron remover, wheels, wells and jambs detailed, tire dressing, glass cleaned",
      protection: "Ceramic sealant that lasts 3 to 4 months" }),
    pkg({ id: "exterior-signature", category: "exterior", name: "Exterior Signature", price: 299, min_minutes: 150, minutes: 180, time_is_guess: true, best_for: "Dull paint, light flaws or maximum shine",
      outside: "Foam pre-wash, hand wash, bug and tar removal, clay and iron remover, machine polish, wheels, wells and jambs detailed, glass cleaned",
      protection: "Ceramic protection on the paint, black trim restored with UV protection for up to 1 year" }),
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
/** What customers can see and book right now. */
export const offered = (c: Catalog) => visible(c.packages).filter((p) => p.category === "full" || c.sections[p.category]);
export const isCurrent = (ends: string | null, today: string) => !ends || ends >= today;
export const onSale = (p: Package, today: string) => p.sale_price !== null && isCurrent(p.sale_ends, today);
export const priceHtml = (p: Package, today: string) => (onSale(p, today) ? `$${p.sale_price} <s>$${p.price}</s>` : `$${p.price}`);
export const savingText = (p: Package, today: string) =>
  onSale(p, today) ? `Save $${p.price - p.sale_price!}${p.sale_ends ? ` through ${shortDate(p.sale_ends)}` : ""}` : "";
export const priceNow = (p: Package, today: string) => (onSale(p, today) ? p.sale_price! : p.price);
export const addonPrice = (a: Addon) => (a.price_max ? `$${a.price}–$${a.price_max}` : `$${a.price}`);

export const totalMinutes = (p: Package, addons: Addon[]) => addons.reduce((sum, a) => sum + a.minutes, p.minutes);

export function timeLabel(p: { min_minutes: number; minutes: number }): string {
  if (p.minutes < 60 || (p.minutes === 60 && p.min_minutes < 60)) return p.min_minutes < p.minutes ? `${p.min_minutes} to ${p.minutes} minutes` : `${p.minutes} minutes`;
  const hours = (m: number) => String(Math.round((m / 60) * 100) / 100);
  const range = p.min_minutes < p.minutes ? `${hours(p.min_minutes)} to ${hours(p.minutes)}` : hours(p.minutes);
  return `${range} ${range === "1" ? "hour" : "hours"}`;
}

export const shortDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
