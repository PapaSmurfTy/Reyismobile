import type { Config, Context } from "@netlify/functions";
import { isSignedIn } from "../../lib/admin-login.ts";
import { usPhone } from "../../lib/booking-input.ts";
import { fromThisSite, isUuid, json, problem, readJson } from "../../lib/http.ts";
import { parseAddon, parseBanner, parsePackage, parseSections } from "../../lib/catalog-input.ts";
import { isProvider, ProviderError, providers } from "../../lib/payments.ts";
import { parseInvite, parsePlan, PROVIDERS } from "../../lib/plans.ts";
import { riversideNow } from "../../lib/schedule.ts";
import { lock } from "../../lib/secret-box.ts";
import * as store from "../../lib/store.ts";

const STAMP = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const isWhole = (n: unknown, min: number, max: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
const STATUSES = ["confirmed", "done", "canceled"];
const CHARGES = ["nothing", "deposit", "full"];

async function overview() {
  await store.releaseExpiredHolds();
  const [settings, bookings, timeOff, messages, catalog, banner, accounts, plans, members, payments, invites] = await Promise.all([
    store.getSettings(), store.listBookings(), store.listTimeOff(riversideNow().slice(0, 10)), store.listMessages(), store.getCatalog(), store.getBanner(),
    store.listAccounts(), store.getPlans(), store.listMembers(), store.listPayments(), store.listInvites()]);
  return json({ settings, bookings, timeOff, messages, ...catalog, banner, accounts, plans, members, payments, invites });
}

async function updateSettings(body: any) {
  const cents = body?.deposit_cents;
  if (!Number.isInteger(cents) || cents < 100 || cents > 50000) return problem("Pick a deposit between $1 and $500.", 400);
  if (!CHARGES.includes(body.charge)) return problem("Pick what customers pay when they book.", 400);
  const connected = (await store.listAccounts()).map((a) => a.provider);
  const provider = isProvider(body.payment_provider) && connected.includes(body.payment_provider) ? body.payment_provider : null;
  if (!provider && (connected.length || body.charge !== "nothing")) return problem("Connect Stripe or Whop first.", 409);
  if (!isWhole(body.break_minutes, 0, 240)) return problem("Pick a break from 0 to 240 minutes.", 400);
  await store.saveSettings({ charge: body.charge, payment_provider: provider, deposit_cents: cents, break_minutes: body.break_minutes });
  return json({ ok: true });
}

/** Rey pastes his own key. It's checked, encrypted and never sent back to any page. */
async function connectAccount(req: Request, name: string | undefined, body: any) {
  if (!isProvider(name)) return problem("Not found.", 404);
  const key = String(body?.key ?? "").trim();
  if (!providers[name].keyLooksRight(key)) return problem(`That doesn’t look like a ${PROVIDERS[name]} key. ${name === "stripe" ? "It starts with rk_live_ or sk_live_." : "Copy the whole key from Whop’s Developer page."}`, 400);
  try {
    lock("ready?");
  } catch (error) {
    console.error((error as Error).message);
    return problem("The site isn’t ready to store payment keys yet. Ask PrimeSites to finish that step.", 503);
  }
  const old = await store.getConnection(name).catch(() => null);
  try {
    await store.saveConnection(name, await providers[name].connect(key, `${new URL(req.url).origin}/api/webhooks/${name}`));
  } catch (error) {
    if (error instanceof ProviderError) return problem(error.message, 400);
    throw error;
  }
  if (old) await providers[name].disconnect(old).catch(() => {});
  return json({ ok: true });
}

async function disconnectAccount(name: string | undefined) {
  if (!isProvider(name)) return problem("Not found.", 404);
  const billed = (await store.listMembers()).filter((m) => m.provider === name && m.status !== "canceled" && !m.ending).length;
  if (billed) return problem(`${PROVIDERS[name]} still bills ${billed} VIP ${billed === 1 ? "member" : "members"}. Cancel their plans first, or keep it connected.`, 409);
  const connection = await store.getConnection(name).catch(() => null);
  if (connection) await providers[name].disconnect(connection).catch(() => {});
  await store.forgetConnection(name);
  return json({ ok: true });
}

async function cancelMember(id: string | undefined) {
  const member = isUuid(id) ? await store.getMember("id", id!) : null;
  if (!member?.subscription_id || member.status === "canceled") return problem("That plan isn’t active.", 409);
  const connection = await store.getConnection(member.provider);
  if (!connection) return problem(`Connect ${PROVIDERS[member.provider]} again to cancel this plan.`, 409);
  try {
    await providers[member.provider].cancel(connection, member.subscription_id);
  } catch (error) {
    console.error("Plan cancel failed", (error as Error).message);
    return problem(`${PROVIDERS[member.provider]} didn’t cancel it. Try again, or cancel it there.`, 502);
  }
  await store.markEnding(member.id);
  return json({ ok: true });
}

/** The client adds their own card from a private link, so Rey never handles card numbers. */
async function inviteMember(body: any) {
  if (!(await store.getSettings()).payment_provider) return problem("Connect Stripe or Whop first.", 409);
  const parsed = parseInvite(body, riversideNow().slice(0, 10));
  if (!parsed.ok) return problem(parsed.error, 400);
  return (await store.addInvite(parsed.value)) ? json({ ok: true }) : problem("That plan was deleted. Pick another one.", 409);
}

async function askForPayment(req: Request, bookingId: unknown, cents: unknown) {
  if (!isUuid(bookingId)) return problem("Unknown booking.", 400);
  if (!isWhole(cents, 100, 500000)) return problem("Pick an amount from $1 to $5,000.", 400);
  if (!(await store.getSettings()).payment_provider) return problem("Connect Stripe or Whop first.", 409);
  return json({ url: `${new URL(req.url).origin}/pay/${await store.addPaymentRequest(bookingId, cents as number)}` });
}

async function editCatalog(method: string, table: "packages" | "addons" | "plans", id: string | undefined, body: any) {
  if (id !== undefined && !/^[a-z0-9-]{1,40}$/.test(id)) return problem("Not found.", 404);
  if (id && method === "DELETE") await store.deleteItem(table, id);
  else if (id && method === "PATCH" && (body?.move === 1 || body?.move === -1)) await store.moveItem(table, id, body.move);
  else if ((id && method === "PUT") || (!id && method === "POST")) {
    if (table === "packages") {
      const parsed = parsePackage(body);
      if (!parsed.ok) return problem(parsed.error, 400);
      await store.savePackage(id ?? null, parsed.value);
    } else if (table === "plans") {
      const parsed = parsePlan(body);
      if (!parsed.ok) return problem(parsed.error, 400);
      await store.savePlan(id ?? null, parsed.value);
    } else {
      const parsed = parseAddon(body);
      if (!parsed.ok) return problem(parsed.error, 400);
      await store.saveAddon(id ?? null, parsed.value);
    }
  } else return problem("Not found.", 404);
  return json({ ok: true });
}

export default async (req: Request, context: Context) => {
  if (!(await isSignedIn(req))) return problem("Log in first.", 401);
  if (req.method !== "GET" && !fromThisSite(req)) return problem("Open the admin and try again.", 403);

  const { resource, id } = context.params;
  const route = `${req.method} ${resource}`;
  if (route === "GET overview") return overview();

  const body = await readJson(req);
  if (route === "PUT settings") return updateSettings(body);
  if (resource === "packages" || resource === "addons" || resource === "plans") return editCatalog(req.method, resource, id, body);
  if (route === "PUT accounts") return connectAccount(req, id, body);
  if (route === "DELETE accounts") return disconnectAccount(id);
  if (route === "DELETE members") return cancelMember(id);
  if (route === "POST invites") return inviteMember(body);
  if (route === "DELETE invites" && isUuid(id)) {
    await store.removeInvite(id!);
    return json({ ok: true });
  }
  if (route === "POST payment-requests") return askForPayment(req, body?.booking_id, body?.cents);
  if (route === "PUT sections") {
    const parsed = parseSections(body);
    if (!parsed.ok) return problem(parsed.error, 400);
    await store.saveSections(parsed.value);
    return json({ ok: true });
  }
  if (route === "PUT banner") {
    const parsed = parseBanner(body);
    if (!parsed.ok) return problem(parsed.error, 400);
    await store.saveBanner(parsed.value);
    return json({ ok: true });
  }
  if (route === "PATCH bookings") {
    if (isUuid(id) && typeof body?.in_detailermade === "boolean") {
      await store.setInDetailermade(id!, body.in_detailermade);
      return json({ ok: true });
    }
    if (isUuid(id) && body?.break_minutes !== undefined) {
      if (!isWhole(body.break_minutes, 0, 240)) return problem("Pick a break from 0 to 240 minutes.", 400);
      return (await store.setBreak(id!, body.break_minutes)) ? json({ ok: true }) : problem("That break runs into the next job.", 409);
    }
    if (!isUuid(id) || !STATUSES.includes(body?.status)) return problem("Unknown booking or status.", 400);
    return (await store.setBookingStatus(id!, body.status)) ? json({ ok: true }) : problem("Another job is already on that time.", 409);
  }
  if (route === "POST time-off") {
    const { starts_at, ends_at } = body ?? {};
    const valid = [starts_at, ends_at].every((t) => STAMP.test(t ?? "") && !Number.isNaN(Date.parse(`${t}:00Z`)));
    if (!valid || ends_at <= starts_at) return problem("The end time has to be after the start time.", 400);
    await store.addTimeOff(starts_at, ends_at);
    return json({ ok: true });
  }
  if (route === "DELETE time-off" && /^\d+$/.test(id ?? "")) {
    await store.removeTimeOff(Number(id));
    return json({ ok: true });
  }
  if (route === "POST messages") {
    const phone = usPhone(body?.phone);
    const text = String(body?.body ?? "").trim().slice(0, 1000);
    if (!phone || !text) return problem("Write a message first.", 400);
    await store.logMessage(phone, isUuid(body.booking_id ?? "") ? body.booking_id : null, text);
    return json({ ok: true });
  }
  return problem("Not found.", 404);
};

export const config: Config = { path: ["/api/admin/:resource", "/api/admin/:resource/:id"] };
