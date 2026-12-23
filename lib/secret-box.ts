import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** Locks payment keys before they go in the database. PAYMENTS_SECRET lives only in Netlify's settings, so a copy of the database alone can't open them. */
const lockKey = () => {
  const secret = process.env.PAYMENTS_SECRET ?? "";
  if (secret.length < 32) throw new Error("PAYMENTS_SECRET is missing or shorter than 32 characters");
  return createHash("sha256").update(secret).digest();
};

export function lock(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", lockKey(), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function unlock(sealed: string): string {
  const all = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", lockKey(), all.subarray(0, 12));
  decipher.setAuthTag(all.subarray(12, 28));
  return Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]).toString("utf8");
}
