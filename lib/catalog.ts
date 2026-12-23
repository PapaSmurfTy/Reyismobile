export type Package = { id: string; name: string; price: number; minutes: number; time: string; bestFor: string };
export type Addon = { id: string; name: string; price: number; priceMax?: number };

// minutes is the long end of Rey's own estimate, so jobs never get booked on top of each other.
export const PACKAGES: Package[] = [
  { id: "simple", name: "Simple Detail", price: 139, minutes: 90, time: "1 to 1.5 hours", bestFor: "Well-kept cars that need a refresh" },
  { id: "essentials", name: "Essentials Detail", price: 199, minutes: 120, time: "1.5 to 2 hours", bestFor: "A thorough reset, inside and out" },
  { id: "deep-clean", name: "Deep Clean Detail", price: 349, minutes: 240, time: "3 to 4 hours", bestFor: "Stains, pet hair and visible buildup" },
  { id: "signature", name: "Signature Detail", price: 469, minutes: 300, time: "4 to 5 hours", bestFor: "Full restoration, polish and protection" },
];

export const ADDONS: Addon[] = [
  { id: "headlights", name: "Headlight restoration", price: 99 },
  { id: "trim", name: "Black trim restoration", price: 59 },
  { id: "water-spots", name: "Hard water spot removal", price: 99, priceMax: 179 },
  { id: "clay-iron", name: "Clay and iron decontamination", price: 69 },
  { id: "engine-bay", name: "Engine bay cleaning", price: 89 },
  { id: "scratches", name: "Light scratch removal", price: 119, priceMax: 199 },
  { id: "ceramic-glass", name: "Ceramic glass coating", price: 99 },
  { id: "interior-protection", name: "Interior protection", price: 49 },
  { id: "interior-conditioning", name: "Interior conditioning", price: 49 },
  { id: "leather-protection", name: "Leather protection", price: 89 },
  { id: "leather-ceramic", name: "Leather ceramic coating", price: 159 },
  { id: "fabric", name: "Fabric protection", price: 69 },
];

export const CITIES = ["Riverside", "Corona", "Moreno Valley", "Jurupa Valley", "Eastvale", "Norco", "Somewhere nearby"];

export const findPackage = (id: unknown) => PACKAGES.find((p) => p.id === id);
export const addonPrice = (a: Addon) => (a.priceMax ? `$${a.price}–$${a.priceMax}` : `$${a.price}`);
