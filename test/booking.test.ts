import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { NetlifyDB } from "@netlify/database-dev";
import { parseBooking, usPhone } from "../lib/booking-input.ts";
import { PACKAGES } from "../lib/catalog.ts";
import { openTimes, riversideNow } from "../lib/schedule.ts";
import * as store from "../lib/store.ts";

const db = new NetlifyDB({ logger: () => {} });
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

const insert = (over = {}, minutes = 240, deposit = 0) => store.insertBooking(parsed(over), minutes, 0, deposit);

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

test("bad input is refused and unknown add-ons are dropped", () => {
  assert.equal(usPhone("+1 714 341 5326"), "7143415326");
  assert.equal(usPhone("12345"), null);
  assert.equal(parseBooking({ ...customer, packageId: "free" }).ok, false);
  assert.equal(parseBooking(null).ok, false);
  assert.deepEqual(parsed().addonIds, ["headlights"]);
});

test("only one customer gets a time, even when two submit together", async () => {
  const ids = await Promise.all([insert(), insert({ time: "11:00", packageId: "simple" }, 90)]);
  assert.equal(ids.filter(Boolean).length, 1);
  const busy = await store.getBusy(DAY);
  assert.equal(busy.length, 1);
  const [saved] = (await store.listBookings()) as any[];
  assert.equal(saved.status, "new");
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
  await store.markDepositPaid(paid!, "cs_1", 2500);
  await store.markDepositPaid(paid!, "cs_1", 2500);
  assert.equal((await visible(paid!)).status, "new");
  assert.equal((await visible(paid!)).deposit_paid, true);

  const unpaid = await insert({ date: "2027-01-08" }, 240, 2500);
  await store.attachCheckout(unpaid!, "cs_2");
  await db.exec("UPDATE bookings SET hold_expires_at = NOW() - INTERVAL '1 minute' WHERE status = 'pending_payment'");
  await store.releaseExpiredHolds();
  assert.equal((await store.getBusy("2027-01-08")).length, 0);
});

test("settings start with deposits off at $25 and can change", async () => {
  assert.deepEqual(await store.getSettings(), { deposits_on: false, deposit_cents: 2500, break_minutes: 0, job_minutes: {} });
  await store.saveSettings({ deposits_on: true, deposit_cents: 4000, break_minutes: 15, job_minutes: { simple: 75 } });
  assert.deepEqual((await store.getSettings()).job_minutes, { simple: 75 });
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

test("homepage prices match the prices customers book", () => {
  const html = readFileSync("public/index.html", "utf8");
  for (const p of PACKAGES) assert.match(html, new RegExp(`package=${p.id}"[^>]*data-price="${p.price}"`));
});
