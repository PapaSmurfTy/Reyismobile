export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export const isUuid = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
export const problem = (error: string, status: number) => json({ error }, status);
export const readJson = async (req: Request): Promise<any> => {
  try { return await req.json(); } catch { return null; }
};
/** Stops other websites from sending requests with Rey's sign-in. */
export const fromThisSite = (req: Request) => req.headers.get("origin") === new URL(req.url).origin;
