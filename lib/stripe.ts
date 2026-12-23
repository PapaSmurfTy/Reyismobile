import Stripe from "stripe";
import { ProviderError, type Change, type Connection, type MemberStatus, type Provider, type Signup } from "./payments.ts";

const EVENTS = [
  "checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired",
  "customer.subscription.updated", "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed",
] as const;
const PERMISSIONS = "Checkout Sessions, Customers, Products, Prices, Subscriptions and Webhook Endpoints";
const client = (key: string) => new Stripe(key, { maxNetworkRetries: 1, timeout: 8000 });

const STATUS: Partial<Record<Stripe.Subscription.Status, MemberStatus>> = {
  trialing: "trialing", active: "active", past_due: "past_due", unpaid: "past_due", paused: "past_due", canceled: "canceled", incomplete_expired: "canceled",
};
const day = (seconds: number | null | undefined) => (seconds ? new Date(seconds * 1000).toISOString() : null);
const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : x?.id ?? null);

/** Stripe takes an exact end only when it's at least 48 hours away. Closer than that, it counts days from when the card is saved. */
export function trial({ freeDays, startsOn }: Pick<Signup, "freeDays" | "startsOn">, now = Date.now()) {
  if (!freeDays) return {};
  // Midday in Riverside, so the charge lands on the chosen day all year.
  const middayAt = startsOn ? Date.parse(`${startsOn}T20:00:00Z`) : 0;
  return middayAt > now + 49 * 3_600_000 ? { trial_end: middayAt / 1000 } : { trial_period_days: freeDays };
}

/** Always reads the subscription fresh, because webhooks can arrive out of order. */
async function memberChange(api: Stripe, id: string): Promise<Change[]> {
  const s = await api.subscriptions.retrieve(id);
  const status = STATUS[s.status];
  if (!status) return [];
  const ending = status !== "canceled" && (s.cancel_at_period_end || s.cancel_at !== null);
  return [{ type: "member", tags: s.metadata, subscriptionId: s.id, status, ending, nextCharge: status === "canceled" ? null : day(s.items.data[0]?.current_period_end) }];
}

export const stripe: Provider = {
  keyLooksRight: (key) => /^(sk|rk)_(live|test)_[A-Za-z0-9]{16,}$/.test(key),

  async connect(key, webhookUrl) {
    const api = client(key);
    try {
      await Promise.all([api.checkout.sessions.list({ limit: 1 }), api.subscriptions.list({ limit: 1 })]);
      const hook = await api.webhookEndpoints.create({ url: webhookUrl, enabled_events: [...EVENTS], api_version: Stripe.API_VERSION as Stripe.WebhookEndpointCreateParams.ApiVersion, description: "ReyisMobile website" });
      return { key, webhookId: hook.id, webhookSecret: hook.secret!, live: key.includes("_live_"), accountName: "", productId: "" };
    } catch (error) {
      if (error instanceof Stripe.errors.StripeAuthenticationError) throw new ProviderError("Stripe didn’t accept that key. Copy it again and paste the whole thing.");
      if (error instanceof Stripe.errors.StripePermissionError) throw new ProviderError(`That key is missing a permission. Set ${PERMISSIONS} to Write.`);
      console.error("Stripe connect failed", (error as Error).name);
      throw new ProviderError("Stripe didn’t answer. Try again in a minute.");
    }
  },

  async disconnect(c) {
    await client(c.key).webhookEndpoints.del(c.webhookId);
  },

  async checkout(c, o) {
    const session = await client(c.key).checkout.sessions.create({
      mode: "payment", metadata: o.tags, payment_intent_data: { metadata: o.tags, description: o.title },
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: o.cents, product_data: { name: o.title } } }],
      ...(o.expiresInMinutes ? { expires_at: Math.floor(Date.now() / 1000) + o.expiresInMinutes * 60 } : {}),
      success_url: o.successUrl, cancel_url: o.cancelUrl,
    });
    return session.url!;
  },

  async subscribe(c, s) {
    const session = await client(c.key).checkout.sessions.create({
      mode: "subscription", metadata: s.tags,
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: s.price * 100, recurring: { interval: "month" }, product_data: { name: s.title } } }],
      subscription_data: { metadata: s.tags, ...trial(s) },
      success_url: s.successUrl, cancel_url: s.cancelUrl,
    });
    return session.url!;
  },

  async cancel(c, id) {
    await client(c.key).subscriptions.update(id, { cancel_at_period_end: true });
  },

  async readWebhook(c, headers, body) {
    const api = client(c.key);
    let event: Stripe.Event;
    try {
      event = await api.webhooks.constructEventAsync(body, headers.get("stripe-signature") ?? "", c.webhookSecret);
    } catch {
      return null;
    }
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        const subscription = idOf(session.subscription);
        // Subscription charges are counted from their invoices instead.
        if (subscription) return memberChange(api, subscription);
        if (session.payment_status !== "paid") return [];
        return [{ type: "paid", paymentId: idOf(session.payment_intent) ?? session.id, cents: session.amount_total ?? 0, tags: session.metadata ?? {}, subscriptionId: null }];
      }
      case "checkout.session.expired":
        return [{ type: "abandoned", tags: event.data.object.metadata ?? {} }];
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        return memberChange(api, event.data.object.id);
      case "invoice.paid":
      case "invoice.payment_failed": {
        const invoice = event.data.object;
        const details = invoice.parent?.subscription_details;
        const subscription = idOf(details?.subscription);
        if (!subscription) return [];
        const paid: Change[] = event.type === "invoice.paid" && invoice.amount_paid > 0
          ? [{ type: "paid", paymentId: invoice.id!, cents: invoice.amount_paid, tags: details?.metadata ?? {}, subscriptionId: subscription }] : [];
        return [...paid, ...(await memberChange(api, subscription))];
      }
      default:
        return [];
    }
  },
};
