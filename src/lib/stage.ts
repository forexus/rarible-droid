import { askBot } from "./bot-proxy";
import { useFloor } from "./store";

export function parseDiscordEvent(url: string): { guildId: string; eventId: string } | null {
  const match = url.trim().match(/discord(?:app)?\.com\/events\/(\d{15,22})\/(\d{15,22})/i);
  if (!match) return null;
  return { guildId: match[1], eventId: match[2] };
}

function signer(): { discordId: string; name: string; t: string; s: string } | null {
  const state = useFloor.getState();
  const me = state.members.find((member) => member.id === "me");
  if (!me?.discordId || !state.verifyT || !state.verifyS) return null;
  return { discordId: me.discordId, name: me.name, t: state.verifyT, s: state.verifyS };
}

export async function publishStage(input: { url: string; points: number; name: string; active?: boolean }): Promise<{ ok: boolean; note: string; name?: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link first so the bot knows which staff account this is." };
  const res = await askBot("POST", "/v1/stage/open", {
    discord_id: who.discordId,
    username: who.name,
    t: who.t,
    s: who.s,
    url: input.url,
    points: input.points,
    name: input.name,
    active: input.active !== false,
  });
  if (!res) return { ok: false, note: "Could not reach the bot." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: typeof res.body.error === "string" ? res.body.error : "The bot did not publish that event." };
  return { ok: true, note: "Published.", name: typeof res.body.name === "string" ? res.body.name : undefined };
}

export async function claimStage(eventId: string): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again, then claim from inside the stage." };
  const res = await askBot("POST", "/v1/stage/claim", { discord_id: who.discordId, username: who.name, t: who.t, s: who.s, event_id: eventId });
  if (!res) return { ok: false, note: "Could not reach the bot." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: typeof res.body.error === "string" ? res.body.error : "Claim was refused." };
  return { ok: true, note: "Claimed." };
}
