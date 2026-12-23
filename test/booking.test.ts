import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { NetlifyDB } from "@netlify/database-dev";
import { parseBooking, usPhone } from "../lib/booking-input.ts";
import { PACKAGES } from "../lib/catalog.ts";
import { isOpen, openDays, riversideNow } from "../lib/schedule.ts";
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

before(async () => {
  process.env.NETLIFY_DB_URL = await db.start();
  await db.applyMigrations("./netlify/database/migrations");
});
after(async () => {
  await store.pool().end();
  await db.stop();
});

test("jobs must finish by 7 PM", () => {
  const open = (minutes: number) => openDays(minutes, NOW, [], [])[1].slots.filter((s) => s.open).map((s) => s.time);
  assert.deepEqual(open(120), ["08:30", "11:00", "14:00", "17:00"]);
  assert.deepEqual(open(300), ["08:30", "11:00", "14:00"]);
});

test("a long job closes the times it runs into, with travel time", () => {
  const busy = [{ start: `${DAY}T08:30`, end: `${DAY}T13:00` }];
  assert.equal(isOpen(DAY, "11:00", 90, NOW, busy, []), false);
  assert.equal(isOpen(DAY, "14:00", 90, NOW, busy, []), true);
});

test("no short notice, no past days, no days off", () => {
  assert.equal(isOpen("2027-01-04", "08:30", 90, NOW, [], []), false);
  assert.equal(isOpen("2027-01-04", "11:00", 90, NOW, [], []), true);
  assert.equal(isOpen("2027-01-03", "11:00", 90, NOW, [], []), false);
  assert.equal(isOpen(DAY, "11:00", 90, NOW, [], [{ day: DAY, slot: null }]), false);
  assert.equal(isOpen(DAY, "14:00", 90, NOW, [], [{ day: DAY, slot: "11:00" }]), true);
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
  const ids = await Promise.all([store.insertBooking(parsed(), 0), store.insertBooking(parsed({ time: "11:00", packageId: "simple" }), 0)]);
  assert.equal(ids.filter(Boolean).length, 1);
  const { busy } = await store.getCalendar(DAY);
  assert.equal(busy.length, 1);
  const [saved] = (await store.listBookings()) as any[];
  assert.equal(saved.status, "new");
});

test("canceling frees the time and restoring can't double-book", async () => {
  const date = "2027-01-06";
  const first = await store.insertBooking(parsed({ date }), 0);
  await store.setBookingStatus(first!, "canceled");
  assert.ok(await store.insertBooking(parsed({ date }), 0));
  assert.equal(await store.setBookingStatus(first!, "confirmed"), false);
});

test("deposit holds become bookings when paid and free up when not", async () => {
  const paid = await store.insertBooking(parsed({ date: "2027-01-07" }), 2500);
  const visible = async (id: string) => ((await store.listBookings()) as any[]).find((b) => b.id === id);
  assert.equal(await visible(paid!), undefined);
  await store.markDepositPaid(paid!, "cs_1", 2500);
  await store.markDepositPaid(paid!, "cs_1", 2500);
  assert.equal((await visible(paid!)).status, "new");
  assert.equal((await visible(paid!)).deposit_paid, true);

  const unpaid = await store.insertBooking(parsed({ date: "2027-01-08" }), 2500);
  await store.attachCheckout(unpaid!, "cs_2");
  await db.exec("UPDATE bookings SET hold_expires_at = NOW() - INTERVAL '1 minute' WHERE status = 'pending_payment'");
  await store.releaseExpiredHolds();
  assert.equal((await store.getCalendar("2027-01-08")).busy.length, 0);
});

test("settings start with deposits off at $25 and can change", async () => {
  assert.deepEqual(await store.getSettings(), { deposits_on: false, deposit_cents: 2500 });
  await store.saveSettings({ deposits_on: true, deposit_cents: 4000 });
  assert.equal((await store.getSettings()).deposit_cents, 4000);
});

test("a day off is saved once", async () => {
  await store.addTimeOff(DAY, null);
  await store.addTimeOff(DAY, null);
  const off = (await store.listTimeOff(DAY)) as any[];
  assert.equal(off.length, 1);
  await store.removeTimeOff(off[0].id);
  assert.equal(((await store.listTimeOff(DAY)) as any[]).length, 0);
});

test("homepage prices match the prices customers book", () => {
  const html = readFileSync("public/index.html", "utf8");
  for (const p of PACKAGES) assert.match(html, new RegExp(`package=${p.id}"[^>]*data-price="${p.price}"`));
});
