import deploy from "../../public/deploy.json";

const ROUTES = new Set([
  "GET /v1/roles",
  "GET /v1/leaderboard",
  "POST /v1/leaderboard/roll",
  "POST /v1/access",
  "POST /v1/games/hex-match",
  "POST /v1/avatar",
  "POST /v1/join",
  "POST /v1/roles/save",
  "POST /v1/roles/delete",
  "POST /v1/roles/check",
  "POST /v1/raffles/open",
  "POST /v1/points",
  "POST /v1/rooms",
  "POST /v1/points/adjust",
  "POST /v1/stage/open",
  "POST /v1/stage/claim",
  "POST /v1/audience/draws",
  "POST /v1/members",
  "POST /v1/analytics",
]);

export function botOrigin(): string {
  const fromEnv = (process.env.BOT_PUBLIC_URL || "").replace(/\/$/, "");
  const fromFile = typeof deploy.botUrl === "string" ? deploy.botUrl.replace(/\/$/, "") : "";
  return fromEnv || fromFile;
}

export async function forwardBot(input: { method: "GET" | "POST"; path: string; body: unknown }): Promise<{
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
}> {
  if (!ROUTES.has(`${input.method} ${input.path}`)) {
    return { ok: false, status: 404, body: { error: "Unknown bot route." } };
  }
  const base = botOrigin();
  if (!base.startsWith("https://")) return { ok: false, status: 0, body: { error: "The bot URL is not set." } };
  const res = await fetch(`${base}${input.path}`, {
    method: input.method,
    headers: input.method === "POST" ? { "content-type": "application/json" } : undefined,
    body: input.method === "POST" ? JSON.stringify(input.body ?? {}) : undefined,
  }).catch(() => null);
  if (!res) return { ok: false, status: 0, body: { error: "The bot did not answer." } };
  const parsed = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { ok: res.ok, status: res.status, body: parsed && typeof parsed === "object" ? parsed : {} };
}
