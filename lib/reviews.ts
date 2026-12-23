import { escapeHtml as esc } from "./catalog.ts";

/** From Yelp's own "Embed review" code. Yelp's script fills in the live review, so the words are never copied here. */
export type YelpReview = { id: string; name: string; url: string };
export const REVIEWS: YelpReview[] = [];

const QUOTE = `<blockquote><p>“Rey went above and beyond getting my car cleaned.”</p><cite>Robert Q., on Yelp</cite></blockquote>`;

export function reviewsHtml(reviews: YelpReview[]): string {
  const cards = reviews.map((r) => `
      <article><span class="yelp-review" data-review-id="${esc(r.id)}" data-hostname="www.yelp.com"><a href="${esc(r.url)}" target="_blank" rel="noopener">Read ${esc(r.name)}’s review on Yelp</a></span></article>`).join("");
  return `<section id="reviews" class="reviews">
  <div class="wrap reviews-top">
    <div class="score"><strong>4.5</strong><span>out of 5 on Yelp, from 21 reviews</span></div>
    ${QUOTE}
  </div>
  ${cards && `<div class="review-cards" tabindex="0" role="group" aria-label="Yelp reviews, scroll sideways for more">${cards}
  </div>
  <script async src="https://www.yelp.com/embed/widgets.js"></script>`}
  <div class="wrap nudge"><p>Your car could be next.</p><a class="btn btn-book" href="/book/">See open times</a></div>
</section>`;
}
