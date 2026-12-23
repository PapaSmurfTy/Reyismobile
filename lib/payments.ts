import type { ProviderName } from "./plans.ts";
import { stripe } from "./stripe.ts";
import { whop } from "./whop.ts";

/** What a connected account needs. Kept encrypted in the database. */
export type Connection = { key: string; webhookId: string; webhookSecret: string; live: boolean; accountName: string; productId: string };
export type MemberStatus = "trialing" | "active" | "past_due" | "canceled";
export type Tags = Record<string, string>;

/** What a provider told us, in the same shape for Stripe and Whop. */
export type Change =
  | { type: "paid"; paymentId: string; cents: number; tags: Tags; subscriptionId: string | null }
  | { type: "abandoned"; tags: Tags }
  | { type: "member"; tags: Tags; subscriptionId: string; status: MemberStatus; nextCharge: string | null; ending: boolean };

export type Order = { cents: number; title: string; tags: Tags; successUrl: string; cancelUrl: string; expiresInMinutes?: number };
/** startsOn is the exact day of the first charge, when Rey picked one. freeDays always matches it. */
export type Signup = { price: number; freeDays: number; startsOn?: string; title: string; tags: Tags; successUrl: string; cancelUrl: string };

export type Provider = {
  keyLooksRight(key: string): boolean;
  /** Checks the key and sets up the webhook. Throws a ProviderError Rey can read. */
  connect(key: string, webhookUrl: string): Promise<Connection>;
  disconnect(c: Connection): Promise<void>;
  /** Both return the address of the provider's own payment page. */
  checkout(c: Connection, order: Order): Promise<string>;
  subscribe(c: Connection, signup: Signup): Promise<string>;
  /** Stops future charges. The member keeps what they've paid for. */
  cancel(c: Connection, subscriptionId: string): Promise<void>;
  /** Null means the signature is wrong. */
  readWebhook(c: Connection, headers: Headers, body: string): Promise<Change[] | null>;
};

/** Its message is safe to show. It never contains the key. */
export class ProviderError extends Error {}

export const providers: Record<ProviderName, Provider> = { stripe, whop };
export const isProvider = (name: unknown): name is ProviderName => name === "stripe" || name === "whop";
