import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { NetlifyDB } from "@netlify/database-dev";
import { parseBooking, usPhone } from "../lib/booking-input.ts";
import { parseAddon, parsePackage } from "../lib/catalog-input.ts";
import { offered, STARTING_CATALOG, timeLabel, totalMinutes } from "../lib/catalog.ts";
import { STARTING_PLANS } from "../lib/plans.ts";
import { renderHome } from "../lib/home.ts";
import { nextOpening, openTimes, riversideNow } from "../lib/schedule.ts";
import { REVIEWS, reviewsHtml } from "../lib/reviews.ts";
import * as store from "../lib/store.ts";

const db = new NetlifyDB({ logger: () => {} });
const SITE = "https://example.test";
const NOW = "2027-01-04T07:00";
const DAY = "2027-01-05";
const customer = {
  packageId: "deep-clean", addonIds: ["headlights", "made-up"], date: DAY, time: "08:30", name: "Test Person",
  phone: "(951) 555-0142", address: "1 Test St", city: "Riverside", vehicle: "2020 Honda Civic", notes: "",
};
const parsed = (over = {}) => {
  const r = parseBooking({ ...customer, ...over });
  assert.ok(r.ok);
  return r.value;
};

const insert = (over = {}, minutes = 240, deposit = 0) => store.insertBooking(parsed(over),
  { packageName: "Deep Clean Detail", addonNames: ["Headlight restoration"], price: 448, jobMinutes: minutes, breakMinutes: 0, dueNowCents: deposit });

before(async () => {
  process.env.NETLIFY_DB_URL = await db.start();
  await db.applyMigrations("./netlify/database/migrations");
});
after(async () => {
  await store.pool().end();
  await db.stop();
});

const job = (from: string, to: string) => ({ start: `${DAY}T${from}`, end: `${DAY}T${to}` });

test("times run from 8 AM and every job finishes by 7 PM", () => {
  const simple = openTimes(DAY, 90, 0, NOW, []);
  assert.equal(simple[0], "08:00");
  assert.equal(simple.at(-1), "17:30");
  assert.equal(openTimes(DAY, 300, 0, NOW, []).at(-1), "14:00");
});

test("Ty's example: a 90 minute job at 3 PM reopens at 4:30, or at 5 with a 30 minute break", () => {
  const plain = openTimes(DAY, 90, 0, NOW, [job("15:00", "16:30")]);
  assert.ok(plain.includes("13:30") && !plain.includes("14:00") && !plain.includes("16:00") && plain.includes("16:30"));
  const withBreak = openTimes(DAY, 90, 0, NOW, [job("15:00", "17:00")]);
  assert.ok(!withBreak.includes("16:30") && withBreak.includes("17:00"));
});

test("a break that ends between half hours still opens the exact minute", () => {
  assert.ok(openTimes(DAY, 90, 0, NOW, [job("15:00", "16:50")]).includes("16:50"));
});

test("the standard break is kept before the next job too", () => {
  assert.ok(!openTimes(DAY, 90, 30, NOW, [job("15:00", "16:30")]).includes("13:30"));
  assert.ok(openTimes(DAY, 90, 30, NOW, []).includes("17:30"));
});

test("no short notice, no past days, no days off", () => {
  assert.equal(openTimes("2027-01-04", 90, 0, NOW, [])[0], "10:00");
  assert.deepEqual(openTimes("2027-01-03", 90, 0, NOW, []), []);
  assert.deepEqual(openTimes(DAY, 90, 0, NOW, [job("08:00", "19:00")]), []);
});

test("times use Riverside's clock", () => {
  assert.equal(riversideNow(new Date("2026-12-24T03:15:00Z")), "2026-12-23T19:15");
  assert.equal(riversideNow(new Date("2026-07-01T07:05:00Z")), "2026-07-01T00:05");
});

test("bad input is refused", () => {
  assert.equal(usPhone("+1 714 341 5326"), "7143415326");
  assert.equal(usPhone("12345"), null);
  assert.equal(parseBooking({ ...customer, packageId: "" }).ok, false);
  assert.equal(parseBooking(null).ok, false);
});

test("only one customer gets a time, even when two submit together", async () => {
  const ids = await Promise.all([insert(), insert({ time: "11:00", packageId: "simple" }, 90)]);
  assert.equal(ids.filter(Boolean).length, 1);
  const busy = await store.getBusy(DAY);
  assert.equal(busy.length, 1);
  const [saved] = (await store.listBookings()) as any[];
  assert.equal(saved.status, "confirmed");
});

test("canceling frees the time and restoring can't double-book", async () => {
  const date = "2027-01-06";
  const first = await insert({ date });
  await store.setBookingStatus(first!, "canceled");
  assert.ok(await insert({ date }));
  assert.equal(await store.setBookingStatus(first!, "confirmed"), false);
});

test("deposit holds become bookings when paid and free up when not", async () => {
  const paid = await insert({ date: "2027-01-07" }, 240, 2500);
  const visible = async (id: string) => ((await store.listBookings()) as any[]).find((b) => b.id === id);
  assert.equal(await visible(paid!), undefined);
  const pay = (booking: string, paymentId: string) => store.applyChange("stripe", { type: "paid", paymentId, cents: 2500, tags: { kind: "booking", booking_id: booking }, subscriptionId: null });
  await pay(paid!, "pi_1");
  await pay(paid!, "pi_1");
  assert.equal((await visible(paid!)).status, "confirmed");
  assert.equal((await visible(paid!)).paid_cents, 2500);

  const expire = async () => {
    await db.exec("UPDATE bookings SET hold_expires_at = NOW() - INTERVAL '1 minute' WHERE status = 'pending_payment'");
    await store.releaseExpiredHolds();
  };
  const late = await insert({ date: "2027-01-08" }, 240, 2500);
  const tooLate = await insert({ date: "2027-01-09" }, 240, 2500);
  await expire();
  assert.equal((await store.getBusy("2027-01-08")).length, 0);
  await insert({ date: "2027-01-09" });
  await pay(late!, "pi_2");
  await pay(tooLate!, "pi_3");
  assert.equal((await visible(late!)).status, "confirmed");
  assert.equal((await visible(tooLate!)).status, "expired");
});

test("settings start with nothing charged and a $25 deposit, and can change", async () => {
  assert.deepEqual(await store.getSettings(), { charge: "nothing", payment_provider: null, deposit_cents: 2500, break_minutes: 0 });
  await store.saveSettings({ charge: "deposit", payment_provider: "stripe", deposit_cents: 4000, break_minutes: 15 });
  assert.deepEqual(await store.getSettings(), { charge: "deposit", payment_provider: "stripe", deposit_cents: 4000, break_minutes: 15 });
  await store.saveSettings({ charge: "nothing", payment_provider: null, deposit_cents: 2500, break_minutes: 0 });
});

test("Rey's break moves the next open time and can't run into the next job", async () => {
  const date = "2027-01-11";
  const first = await insert({ date, time: "15:00", packageId: "simple" }, 90);
  await store.setBreak(first!, 30);
  assert.equal((await store.getBusy(date))[0].end, `${date}T17:00`);
  assert.ok(await insert({ date, time: "17:00", packageId: "simple" }, 90));
  assert.equal(await store.setBreak(first!, 45), false);
});

test("blocked times count as busy until they're removed", async () => {
  const date = "2027-01-12";
  await store.addTimeOff(`${date}T13:00`, `${date}T15:30`);
  assert.deepEqual(await store.getBusy(date), [{ start: `${date}T13:00`, end: `${date}T15:30` }]);
  const [off] = (await store.listTimeOff(date)) as any[];
  await store.removeTimeOff(off.id);
  assert.deepEqual(await store.getBusy(date), []);
});

test("the database starts with the same packages and add-ons as the code", async () => {
  assert.deepEqual(await store.getCatalog(), STARTING_CATALOG);
});

test("add-ons add their minutes to the job", () => {
  const { packages, addons } = STARTING_CATALOG;
  const chosen = addons.filter((a) => ["headlights", "scratches"].includes(a.id));
  assert.equal(totalMinutes(packages[0], chosen), 90 + 30 + 60);
  assert.ok(!openTimes(DAY, 180, 0, NOW, [job("15:00", "16:30")]).includes("12:30"));
  assert.equal(timeLabel({ min_minutes: 60, minutes: 90 }), "1 to 1.5 hours");
  assert.equal(timeLabel({ min_minutes: 45, minutes: 60 }), "45 to 60 minutes");
});

test("Rey can add, edit, move and delete packages without changing booked jobs", async () => {
  const booked = await insert({ date: "2027-01-13" });
  const [simple, ...rest] = (await store.getCatalog()).packages;
  const { id: _, ...fields } = simple;
  const wash = parsePackage({ ...fields, name: "Winter <Wash>", price: 80, minutes: 45, min_minutes: 45, promo: "New", sale_price: 60, sale_ends: "2027-01-31" });
  assert.ok(wash.ok);
  await store.savePackage(null, wash.value);
  const added = (await store.getCatalog()).packages.at(-1)!;
  assert.deepEqual({ ...added, id: "" }, { id: "", ...wash.value });

  await store.savePackage(added.id, { ...wash.value, price: 85 });
  await store.moveItem("packages", added.id, -1);
  await store.deleteItem("packages", "deep-clean");
  const after = (await store.getCatalog()).packages;
  assert.deepEqual(after.filter((p) => p.category === "full").map((p) => p.id), ["simple", "essentials", added.id, "signature"]);
  assert.equal(after[2].price, 85);
  assert.equal(rest.length, 9);
  const saved = ((await store.listBookings()) as any[]).find((b) => b.id === booked);
  assert.equal(saved.package_name, "Deep Clean Detail");
  assert.equal(saved.price_cents, 44800);
});

test("saving an add-on clears the starting guess on its time", async () => {
  const { id, ...trim } = (await store.getCatalog()).addons[1];
  const edited = parseAddon({ ...trim, minutes: 50 });
  assert.ok(edited.ok);
  await store.saveAddon(id, edited.value);
  const saved = (await store.getCatalog()).addons[1];
  assert.equal(saved.minutes, 50);
  assert.equal(saved.time_is_guess, false);
  await store.saveBanner({ text: "New Year special", ends: "2027-01-31" });
  assert.deepEqual(await store.getBanner(), { text: "New Year special", ends: "2027-01-31" });
});

test("bad package details are refused", () => {
  const good = STARTING_CATALOG.packages[0];
  assert.equal(parsePackage(good).ok, true);
  for (const bad of [{ name: " " }, { price: 0 }, { price: 9.5 }, { minutes: 700 }, { min_minutes: 95 }, { sale_price: 139 }, { sale_ends: "soon" }]) {
    assert.equal(parsePackage({ ...good, ...bad }).ok, false, JSON.stringify(bad));
  }
  assert.equal(parseAddon({ name: "Wax", price: 20, minutes: -5 }).ok, false);
});

test("the homepage follows saved packages, specials and end dates", () => {
  const live = { nextOpen: `${DAY}T11:00`, charge: "nothing" as const, plans: STARTING_PLANS, joinOnline: true };
  const none = { text: "", ends: null };
  const html = renderHome(STARTING_CATALOG, none, DAY, live, SITE);
  for (const p of STARTING_CATALOG.packages) assert.match(html, new RegExp(`package=${p.id}"[^>]*data-price="${p.price}"`));
  assert.ok(!html.includes('class="banner"'));
  assert.ok(html.includes("Next opening: <b>Tue, Jan 5 at 11:00 AM</b>"));
  assert.equal(nextOpening(90, 0, NOW, [{ start: "2027-01-04T08:00", end: "2027-01-05T10:00" }]), `${DAY}T10:00`);

  const packages = STARTING_CATALOG.packages.map((p) =>
    p.id === "simple" ? { ...p, promo: "<b>Hot</b>", sale_price: 99, sale_ends: DAY } : p.id === "signature" ? { ...p, hidden: true } : p);
  const edited = (today: string) => renderHome({ ...STARTING_CATALOG, packages }, { text: "New Year", ends: DAY }, today, live, SITE);
  assert.match(edited(DAY), /package=simple"[^>]*data-price="99"/);
  assert.ok(edited(DAY).includes('class="banner"') && !edited(DAY).includes("<b>Hot") && !edited(DAY).includes("package=signature"));
  assert.ok(edited(DAY).includes("Save $40 through Jan 5"));
  assert.match(edited("2027-01-06"), /package=simple"[^>]*data-price="139"/);
  assert.ok(!edited("2027-01-06").includes('class="banner"'));
});

test("reviews are escaped, and every bold phrase comes from its own review", () => {
  assert.ok(!reviewsHtml([]).includes("review-cards"));
  assert.ok(!reviewsHtml([{ name: "A <i>", date: "May 2026", key: "good", text: "good" }]).includes("<i>"));
  for (const r of REVIEWS) assert.ok(r.text.includes(r.key), r.name);
  assert.equal(reviewsHtml(REVIEWS).match(/<blockquote>[^\n]*<strong>/g)?.length, REVIEWS.length);
});

test("interior and exterior packages switch off as a group and keep their own order", async () => {
  const before = await store.getCatalog();
  await store.saveSections({ interior: false, exterior: true });
  const c = await store.getCatalog();
  assert.equal(c.packages.length, before.packages.length);
  assert.ok(!offered(c).some((p) => p.category === "interior") && offered(c).some((p) => p.category === "exterior"));
  const html = renderHome(c, { text: "", ends: null }, DAY, { nextOpen: null, charge: "nothing" as const, plans: STARTING_PLANS, joinOnline: true }, SITE);
  assert.ok(!html.includes("package=interior-") && !html.includes("tab-interior") && html.includes("tab-exterior"));

  const inside = async () => (await store.getCatalog()).packages.filter((p) => p.category === "interior").map((p) => p.id);
  await store.moveItem("packages", "interior-essentials", -1);
  assert.deepEqual(await inside(), ["interior-essentials", "interior-deep-clean", "interior-signature"]);
  await store.moveItem("packages", "interior-essentials", 1);
  assert.deepEqual(await inside(), ["interior-deep-clean", "interior-essentials", "interior-signature"]);

  const onlyFull = renderHome({ ...c, sections: { interior: false, exterior: false } }, { text: "", ends: null }, DAY, { nextOpen: null, charge: "nothing" as const, plans: STARTING_PLANS, joinOnline: true }, SITE);
  assert.ok(!onlyFull.includes('role="tablist"'));
});
