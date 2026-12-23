/** Before and after photos from Rey's own jobs. `reel` is the Instagram video the pair came from. */
type Pair = { file: string; car: string; part: string; reel?: string };
const PAIRS = {
  cup: { file: "cup", car: "Range Rover Sport", part: "Cup holders", reel: "DQmcI6XCel0" },
  floor: { file: "floor", car: "Range Rover Evoque", part: "Driver’s floor", reel: "DSf4yp-kmRh" },
  light: { file: "light", car: "Honda CR-V", part: "Headlight restoration" },
  paint: { file: "paint", car: "Chevy Silverado", part: "Paint correction", reel: "DUWP7PxkuNE" },
  seat: { file: "seat", car: "Chevy Malibu", part: "Back seat and floor", reel: "DSf1b5NEiAX" },
} satisfies Record<string, Pair>;
export type PairId = keyof typeof PAIRS;

export function pairHtml(id: PairId): string {
  const p: Pair = PAIRS[id];
  const photo = (when: "before" | "after", label: string) =>
    `<div><img src="/img/${p.file}-${when}.webp" width="716" height="955" loading="lazy" alt="${p.car}, ${p.part[0].toLowerCase()}${p.part.slice(1)} ${when}"><span>${label}</span></div>`;
  return `
      <figure class="pair">
        <div class="pair-photos">
          ${photo("before", "Before")}
          ${photo("after", "After")}
        </div>
        <figcaption><b>${p.car}</b> ${p.part} ${p.reel ? `<a href="https://www.instagram.com/reel/${p.reel}/" target="_blank" rel="noopener">Watch the video</a>` : ""}</figcaption>
      </figure>`;
}
export const ALL_PAIRS = Object.keys(PAIRS) as PairId[];
