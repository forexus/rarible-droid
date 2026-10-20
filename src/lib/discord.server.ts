import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env.server";

export type DiscordProfile = {
  id: string;
  username: string;
  avatarUrl: string;
};

export function discordSetup(): { clientId: string; ready: boolean; botUrl: string } {
  const clientId = env("DISCORD_CLIENT_ID") ?? "";
  const botUrl = (env("BOT_PUBLIC_URL") ?? "").replace(/\/$/, "");
  return { clientId, ready: Boolean(clientId && env("DISCORD_CLIENT_SECRET")), botUrl };
}

function avatarUrl(id: string, avatar: string | null | undefined): string {
  if (avatar) return `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=128`;
  const index = Number(BigInt(id) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

function profileFromUser(me: { id?: string; username?: string; global_name?: string | null; avatar?: string | null }): DiscordProfile {
  if (!me.id || !/^\d{15,22}$/.test(me.id)) throw new Error("Discord did not return an id.");
  const username = (me.global_name || me.username || "collector").replace(/\s+/g, " ").trim().slice(0, 32) || "collector";
  return { id: me.id, username, avatarUrl: avatarUrl(me.id, me.avatar) };
}

export async function exchangeDiscordCode(code: string, redirectUri: string): Promise<DiscordProfile> {
  const clientId = env("DISCORD_CLIENT_ID");
  const secret = env("DISCORD_CLIENT_SECRET");
  if (!clientId || !secret) throw new Error("Discord OAuth is not configured on this host.");
  if (!/^[A-Za-z0-9._-]{8,200}$/.test(code)) throw new Error("Missing Discord code.");
  let back: URL;
  try {
    back = new URL(redirectUri);
  } catch {
    throw new Error("Bad redirect.");
  }
  if (back.pathname !== "/verify") throw new Error("Bad redirect.");
  if (back.protocol !== "https:" && back.hostname !== "localhost" && back.hostname !== "127.0.0.1") throw new Error("Bad redirect.");
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: secret,
    grant_type: "authorization_code",
    code,
    redirect_uri: `${back.origin}/verify`,
  });
  const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!tokenRes.ok) throw new Error("Discord refused the login.");
  const token = (await tokenRes.json()) as { access_token?: string };
  if (!token.access_token) throw new Error("Discord refused the login.");
  const meRes = await fetch("https://discord.com/api/users/@me", {
    headers: { authorization: `Bearer ${token.access_token}` },
  });
  if (!meRes.ok) throw new Error("Discord did not return a profile.");
  return profileFromUser((await meRes.json()) as { id?: string; username?: string; global_name?: string | null; avatar?: string | null });
}

export function acceptSignedDiscord(input: { id: string; username: string; avatarUrl: string; t: string; s: string }): DiscordProfile {
  if (!/^\d{15,22}$/.test(input.id)) throw new Error("Bad Discord id.");
  const secret = env("VERIFY_SECRET");
  if (!secret) {
    const username = input.username.replace(/\s+/g, " ").trim().slice(0, 32) || "collector";
    return { id: input.id, username, avatarUrl: input.avatarUrl.startsWith("https://cdn.discordapp.com/") ? input.avatarUrl : avatarUrl(input.id, null) };
  }
  const stamp = Number(input.t);
  if (!Number.isFinite(stamp) || Math.abs(Date.now() / 1000 - stamp) > 900) throw new Error("That Discord link expired. Start again.");
  const username = input.username.replace(/\s+/g, " ").trim().slice(0, 32) || "collector";
  const picture = input.avatarUrl.startsWith("https://cdn.discordapp.com/") ? input.avatarUrl : avatarUrl(input.id, null);
  const msg = `${input.id}.${input.t}.${username}.${picture}`;
  const expected = createHmac("sha256", secret).update(msg).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(input.s);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error("Discord link signature did not match.");
  return { id: input.id, username, avatarUrl: picture };
}
