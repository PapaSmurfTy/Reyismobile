import { escapeHtml as esc } from "./catalog.ts";

/** Real five-star reviews copied word for word from Rey's Yelp page. Never reword one. `key` is a phrase from the review, shown in bold. */
export type Review = { name: string; date: string; key: string; text: string };

// Order: biggest doubts answered first (will it work, is it easy, are there surprise charges).
export const REVIEWS: Review[] = [
  { name: "Robert Q.", date: "Mar 2026", key: "Rey went above and beyond getting my car cleaned.", text: "I don't like writing reviews, but Rey went above and beyond getting my car cleaned. I was upfront and mention my car had a lot of dog hair. I didn't think he would be able to get most of them out, but I was wrong! I have used detailers before and they always miss an area or just don't do a good job. Rey is not like everyone else. Highly recommend and will be a repeat customer!" },
  { name: "Andrew L.", date: "Apr 2025", key: "I didn't have to leave home or wait in line.", text: "Rey was professional, friendly, and really paid attention to detail. They did a full exterior wash and interior detail, and my car looked (and smelled) brand new afterward. What I appreciated most was the convenience, I didn't have to leave home or wait in line. Prices were fair, especially for the quality of service and how spotless they left everything. Highly recommend if you're looking for a hassle-free, high-quality car cleaning experience right at your doorstep." },
  { name: "Alisha C.", date: "Jul 2026", key: "he charges what he quotes so there is no surprises or added charges.", text: "Rey did a great job inside and out for my car. He brought everything with him that he needed and didn't even need water hookup. He matches your request with the best package for your needs and he charges what he quotes so there is no surprises or added charges. Though if you were to ask I bet he would take care of whatever extras you need with agreement to his set pricing." },
  { name: "K D.", date: "Jul 2026", key: "my car looked like it just rolled off the showroom.", text: "Found Rey here on Yelp (sorry Rey took a while to leave a review!) He was communicative and super friendly leading up to. Day of, Rey and his brother were on time and texted beforehand they were on the way. I got the platinum detail and after they were done, my car looked like it just rolled off the showroom. Couldn't have been more happier with the results, thanks Rey! Highly recommend and will be calling Rey again when its time for another detail." },
  { name: "Jennifer L.", date: "May 2026", key: "was able to fit me in later that day.", text: "I was looking for someone to detail my small suv. Rey responded quickly to my request with a fair price and was able to fit me in later that day. Great experience!" },
  { name: "TMeria S.", date: "May 2026", key: "It's like nothing ever happened.", text: "I hit a cone that someone just left in the middle of the freeway. I couldn't swerve without risking an accident, so I had to take it. My car ended up with a small dent and rubber scuff marks, starting my day off on a bad note already smh. Anyways I put in to get quoted for mobile detailing through yelp and Rey is Mobile was suggested, and let me tell you!! Rey you did such an amazing job, and it only took an hour. It's like nothing ever happened. Rey, seriously, thank you. I needed that win." },
  { name: "Mommy Of 2 D.", date: "Oct 2026", key: "Rey and his team showed up earlier than expected and did a thorough job.", text: "Excellent customer service, great response time, respectful and professional. Rey is Mobile took time to do a good job. I requested a mobile detail on short notice and Rey and his team showed up earlier than expected and did a thorough job. His prices are competitive and his workmanship is appreciated." },
];

export const arrowsHtml = (row: string, what: string) =>
  `<div class="arrows" data-row="${row}"><button type="button" data-move="-1" aria-label="Previous ${what}" disabled>←</button><button type="button" data-move="1" aria-label="More ${what}">→</button></div>`;

const curly = (s: string) => esc(s.replaceAll("'", "’"));

export const reviewCard = (r: Review) => `
    <li><p class="stars" role="img" aria-label="5 out of 5 stars">★★★★★</p><blockquote>${curly(r.text).replace(curly(r.key), (k) => `<strong>${k}</strong>`)}</blockquote><p class="who"><b>${curly(r.name)}</b> on Yelp, ${esc(r.date)}</p></li>`;

export function reviewsHtml(reviews: Review[]): string {
  const cards = reviews.map(reviewCard).join("");
  return `<section id="reviews" class="reviews">
  <div class="wrap reviews-top">
    <div class="score"><strong>4.5</strong><span>out of 5 on Yelp, from 21 reviews</span></div>
    <h2>What people say after Rey leaves</h2>
    ${cards && arrowsHtml("review-cards", "reviews")}
  </div>
  ${cards && `<ul class="review-cards" id="review-cards" tabindex="0" aria-label="Yelp reviews">${cards}
  </ul>`}
  <div class="wrap nudge"><p>Your car could be next.</p><a class="btn btn-book" href="/book/">See open times</a></div>
</section>`;
}
