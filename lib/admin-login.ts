import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { rows } from "./store.ts";

/** Rey's username. Capital letters don't matter. The password is never in the code, only its hash is in the database. */
const USERNAME = "rey";
const COOKIE = "__Host-rey_admin";
const SESSION_DAYS = 30;
const TRIES_PER_VISITOR = 8; // in 15 minutes
const TRIES_IN_TOTAL = 100; // in an hour, from everyone together
export const MIN_PASSWORD = 10;

const fingerprint = (text: string) => createHash("sha256").update(text).digest("hex");
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

const stretch = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) =>
  scrypt(password.normalize("NFKC"), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key))));

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}:${(await stretch(password, salt)).toString("base64")}`;
}

async function passwordMatches(password: string) {
  const [saved] = await rows<{ password_hash: string }>("SELECT password_hash FROM admin_login WHERE id = 1");
  const [salt, key] = (saved?.password_hash ?? ":").split(":").map((part) => Buffer.from(part, "base64"));
  return same(await stretch(password, salt), key);
}

/** Counts this try before checking it, so many guesses sent at once can't slip past the limit. */
export async function tooManyTries(ip: string) {
  const visitor = fingerprint(ip);
  await rows("DELETE FROM login_tries WHERE tried_at < NOW() - INTERVAL '1 hour'");
  await rows("INSERT INTO login_tries (visitor) VALUES ($1)", [visitor]);
  const [count] = await rows<{ mine: number; everyone: number }>(
    "SELECT COUNT(*) FILTER (WHERE visitor = $1 AND tried_at > NOW() - INTERVAL '15 minutes')::int AS mine, COUNT(*)::int AS everyone FROM login_tries", [visitor]);
  return count.mine > TRIES_PER_VISITOR || count.everyone > TRIES_IN_TOTAL;
}
const forgetTries = (ip: string) => rows("DELETE FROM login_tries WHERE visitor = $1", [fingerprint(ip)]);

const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`;
export const NO_COOKIE = cookie("", 0);

async function startSession(ip: string) {
  const token = randomBytes(32).toString("base64url");
  await rows("DELETE FROM admin_sessions WHERE expires_at < NOW()");
  await rows("INSERT INTO admin_sessions (token_hash, expires_at) VALUES ($1, NOW() + $2 * INTERVAL '1 day')", [fingerprint(token), SESSION_DAYS]);
  await forgetTries(ip);
  return cookie(token, SESSION_DAYS * 86400);
}

const tokenIn = (req: Request) =>
  (req.headers.get("cookie") ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

export async function isSignedIn(req: Request) {
  const token = tokenIn(req);
  if (!token) return false;
  return (await rows("SELECT 1 FROM admin_sessions WHERE token_hash = $1 AND expires_at > NOW()", [fingerprint(token)])).length === 1;
}

/** Returns the sign-in cookie, or null when the username or password is wrong. */
export async function signIn(username: unknown, password: string, ip: string) {
  // The password is checked even for a wrong username, so both take the same time.
  const matches = await passwordMatches(password);
  return matches && String(username ?? "").trim().toLowerCase() === USERNAME ? startSession(ip) : null;
}

export async function signOut(req: Request) {
  const token = tokenIn(req);
  if (token) await rows("DELETE FROM admin_sessions WHERE token_hash = $1", [fingerprint(token)]);
}

/** Changing the password signs out every other phone and computer. */
export async function changePassword(current: string, next: string, ip: string) {
  if (!(await passwordMatches(current))) return null;
  await rows("UPDATE admin_login SET password_hash = $1, updated_at = NOW() WHERE id = 1", [await hashPassword(next)]);
  await rows("DELETE FROM admin_sessions");
  return startSession(ip);
}

export const setupIsReady = () => (process.env.ADMIN_SETUP_CODE ?? "").length >= 24;

/** Sets the first password, or a forgotten one, with the code from Netlify's settings. Each code works once. */
export async function setPassword(code: string, next: string, ip: string) {
  const used = fingerprint(process.env.ADMIN_SETUP_CODE!);
  if (!same(Buffer.from(fingerprint(code.trim())), Buffer.from(used))) return null;
  const saved = await rows(
    `INSERT INTO admin_login (password_hash, used_setup_code) VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash, used_setup_code = EXCLUDED.used_setup_code, updated_at = NOW()
     WHERE admin_login.used_setup_code <> EXCLUDED.used_setup_code RETURNING 1`, [await hashPassword(next), used]);
  if (!saved.length) return null;
  await rows("DELETE FROM admin_sessions");
  return startSession(ip);
}
