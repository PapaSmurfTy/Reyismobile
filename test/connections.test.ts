import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { NetlifyDB } from "@netlify/database-dev";
import Stripe from "stripe";
import { sendBookingAlerts } from "../lib/booking-alerts.ts";
import { forBot, keyMatches, SAMPLE } from "../lib/bot.ts";
import { providers } from "../lib/payments.ts";
import { consentText, dueNow, longDate, parseInvite, parsePlan, START_DAYS_AHEAD, startingOn, STARTING_PLANS } from "../lib/plans.ts";
import { addDays, riversideNow } from "../lib/schedule.ts";
import { lock, unlock } from "../lib/secret-box.ts";
import { trial } from "../lib/stripe.ts";
import * as store from "../lib/store.ts";
import admin from "../netlify/functions/admin.mts";
import botApi from "../netlify/functions/bot-bookings.mts";
import createBooking from "../netlify/functions/create-booking.mts";
import login from "../netlify/functions/login.mts";
import membership from "../netlify/functions/membership.mts";
import pay from "../netlify/functions/pay.mts";
import webhook from "../netlify/functions/payment-webhook.mts";

const db = new NetlifyDB({ logger: () => {} });
const SITE = "https://site.test";
const BOT_KEY = "k".repeat(40);
const today = riversideNow().slice(0, 10);
const customer = { packageId: "simple", addonIds: ["headlights"], time: "10:00", name: "Test Person", phone: "9515550142", address: "1 Test St", city: "Riverside", vehicle: "2020 Honda Civic", notes: "" };

/** Stands in for Whop and Grok. Nothing in these tests reaches the internet. */
type Call = { url: string; method: string; headers: Headers; body: any; raw: string };
let calls: Call[] = [];
let grokStatus = 200;
let whopMember: any = {};
const realFetch = globalThis.fetch;
const pending: Promise<unknown>[] = [];
const context = (params = {}) => ({ params, waitUntil: (p: Promise<unknown>) => { pending.push(p); } }) as any;
const settle = () => Promise.all(pending.splice(0));
const post = (path: string, body: unknown, headers = {}) => new Request(SITE + path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });
const bot = (path = "", method = "GET", key = BOT_KEY) =>
  botApi(new Request(`${SITE}/api/bot/bookings${path}`, { method, headers: { Authorization: `Bearer ${key}` } }), context(path.endsWith("/sent") ? { id: path.split("/")[1] } : {}));

before(async () => {
  process.env.NETLIFY_DB_URL = await db.start();
  process.env.PAYMENTS_SECRET = "p".repeat(40);
  process.env.BOT_API_KEY = BOT_KEY;
  process.env.GROK_BOT_URL = "https://grok.test/hook";
  process.env.GROK_BOT_SECRET = "plain-routine-key";
  await db.applyMigrations("./netlify/database/migrations");
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input), raw = init?.body ?? "";
    calls.push({ url, method: init?.method, headers: new Headers(init?.headers), body: raw ? JSON.parse(raw) : null, raw });
    if (url.startsWith("https://grok.test")) return new Response("", { status: grokStatus });
    if (url.endsWith("/accounts/me")) return Response.json({ id: "acc_1", title: "Rey" });
    if (url.endsWith("/products")) return Response.json({ id: "prod_1" });
    if (url.endsWith("/webhooks")) return Response.json({ id: "hook_1", webhook_secret: "ws_test" });
    if (url.endsWith("/checkout_configurations")) return Response.json({ purchase_url: "https://whop.test/pay" });
    if (url.includes("/memberships/")) return Response.json(whopMember);
    throw new Error(`Unexpected call to ${url}`);
  }) as typeof fetch;
});
beforeEach(() => { calls = []; grokStatus = 200; });
after(async () => {
  globalThis.fetch = realFetch;
  await store.pool().end();
  await db.stop();
});

test("payment keys are locked, and a changed copy won't open", () => {
  const sealed = lock("rk_test_secret");
  assert.ok(!sealed.includes("secret"));
  assert.equal(unlock(sealed), "rk_test_secret");
  const broken = Buffer.from(sealed, "base64");
  broken[broken.length - 1] ^= 1;
  assert.throws(() => unlock(broken.toString("base64")));
});

test("a deposit never costs more than the job, and full price is the total", () => {
  assert.equal(dueNow("nothing", 2500, 139), 0);
  assert.equal(dueNow("deposit", 2500, 139), 2500);
  assert.equal(dueNow("deposit", 50000, 89), 8900);
  assert.equal(dueNow("full", 2500, 139), 13900);
});

test("plans need a name, a price and sensible free days", () => {
  assert.equal(parsePlan({ name: "VIP", price: 99, free_days: 0 }).ok, true);
  assert.equal(parsePlan({ name: "VIP", price: 99.5, free_days: 0 }).ok, false);
  assert.equal(parsePlan({ name: "VIP", price: 99, free_days: 40 }).ok, false);
  assert.match(consentText(STARTING_PLANS[0], "stripe", "2026-12-24"), /^\$0 today\. My card is charged \$149 on January 7, 2027, then \$149 every month/);
});

test("Rey picks a real start day from today to 90 days out", () => {
  const invite = { name: "Test Client", phone: "(951) 555-0143", plan_id: "vip-clean" };
  const day = (starts_on: unknown) => parseInvite({ ...invite, starts_on }, "2027-02-10").ok;
  assert.deepEqual(["2027-02-10", "2027-02-28", addDays("2027-02-10", START_DAYS_AHEAD)].map(day), [true, true, true]);
  assert.deepEqual(["2027-02-09", addDays("2027-02-10", START_DAYS_AHEAD + 1), "2027-02-30", "", undefined, "soon"].map(day), Array(6).fill(false));
  assert.equal(parseInvite({ ...invite, phone: "123", starts_on: "2027-02-10" }, "2027-02-10").ok, false);
  const plan = STARTING_PLANS[0];
  assert.match(consentText(startingOn(plan, "2027-03-20", "2027-02-10"), "stripe", "2027-02-10"), /^\$0 today\. My card is charged \$149 on March 20, 2027, then/);
  assert.match(consentText(startingOn(plan, "2027-02-01", "2027-02-10"), "stripe", "2027-02-10"), /^My card is charged \$149 today, then/);
});

test("Stripe gets the exact day when it's far enough away, and a day count when it isn't", () => {
  const now = Date.parse("2027-03-10T18:00:00Z");
  assert.deepEqual(trial({ freeDays: 0, startsOn: "2027-03-10" }, now), {});
  assert.deepEqual(trial({ freeDays: 1, startsOn: "2027-03-11" }, now), { trial_period_days: 1 });
  assert.deepEqual(trial({ freeDays: 14 }, now), { trial_period_days: 14 });
  // Still the same Riverside day after the clocks change.
  const { trial_end } = trial({ freeDays: 10, startsOn: "2027-03-20" }, now);
  assert.equal(riversideNow(new Date(trial_end! * 1000)), "2027-03-20T13:00");
});

test("Stripe messages count only when Stripe signed them", async () => {
  const connection = { key: `sk_test_${"a".repeat(20)}`, webhookId: "we_1", webhookSecret: "whsec_test", live: false, accountName: "", productId: "" };
  const body = JSON.stringify({ object: "event", type: "checkout.session.completed", data: { object: { id: "cs_1", payment_status: "paid", payment_intent: "pi_9", amount_total: 2500, metadata: { kind: "booking" } } } });
  const signed = (secret: string) => new Headers({ "stripe-signature": new Stripe(connection.key).webhooks.generateTestHeaderString({ payload: body, secret }) });
  assert.deepEqual(await providers.stripe.readWebhook(connection, signed("whsec_test"), body), [{ type: "paid", paymentId: "pi_9", cents: 2500, tags: { kind: "booking" }, subscriptionId: null }]);
  assert.equal(await providers.stripe.readWebhook(connection, signed("whsec_wrong"), body), null);
});

test("a free booking is confirmed at once and reaches the Grok bot with everything in it", async () => {
  const date = addDays(today, 8);
  const response = await createBooking(post("/api/bookings", { ...customer, date, notes: "Dog hair" }), context());
  const { id } = await response.json();
  await settle();
  const [saved] = (await store.listBookings()) as any[];
  assert.equal(saved.status, "confirmed");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.get("authorization"), "Bearer plain-routine-key");
  const told = calls[0].body.booking;
  for (const part of ["Simple Detail, $238 total", "Headlight restoration", "10:00 AM", "2020 Honda Civic", "Test Person, (951) 555-0142", "1 Test St, Riverside", "Dog hair"]) assert.ok(told.message.includes(part), part);
  await sendBookingAlerts();
  assert.equal(calls.length, 1, "told once only");

  const list = await (await bot()).json();
  assert.deepEqual(list.bookings.map((b: any) => b.id), [id]);
  assert.equal((await bot(`/${id}/sent`, "POST")).status, 200);
  assert.equal((await (await bot()).json()).count, 0);
});

test("a booking Grok missed is sent on the next try, signed when Grok gave a signing secret", async () => {
  grokStatus = 503;
  await createBooking(post("/api/bookings", { ...customer, date: addDays(today, 9) }), context());
  await settle();
  assert.equal((await store.bookingsToTell()).length, 1);
  grokStatus = 202;
  const key = Buffer.from("signing key");
  process.env.GROK_BOT_SECRET = `whsec_${key.toString("base64")}`;
  await sendBookingAlerts();
  process.env.GROK_BOT_SECRET = "plain-routine-key";
  assert.equal((await store.bookingsToTell()).length, 0);
  const { headers, raw } = calls.at(-1)!;
  const wanted = createHmac("sha256", key).update(`${headers.get("webhook-id")}.${headers.get("webhook-timestamp")}.${raw}`).digest("base64");
  assert.equal(headers.get("webhook-signature"), `v1,${wanted}`);
});

test("the bot's API needs the key, has a safe test booking, and fits Instagram", async () => {
  assert.equal((await bot("", "GET", "wrong")).status, 401);
  assert.equal(keyMatches("Bearer ", ""), false);
  assert.equal(keyMatches("Bearer short", "short"), false);
  assert.match((await (await bot("?test=1")).json()).bookings[0].message, /TEST, not a real customer/);
  assert.equal((await bot("/not-an-id/sent", "POST")).status, 404);
  assert.ok(Buffer.byteLength(forBot({ ...SAMPLE, notes: "🚗".repeat(500) }).message) <= 1000);
});

test("with Whop connected: a deposit books after payment, then the balance link and a VIP plan work", async () => {
  await store.saveConnection("whop", await providers.whop.connect("whop_key_for_testing_only", `${SITE}/api/webhooks/whop`));
  assert.ok(!JSON.stringify(await store.listAccounts()).includes("testing_only"));
  await store.saveSettings({ ...(await store.getSettings()), charge: "deposit" });
  const report = async (type: string, data: object, secret = "ws_test") => {
    const body = JSON.stringify({ type, data }), stamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", secret).update(`msg_1.${stamp}.${body}`).digest("base64");
    const response = await webhook(post("/api/webhooks/whop", body, { "webhook-id": "msg_1", "webhook-timestamp": stamp, "webhook-signature": `v1,${signature}` }), context({ provider: "whop" }));
    await settle();
    return response.status;
  };
  const find = async (id: string) => ((await store.listBookings()) as any[]).find((b) => b.id === id);

  const booked = await (await createBooking(post("/api/bookings", { ...customer, date: addDays(today, 10) }), context())).json();
  assert.equal(booked.checkoutUrl, "https://whop.test/pay");
  assert.equal(calls.at(-1)!.body.variant.initial_price, 25);
  assert.equal(await find(booked.id), undefined);
  const deposit = { id: "pay_1", total: { amount: 25 }, metadata: { kind: "booking", booking_id: booked.id } };
  assert.equal(await report("payment.succeeded", deposit, "ws_forged"), 400);
  assert.equal(await find(booked.id), undefined);
  assert.equal(await report("payment.succeeded", deposit), 200);
  assert.equal(await report("payment.succeeded", deposit), 200);
  assert.deepEqual([(await find(booked.id)).status, (await find(booked.id)).paid_cents], ["confirmed", 2500]);
  assert.equal(calls.filter((c) => c.url.includes("grok")).length, 1);
  assert.ok(calls.find((c) => c.url.includes("grok"))!.body.booking.message.includes("Paid online: $25"));

  const requestId = await store.addPaymentRequest(booked.id, 21300);
  assert.equal((await pay(new Request(`${SITE}/pay/${requestId}`), context({ id: requestId }))).headers.get("location"), "https://whop.test/pay");
  await report("payment.succeeded", { id: "pay_2", total: { amount: 213 }, metadata: { kind: "balance", booking_id: booked.id, request_id: requestId } });
  assert.equal((await find(booked.id)).paid_cents, 23800);
  assert.match((await pay(new Request(`${SITE}/pay/${requestId}`), context({ id: requestId }))).headers.get("location")!, /pay=done/);

  const { plans } = await (await membership(new Request(`${SITE}/api/membership`), context())).json();
  const join = (agreed: unknown) => membership(post("/api/membership", { ...customer, planId: "vip-clean", agreed }), context());
  assert.equal((await join("on")).status, 409);
  assert.equal((await join(plans[0].terms)).status, 200);
  const order = calls.at(-1)!.body;
  assert.deepEqual([order.variant.renewal_price, order.variant.trial_period_days, order.variant.initial_price], [149, 14, 0]);
  const token = new URL(order.redirect_url).searchParams.get("member")!;
  whopMember = { id: "mem_1", status: "trialing", metadata: order.metadata, cancel_at_period_end: false, current_period_end: "2027-01-07T12:00:00Z" };
  await report("membership.activated", { id: "mem_1" });
  assert.equal((await store.listMembers())[0].status, "trialing");
  whopMember = { ...whopMember, status: "active" };
  await report("payment.succeeded", { id: "pay_3", total: { amount: 149 }, metadata: order.metadata, membership_id: "mem_1" });
  assert.equal(((await store.listPayments()) as any[]).find((p) => p.id === "pay_3").what, "VIP Clean");
  const canceled = await (await membership(new Request(`${SITE}/api/membership/${token}`, { method: "DELETE" }), context({ token }))).json();
  assert.equal(canceled.ending, true);
  assert.ok(calls.some((c) => c.url.endsWith("/memberships/mem_1/cancel")));
  assert.equal((await membership(new Request(`${SITE}/api/membership/${"0".repeat(36)}`), context({ token: "0".repeat(36) }))).status, 404);

  // A client Rey set up by hand is charged first on the day Rey picked.
  const starts_on = addDays(today, 21);
  assert.equal(await store.addInvite({ plan_id: "gone", name: "Test Client", phone: "9515550143", starts_on }), false);
  assert.equal(await store.addInvite({ plan_id: "vip-protect", name: "Test Client", phone: "9515550143", starts_on }), true);
  const [invite] = await store.listInvites();
  assert.deepEqual([invite.starts_on, invite.plan_name, invite.price], [starts_on, "VIP Protect", 249]);
  const open = (id: string) => membership(new Request(`${SITE}/api/membership?invite=${id}`), context());
  const seen = await (await open(invite.id)).json();
  assert.equal(seen.plans.length, 1);
  assert.equal(seen.invite.name, "Test Client");
  assert.ok(seen.plans[0].terms.includes(`$249 on ${longDate(starts_on)}`));
  const accept = (agreed: string) => membership(post("/api/membership", { ...customer, planId: "vip-clean", invite: invite.id, agreed }), context());
  assert.equal((await accept(plans[0].terms)).status, 409, "the self-serve terms don't count for this link");
  assert.equal((await accept(seen.plans[0].terms)).status, 200);
  const invited = calls.at(-1)!.body;
  assert.deepEqual([invited.variant.renewal_price, invited.variant.trial_period_days], [249, 21]);
  assert.equal((await store.listInvites()).length, 1, "still waiting until the card is saved");
  whopMember = { id: "mem_2", status: "trialing", metadata: invited.metadata, cancel_at_period_end: false, current_period_end: `${starts_on}T20:00:00Z` };
  await report("membership.activated", { id: "mem_2" });
  assert.equal((await store.listInvites()).length, 0);
  assert.equal((await open(invite.id)).status, 409);
  assert.equal((await accept(seen.plans[0].terms)).status, 409, "the link works once");
  await store.addInvite({ plan_id: "vip-clean", name: "Test Client", phone: "9515550143", starts_on });
  const [second] = await store.listInvites();
  await store.removeInvite(second.id);
  assert.equal((await open(second.id)).status, 404);
  assert.equal((await open("nonsense")).status, 404);

  await store.forgetConnection("whop");
  assert.equal((await store.getSettings()).charge, "nothing");
});

const auth = (method: string, body: unknown, { cookie = "", origin = SITE, ip = "10.0.0.1" } = {}) =>
  login(new Request(`${SITE}/api/login`, { method, body: JSON.stringify(body), headers: { Origin: origin, Cookie: cookie } }), { ip } as any);
const cookieOf = (response: Response) => response.headers.get("set-cookie")!.split(";")[0];
const adminAs = (cookie: string, method = "GET", resource = "overview", id?: string, origin = SITE) =>
  admin(new Request(`${SITE}/api/admin/${resource}`, { method, headers: { Cookie: cookie, Origin: origin }, body: method === "GET" ? undefined : "{}" }), context({ resource, id }));

test("every admin request is refused without a sign-in", async () => {
  const routes = [["GET", "overview"], ["PUT", "settings"], ["POST", "packages"], ["DELETE", "packages", "simple"], ["PUT", "addons", "headlights"], ["DELETE", "plans", "clean"], ["PUT", "accounts", "stripe"],
    ["DELETE", "accounts", "whop"], ["DELETE", "members", "x"], ["POST", "invites"], ["DELETE", "invites", "x"], ["POST", "payment-requests"], ["PUT", "sections"], ["PUT", "banner"], ["PATCH", "bookings", "x"], ["POST", "time-off"], ["DELETE", "time-off", "1"], ["POST", "messages"]];
  for (const [method, resource, id] of routes)
    for (const cookie of ["", "__Host-rey_admin=", "__Host-rey_admin=made-up"]) assert.equal((await adminAs(cookie, method, resource, id)).status, 401, `${method} ${resource}`);
  assert.equal((await auth("PATCH", { current: "x", password: "another-long-one" })).status, 401);
});

test("Rey's password is set once per code, signs in, changes and signs out", async () => {
  const first = "first-test-password", second = "second-test-password";
  delete process.env.ADMIN_SETUP_CODE;
  assert.equal((await auth("PUT", { code: "", password: first })).status, 503);
  process.env.ADMIN_SETUP_CODE = "a".repeat(32);
  assert.equal((await auth("POST", { username: "Rey", password: "" })).status, 401);
  assert.equal((await auth("PUT", { code: "wrong", password: first })).status, 400);
  assert.equal((await auth("PUT", { code: "a".repeat(32), password: "short" })).status, 400);
  assert.equal((await auth("PUT", { code: "a".repeat(32), password: first })).status, 200);
  assert.equal((await auth("PUT", { code: "a".repeat(32), password: second })).status, 400);

  const [saved] = await store.rows<{ password_hash: string }>("SELECT * FROM admin_login");
  assert.ok(!JSON.stringify(saved).includes(first));
  assert.equal((await auth("POST", { username: "Rey", password: first }, { origin: "https://evil.test" })).status, 403);
  const wrongName = await auth("POST", { username: "Ray", password: first }), wrongPassword = await auth("POST", { username: "Rey", password: second });
  assert.deepEqual([wrongName.status, await wrongName.json()], [wrongPassword.status, await wrongPassword.json()]);

  const signedIn = await auth("POST", { username: " REY ", password: first });
  assert.match(signedIn.headers.get("set-cookie")!, /^__Host-rey_admin=[\w-]{43}; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict$/);
  const phone = cookieOf(signedIn), laptop = cookieOf(await auth("POST", { username: "rey", password: first }));
  assert.equal((await adminAs(phone)).status, 200);
  assert.equal((await adminAs(phone, "PUT", "settings", undefined, "https://evil.test")).status, 403);

  assert.equal((await auth("PATCH", { current: second, password: second }, { cookie: phone })).status, 400);
  const fresh = cookieOf(await auth("PATCH", { current: first, password: second }, { cookie: phone }));
  assert.deepEqual(await Promise.all([phone, laptop, fresh].map(async (c) => (await adminAs(c)).status)), [401, 401, 200]);
  assert.equal((await auth("POST", { username: "Rey", password: first })).status, 401);

  await store.rows("UPDATE admin_sessions SET expires_at = NOW() - INTERVAL '1 second'");
  assert.equal((await adminAs(fresh)).status, 401);
  const last = cookieOf(await auth("POST", { username: "Rey", password: second }));
  await auth("DELETE", {}, { cookie: last });
  assert.equal((await adminAs(last)).status, 401);

  process.env.ADMIN_SETUP_CODE = "b".repeat(32);
  assert.equal((await auth("PUT", { code: "b".repeat(32), password: first })).status, 200);
  assert.equal((await auth("POST", { username: "Rey", password: first })).status, 200);
});

test("wrong guesses run out, even sent all at once, and others can still sign in", async () => {
  const guesses = await Promise.all(Array.from({ length: 12 }, () => auth("POST", { username: "Rey", password: "guess" }, { ip: "10.6.6.6" })));
  assert.ok(guesses.filter((r) => r.status === 401).length <= 8);
  assert.equal((await auth("POST", { username: "Rey", password: "first-test-password" }, { ip: "10.6.6.6" })).status, 429);
  assert.equal((await auth("POST", { username: "Rey", password: "first-test-password" })).status, 200);
});
