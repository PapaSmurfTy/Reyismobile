export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export const problem = (error: string, status: number) => json({ error }, status);
export const readJson = async (req: Request): Promise<any> => {
  try { return await req.json(); } catch { return null; }
};
