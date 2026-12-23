import type { Config, Context } from "@netlify/functions";
import { changePassword, isSignedIn, MIN_PASSWORD, NO_COOKIE, setPassword, setupIsReady, signIn, signOut, tooManyTries } from "../../lib/admin-login.ts";
import { fromThisSite, json, problem, readJson } from "../../lib/http.ts";

const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 200) : "");
const withCookie = (cookie: string) => {
  const response = json({ ok: true });
  response.headers.set("Set-Cookie", cookie);
  return response;
};

/** POST signs in, DELETE signs out, PATCH changes the password, PUT sets it with the setup code. */
export default async (req: Request, context: Context) => {
  if (!fromThisSite(req)) return problem("Open the login page and try again.", 403);
  if (req.method === "DELETE") {
    await signOut(req);
    return withCookie(NO_COOKIE);
  }

  const body = await readJson(req);
  const password = text(body?.password);
  if (req.method === "PATCH" && !(await isSignedIn(req))) return problem("Log in first.", 401);
  if (req.method === "PUT" && !setupIsReady()) return problem("Setting a password is switched off right now.", 503);
  if (req.method !== "POST" && password.length < MIN_PASSWORD) return problem(`Use at least ${MIN_PASSWORD} characters.`, 400);
  if (await tooManyTries(context.ip)) return problem("Too many tries. Wait 15 minutes.", 429);

  if (req.method === "POST") {
    const cookie = await signIn(body?.username, password, context.ip);
    return cookie ? withCookie(cookie) : problem("That username or password isn’t right.", 401);
  }
  if (req.method === "PATCH") {
    const cookie = await changePassword(text(body?.current), password, context.ip);
    return cookie ? withCookie(cookie) : problem("Your current password isn’t right.", 400);
  }
  const cookie = await setPassword(text(body?.code), password, context.ip);
  return cookie ? withCookie(cookie) : problem("That setup code is wrong or already used.", 400);
};

export const config: Config = {
  path: "/api/login",
  method: ["POST", "PUT", "PATCH", "DELETE"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 20 },
};
