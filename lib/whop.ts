import { createHmac, timingSafeEqual } from "node:crypto";
import { ProviderError, type Change, type Connection, type MemberStatus, type Provider } from "./payments.ts";

// Pinned to the version these shapes were written against (Whop's own SDK 2.8.1).
const VERSION = "2026-11-13-1";
const EVENTS = ["payment.succeeded", "payment.failed", "membership.activated", "membership.updated", "membership.deactivated", "membership.cancel_at_period_end_changed"];
const base = () => (process.env.WHOP_SANDBOX === "1" ? "https://sandbox-api.whop.com/api/v1" : "https://api.whop.com/api/v1");

class WhopError extends Error {
  status: number;
  constructor(status: number) { super(`Whop answered ${status}`); this.status = status; }
}

async function call(key: string, method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${base()}/${path}`, {
    method, signal: AbortSignal.timeout(8000), body: body === undefined ? undefined : JSON.stringify(body),
    headers: { Authorization: `Bearer ${key}`, "Api-Version-Date": VERSION, "Content-Type": "application/json" },
  });
  if (!response.ok) throw new WhopError(response.status);
  return response.json().catch(() => ({}));
}

const STATUS: Record<string, MemberStatus> = {
  trialing: "trialing", active: "active", canceling: "active", completed: "active", past_due: "past_due", unresolved: "past_due", canceled: "canceled", expired: "canceled",
};
const textTags = (metadata: unknown) => Object.fromEntries(Object.entries((metadata ?? {}) as object).map(([k, v]) => [k, String(v)]));

async function memberChange(c: Connection, id: string): Promise<Change[]> {
  const m = await call(c.key, "GET", `memberships/${encodeURIComponent(id)}`);
  const status = STATUS[m.status];
  if (!status) return [];
  return [{ type: "member", tags: textTags(m.metadata), subscriptionId: m.id, status, ending: status !== "canceled" && Boolean(m.cancel_at_period_end), nextCharge: status === "canceled" ? null : m.current_period_end ?? null }];
}

function signatureOk(secret: string, headers: Headers, body: string): boolean {
  const id = headers.get("webhook-id") ?? "", stamp = headers.get("webhook-timestamp") ?? "";
  if (!id || Math.abs(Date.now() / 1000 - Number(stamp)) > 300 || !stamp) return false;
  // Whop signs with the secret exactly as issued, "ws_" included.
  const wanted = createHmac("sha256", secret).update(`${id}.${stamp}.${body}`).digest();
  return (headers.get("webhook-signature") ?? "").split(" ").some((part) => {
    const given = Buffer.from(part.replace(/^v1,/, ""), "base64");
    return part.startsWith("v1,") && given.length === wanted.length && timingSafeEqual(given, wanted);
  });
}

async function purchase(c: Connection, variant: object, tags: object, redirect: string): Promise<string> {
  const made = await call(c.key, "POST", "checkout_configurations", {
    metadata: tags, redirect_url: redirect, variant: { currency: "usd", visibility: "hidden", unlimited_stock: true, product_id: c.productId, ...variant },
  });
  if (!made.purchase_url) throw new Error("Whop sent no checkout page");
  return made.purchase_url;
}

export const whop: Provider = {
  keyLooksRight: (key) => /^[\w.-]{20,400}$/.test(key) && !/^(sk|rk|pk)_(live|test)_/.test(key),

  async connect(key, webhookUrl) {
    try {
      const account = await call(key, "GET", "accounts/me");
      const product = await call(key, "POST", "products", { account_id: account.id, title: "ReyisMobile detailing", visibility: "hidden" });
      const hook = await call(key, "POST", "webhooks", { url: webhookUrl, events: EVENTS, api_version_date: VERSION, title: "ReyisMobile website" });
      if (!hook.webhook_secret || !product.id) throw new Error("Whop left out the webhook secret or product");
      return { key, webhookId: hook.id, webhookSecret: hook.webhook_secret, live: process.env.WHOP_SANDBOX !== "1", accountName: account.title ?? "", productId: product.id };
    } catch (error) {
      const status = error instanceof WhopError ? error.status : 0;
      if (status === 401) throw new ProviderError("Whop didn’t accept that key. Copy it again and paste the whole thing.");
      if (status === 403) throw new ProviderError("That key is missing a permission. In Whop, give it access to checkout, products, payments, members and webhooks.");
      console.error("Whop connect failed", status || (error as Error).name);
      throw new ProviderError("Whop didn’t finish connecting. Try again in a minute.");
    }
  },

  async disconnect(c) {
    await call(c.key, "DELETE", `webhooks/${encodeURIComponent(c.webhookId)}`);
  },

  checkout: (c, o) => purchase(c, { billing_type: "one_time", initial_price: o.cents / 100, title: o.title.slice(0, 80) }, o.tags, o.successUrl),

  // Without free days, the first charge is initial_price plus renewal_price, so initial_price stays 0.
  subscribe: (c, s) => purchase(c, {
    billing_type: "renewal", initial_price: 0, renewal_price: s.price, billing_period: 30, title: s.title.slice(0, 80), ...(s.freeDays ? { trial_period_days: s.freeDays } : {}),
  }, s.tags, s.successUrl),

  async cancel(c, id) {
    await call(c.key, "POST", `memberships/${encodeURIComponent(id)}/cancel`, { cancel_at_period_end: true });
  },

  async readWebhook(c, headers, body) {
    if (!signatureOk(c.webhookSecret, headers, body)) return null;
    const event = JSON.parse(body);
    const data = event.data ?? {};
    if (String(event.type).startsWith("membership.")) return memberChange(c, data.id);
    const tags = textTags(data.metadata);
    // A one-time payment also has a Whop "membership". Only VIP signups count as members here.
    const subscriptionId: string | null = tags.kind === "member" || (!tags.kind && data.membership_id) ? data.membership_id ?? null : null;
    const cents = Math.round(Number(data.total?.amount ?? 0) * 100);
    const paid: Change[] = event.type === "payment.succeeded" && cents > 0 ? [{ type: "paid", paymentId: data.id, cents, tags, subscriptionId }] : [];
    return [...paid, ...(subscriptionId ? await memberChange(c, subscriptionId) : [])];
  },
};
