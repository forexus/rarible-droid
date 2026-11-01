import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

export type BotReply = { ok: boolean; status: number; json: string };

function clientAddress(): string {
  try {
    const headers = getRequest()?.headers;
    if (!headers) return "";
    return [headers.get("cf-connecting-ip"), headers.get("x-real-ip"), headers.get("x-forwarded-for")]
      .filter((value): value is string => !!value)
      .join(",");
  } catch {
    return "";
  }
}

export const callBot = createServerFn({ method: "POST" })
  .validator((input: unknown): { method: "GET" | "POST"; path: string; body: unknown } => {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    const method = raw.method === "GET" ? "GET" : "POST";
    const path = typeof raw.path === "string" ? raw.path : "";
    if (!path.startsWith("/v1/") || path.includes("..")) throw new Error("Unknown bot route.");
    return { method, path, body: raw.body ?? null };
  })
  .handler(async ({ data }): Promise<BotReply> => {
    const { forwardBot } = await import("./bot-proxy.server");
    const reply = await forwardBot({ ...data, ip: clientAddress() });
    return { ok: reply.ok, status: reply.status, json: JSON.stringify(reply.body) };
  });

export async function askBot(method: "GET" | "POST", path: string, payload?: Record<string, unknown>) {
  const reply = await callBot({ data: { method, path, body: payload ?? null } }).catch(() => null);
  if (!reply || typeof reply.json !== "string") return null;
  const parsed = JSON.parse(reply.json) as Record<string, unknown>;
  return { ok: reply.ok, status: reply.status, body: parsed && typeof parsed === "object" ? parsed : {} };
}