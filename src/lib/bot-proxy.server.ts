import { BOT_URL } from "./bot-url.server";

const ROUTES = new Set([
  "POST /v1/games/daily-fortune",
  "GET /v1/roles",
  "GET /v1/leaderboard",
  "POST /v1/leaderboard/roll",
  "POST /v1/access",
  "POST /v1/avatar",
  "POST /v1/join",
  "POST /v1/roles/save",
  "POST /v1/roles/delete",
  "POST /v1/roles/check",
  "POST /v1/raffles/open",
  "GET /v1/raffles",
  "POST /v1/raffles/staff",
  "POST /v1/raffles/save",
  "POST /v1/raffles/buy",
  "POST /v1/raffles/draw",
  "POST /v1/raffles/remove",
  "POST /v1/points",
  "POST /v1/rooms",
  "POST /v1/points/adjust",
  "POST /v1/runs/start",
  "POST /v1/scores",
  "POST /v1/game-board",
  "POST /v1/scores/reset",
  "POST /v1/dg/rooms/list",
  "POST /v1/dg/rooms/set",
  "POST /v1/handoff/new",
  "POST /v1/handoff/take",
  "POST /v1/games/reels",
  "POST /v1/games/table",
  "POST /v1/stage/open",
  "POST /v1/stage/claim",
  "POST /v1/audience/draws",
  "POST /v1/members",
  "POST /v1/analytics",
  "POST /v1/weekly-winners",
  "POST /v1/ip-log",
  "POST /v1/bans/lift",
  "POST /v1/bans/set",
]);

export function botOrigin(): string {
  const fromEnv = (process.env.BOT_PUBLIC_URL || "").replace(/\/$/, "");
  const fromFile = BOT_URL.replace(/\/$/, "");
  return fromEnv || fromFile;
}

export async function forwardBot(input: { method: "GET" | "POST"; path: string; body: unknown; ip?: string }): Promise<{
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
}> {
  if (!ROUTES.has(`${input.method} ${input.path}`)) {
    return { ok: false, status: 404, body: { error: "Unknown bot route." } };
  }
  const base = botOrigin();
  if (!base.startsWith("https://")) return { ok: false, status: 0, body: { error: "The bot URL is not set." } };
  const headers: Record<string, string> = {};
  if (input.method === "POST") headers["content-type"] = "application/json";
  const token = (process.env.BOT_API_TOKEN || "").trim();
  if (token) headers.authorization = `Bearer ${token}`;
  if (input.ip) headers["x-rd-client-ip"] = input.ip;
  const res = await fetch(`${base}${input.path}`, {
    method: input.method,
    headers: Object.keys(headers).length ? headers : undefined,
    body: input.method === "POST" ? JSON.stringify(input.body ?? {}) : undefined,
  }).catch(() => null);
  if (!res) return { ok: false, status: 0, body: { error: "The bot did not answer." } };
  const parsed = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const body = parsed && typeof parsed === "object" ? parsed : {};
  if (res.status === 401 && body.error === "unauthorized") {
    // The bot's lock (BOT_REQUIRE_TOKEN) refused this call. Say which side is wrong.
    body.error = token
      ? "The bot rejected this website's BOT_API_TOKEN. The website and Heroku values do not match."
      : "This website cannot see BOT_API_TOKEN. Add it to the published app's secrets, then publish again.";
  }
  return { ok: res.ok, status: res.status, body };
}
