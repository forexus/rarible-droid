import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { reportFromBot, type AnalyticsRange, type AnalyticsReport } from "./analytics";
import { askBot } from "./bot-proxy";
import { dropLogin, keepLogin, savedLogin } from "./login-cookie";
import { useFloor } from "./store";
import { proofBody } from "./wallet-proof";
import type { MoveKind, NftChain, Raffle, RoleDef, RoleGroup, RoleRule } from "./types";

export type RoleHit = { id: string; name: string; granted: boolean; why: string; points: number };
export type BoardRow = {
  discord_id: string;
  username: string;
  avatar_url?: string;
  country: string | null;
  points: number;
  weekly_points: number;
};

type Who = { discordId: string; name: string; t: string; s: string };
type TableView = Record<string, unknown> & { ok?: boolean; stale?: boolean; error?: string };

function signer(): Who | null {
  const state = useFloor.getState();
  const me = state.members.find((member) => member.id === "me");
  if (!me?.discordId || !state.verifyT || !state.verifyS) return null;
  return { discordId: me.discordId, name: me.name || "collector", t: state.verifyT, s: state.verifyS };
}

function whoBody(who: Who) {
  return { discord_id: who.discordId, username: who.name, t: who.t, s: who.s };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asRule(raw: unknown): RoleRule {
  const rule = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const type = String(rule.type || "manual");
  if (type === "nft") {
    return {
      type: "nft",
      chain: String(rule.chain || "ethereum") as NftChain,
      collection: String(rule.collection || ""),
      min: Number(rule.min) || 1,
      points: Number(rule.points) || 0,
    };
  }
  if (type === "game_played") return { type: "game_played", game: String(rule.game || "klondike"), min: Math.max(1, Number(rule.min) || 1) };
  if (type === "gacha") return { type: "gacha", min: Number(rule.min) || 1, points: Number(rule.points) || 0, days: Number(rule.days) || 0 };
  if (type === "og_verified") return { type: "og_verified", points: Number(rule.points) || 0 };
  if (type === "min_points") return { type: "min_points", min: Number(rule.min) || 1 };
  if (type === "allowlist") return { type: "allowlist", addresses: Array.isArray(rule.addresses) ? rule.addresses.map(String) : [] };
  return { type: "manual" };
}

function asRole(raw: unknown): RoleDef | null {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!row) return null;
  const group = String(row.group || "");
  if (group !== "gacha" && group !== "trader" && group !== "partner" && group !== "verified" && group !== "gaming") return null;
  const id = String(row.id || "");
  const name = String(row.name || "");
  if (!id || !name) return null;
  return {
    id,
    group: group as RoleGroup,
    name,
    blurb: String(row.blurb || ""),
    badge: Boolean(row.badge),
    discordRoleId: String(row.discordRoleId || ""),
    rule: asRule(row.rule),
  };
}

/** A one-time, ten-minute code that stands in for the login inside a wallet-app link. */
export async function walletHandoffCode(): Promise<string> {
  const who = signer();
  if (!who) return "";
  const res = await askBot("POST", "/v1/handoff/new", whoBody(who)).catch(() => null);
  return res && res.ok && typeof res.body.code === "string" ? res.body.code : "";
}

/** Swap a wallet-app link's one-time code for the login it stands in for. */
export async function redeemWalletHandoff(code: string): Promise<{ d: string; u: string; t: string; s: string } | null> {
  const res = await askBot("POST", "/v1/handoff/take", { code }).catch(() => null);
  if (!res || !res.ok) return null;
  const b = res.body;
  if (typeof b.d !== "string" || typeof b.t !== "string" || typeof b.s !== "string") return null;
  return { d: b.d, u: typeof b.u === "string" ? b.u : "collector", t: b.t, s: b.s };
}

export async function pullAccount(): Promise<{ onboarded: boolean } | null> {
  const who = signer();
  if (!who) return null;
  const res = await askBot("POST", "/v1/access", whoBody(who));
  if (res?.status === 401 && text(res.body.error).startsWith("That verify link expired")) void dropLogin();
  if (!res?.ok || res.body.ok === false) return null;
  void keepLogin({ d: who.discordId, t: who.t, s: who.s });
  const ledger = Array.isArray(res.body.ledger)
    ? res.body.ledger
        .map((item) => {
          const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          const at = Date.parse(String(row.at || ""));
          return {
            id: String(row.id || at || Math.random()),
            at: Number.isFinite(at) ? at : Date.now(),
            memberId: "me",
            delta: Number(row.delta) || 0,
            reason: String(row.reason || ""),
          };
        })
        .filter((row) => row.delta !== 0)
    : undefined;
  useFloor.getState().applyAccount({
    points: Number(res.body.points) || 0,
    weekly: Number(res.body.weekly_points) || 0,
    isAdmin: res.body.is_admin === true,
    name: text(res.body.username),
    country: text(res.body.country),
    avatarUrl: text(res.body.avatar_url),
    walletEvm: text(res.body.wallet_evm),
    walletSol: text(res.body.wallet_sol),
    onboarded: res.body.onboarded === true,
    ledger,
    bannedUntil: Number(res.body.banned_until) > Date.now() ? Number(res.body.banned_until) : null,
  });
  if (Array.isArray(res.body.grants)) {
    const grants: Record<string, boolean> = {};
    for (const id of res.body.grants) if (typeof id === "string" && id) grants[id] = true;
    if (Object.keys(grants).length) useFloor.getState().applyRoleResult({ isAdmin: res.body.is_admin === true, grants, awarded: [] });
  }
  return { onboarded: res.body.onboarded === true };
}

/** The browser emptied the page's storage: sign the member back in from the cookie, without /verify. */
export async function restoreLogin(): Promise<void> {
  if (signer()) return;
  const saved = await savedLogin();
  if (!saved || signer()) return;
  useFloor.getState().linkDiscord(saved.d, "", false, null, saved.t, saved.s);
  await pullAccount();
}

export function confirmAccess() {
  void pullAccount();
}

export async function pullSharedRoles() {
  const res = await askBot("GET", "/v1/roles");
  if (!res?.ok || !Array.isArray(res.body.roles)) return;
  const roles = res.body.roles.map(asRole).filter((role): role is RoleDef => !!role);
  if (roles.length) useFloor.getState().replaceRoles(roles);
}

export async function checkRoles(input: { evm: string; sol: string; country: string }): Promise<{
  ok: boolean;
  note: string;
  hits: RoleHit[];
  isAdmin: boolean;
  awarded: { reason: string; points: number }[];
  added: string[];
  dm: string;
  warning: string;
}> {
  const empty = { ok: false as const, hits: [] as RoleHit[], isAdmin: false, awarded: [] as { reason: string; points: number }[], added: [] as string[], dm: "", warning: "" };
  const who = signer();
  if (!who) return { ...empty, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/roles/check", { ...whoBody(who), wallet_evm: input.evm, wallet_sol: input.sol, country: input.country, ...proofBody(input.evm, input.sol) });
  if (!res) return { ...empty, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ...empty, note: text(res.body.error) || "Roles could not be checked." };
  const hits = Array.isArray(res.body.hits)
    ? res.body.hits.map((item) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return { id: String(row.id || ""), name: String(row.name || ""), granted: Boolean(row.granted), why: String(row.why || ""), points: Number(row.points) || 0 };
      })
    : [];
  const awarded = Array.isArray(res.body.awarded)
    ? res.body.awarded.map((item) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return { reason: String(row.reason || ""), points: Number(row.points) || 0 };
      })
    : [];
  return { ok: true, note: "", hits, isAdmin: res.body.is_admin === true, awarded, added: Array.isArray(res.body.added) ? res.body.added.map((item) => text(item)).filter(Boolean) : [], dm: text(res.body.dm), warning: text(res.body.warning) };
}

export async function saveAvatar(url: string) {
  const who = signer();
  if (!who) return;
  await askBot("POST", "/v1/avatar", { ...whoBody(who), avatar_url: url });
}

export async function saveRoleRemote(role: RoleDef): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/roles/save", { ...whoBody(who), role });
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The role was not saved." };
  return { ok: true, note: "Role saved." };
}

export async function deleteRoleRemote(roleId: string): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/roles/delete", { ...whoBody(who), role_id: roleId });
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The role was not removed." };
  return { ok: true, note: "Role removed." };
}

function asBoard(raw: unknown): BoardRow | null {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!row) return null;
  const discord_id = String(row.discord_id || "");
  if (!/^\d{15,22}$/.test(discord_id)) return null;
  const picture = String(row.avatar_url || "");
  return {
    discord_id,
    username: String(row.username || "collector"),
    avatar_url: picture.startsWith("https://") ? picture : "",
    country: row.country ? String(row.country) : null,
    points: Number(row.points) || 0,
    weekly_points: Number(row.weekly_points) || 0,
  };
}

let rolling: Promise<{ reset: boolean; week: string }> | null = null;

export function rollWeekly(): Promise<{ reset: boolean; week: string }> {
  if (rolling) return rolling;
  rolling = (async () => {
    try {
      const res = await askBot("POST", "/v1/leaderboard/roll", {});
      if (!res?.ok || res.body.ok === false) return { reset: false, week: "" };
      const reset = res.body.reset === true;
      if (reset) {
        const me = useFloor.getState().members.find((member) => member.id === "me");
        if (me) useFloor.getState().applyAccount({ points: me.points, weekly: 0 });
      }
      return { reset, week: text(res.body.week) };
    } catch {
      return { reset: false, week: "" };
    }
  })().finally(() => {
    rolling = null;
  });
  return rolling;
}

export async function loadBoard(): Promise<{ ok: boolean; note: string; rows: BoardRow[]; reset: boolean }> {
  const rolled = await rollWeekly();
  // The board always comes from the bot. The public anon key cannot read profiles.
  const res = await askBot("GET", "/v1/leaderboard");
  if (!res?.ok || res.body.ok === false) return { ok: false, note: text(res?.body.error) || "The board could not be loaded.", rows: [], reset: false };
  const rows = Array.isArray(res.body.rows) ? res.body.rows.map(asBoard).filter((row): row is BoardRow => !!row) : [];
  return { ok: true, note: "", rows, reset: rolled.reset };
}

export async function adjustPoints(input: { discordId: string; delta: number; reason: string }): Promise<{ ok: boolean; note: string; points: number }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again.", points: 0 };
  const res = await askBot("POST", "/v1/points/adjust", { ...whoBody(who), target: input.discordId, delta: input.delta, reason: input.reason });
  if (!res) return { ok: false, note: "The bot did not answer.", points: 0 };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "Points were not changed.", points: 0 };
  if (input.discordId === who.discordId) {
    useFloor.getState().applyAccount({ points: Number(res.body.points) || 0, weekly: Number(res.body.weekly_points) || 0 });
  }
  return { ok: true, note: "Points updated.", points: Number(res.body.points) || 0 };
}

export async function announceRaffle(input: { title: string; detail: string; image: string; link: string; endsAt: number }): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/raffles/open", {
    ...whoBody(who),
    title: input.title,
    detail: input.detail,
    image: input.image,
    link: input.link,
    ends_at: input.endsAt,
  });
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "Discord did not get the raffle." };
  return { ok: true, note: "Posted." };
}

export type AudienceDraw = {
  id: string;
  winnerId: string;
  winnerName: string;
  stageName: string;
  drawnById: string;
  audienceSize: number;
  solana: string;
  evm: string;
  status: string;
  createdAt: string;
  submittedAt: string;
};

export async function listAudienceDraws(): Promise<{ ok: boolean; note: string; draws: AudienceDraw[] }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again.", draws: [] };
  const res = await askBot("POST", "/v1/audience/draws", whoBody(who));
  if (!res) return { ok: false, note: "The bot did not answer.", draws: [] };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "Draws could not be loaded.", draws: [] };
  const draws = Array.isArray(res.body.draws)
    ? res.body.draws.map((item) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return {
          id: text(row.id),
          winnerId: text(row.winner_id),
          winnerName: text(row.winner_name) || "winner",
          stageName: text(row.stage_name),
          drawnById: text(row.drawn_by_id),
          audienceSize: Number(row.audience_size) || 0,
          solana: text(row.solana),
          evm: text(row.evm),
          status: text(row.status) || "pending",
          createdAt: text(row.created_at),
          submittedAt: text(row.submitted_at),
        };
      })
    : [];
  return { ok: true, note: "", draws };
}

export async function loadAnalytics(range: AnalyticsRange): Promise<{ ok: boolean; note: string; report: AnalyticsReport | null }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again.", report: null };
  const res = await askBot("POST", "/v1/analytics", { ...whoBody(who), range });
  if (!res) return { ok: false, note: "The bot did not answer.", report: null };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "Analytics could not be loaded.", report: null };
  const report = reportFromBot(res.body, range);
  if (!report) return { ok: false, note: "Analytics could not be read.", report: null };
  return { ok: true, note: "", report };
}

export type WeekWinner = {
  week: string;
  start: string;
  end: string;
  discordId: string;
  username: string;
  points: number;
  tied: number;
};

export async function loadWeeklyWinners(): Promise<{ ok: boolean; note: string; weeks: WeekWinner[] }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again.", weeks: [] };
  const res = await askBot("POST", "/v1/weekly-winners", whoBody(who));
  if (!res) return { ok: false, note: "The bot did not answer. Redeploy the bot, then open this page again.", weeks: [] };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "Weekly winners could not be loaded.", weeks: [] };
  const weeks = Array.isArray(res.body.weeks)
    ? res.body.weeks.map((item) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return {
          week: text(row.week),
          start: text(row.start),
          end: text(row.end),
          discordId: text(row.discord_id),
          username: text(row.username),
          points: Number(row.points) || 0,
          tied: Number(row.tied) || 0,
        };
      })
    : [];
  return { ok: true, note: "", weeks };
}

export type MemberRow = {
  discordId: string;
  username: string;
  avatarUrl: string;
  country: string;
  points: number;
  weekly: number;
  walletEvm: string;
  walletSol: string;
  roles: string[];
  bannedUntil: number;
};

export async function listMembers(input: {
  page: number;
  size: 10 | 25 | 100;
  role?: string;
  query?: string;
}): Promise<{ ok: boolean; note: string; total: number; members: MemberRow[] }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again.", total: 0, members: [] };
  const res = await askBot("POST", "/v1/members", { ...whoBody(who), page: input.page, size: input.size, role: input.role || "", q: input.query || "" });
  if (!res) return { ok: false, note: "The bot did not answer.", total: 0, members: [] };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The member list could not be loaded.", total: 0, members: [] };
  const members = Array.isArray(res.body.members)
    ? res.body.members
        .map((item) => {
          const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          const discordId = text(row.discord_id);
          if (!/^\d{15,22}$/.test(discordId)) return null;
          const picture = text(row.avatar_url);
          return {
            discordId,
            username: text(row.username) || "collector",
            avatarUrl: picture.startsWith("https://") ? picture : "",
            country: text(row.country),
            points: Number(row.points) || 0,
            weekly: Number(row.weekly_points) || 0,
            walletEvm: text(row.wallet_evm),
            walletSol: text(row.wallet_sol),
            roles: Array.isArray(row.roles) ? row.roles.map((role) => text(role)).filter(Boolean) : [],
            bannedUntil: Number(row.banned_until) || 0,
          };
        })
        .filter((row): row is MemberRow => !!row)
    : [];
  return { ok: true, note: "", total: Number(res.body.total) || 0, members };
}

export async function roleCensus(roleIds: string[]): Promise<{
  ok: boolean;
  census: Record<string, { total: number; people: { discordId: string; username: string; avatarUrl: string }[] }>;
}> {
  const who = signer();
  const empty = { ok: false, census: {} as Record<string, { total: number; people: { discordId: string; username: string; avatarUrl: string }[] }> };
  if (!who || !roleIds.length) return empty;
  const res = await askBot("POST", "/v1/roles/census", { ...whoBody(who), roles: roleIds });
  if (!res?.ok || res.body.ok === false) return empty;
  const counts = res.body.counts && typeof res.body.counts === "object" ? (res.body.counts as Record<string, unknown>) : {};
  const people = res.body.people && typeof res.body.people === "object" ? (res.body.people as Record<string, unknown>) : {};
  const census: Record<string, { total: number; people: { discordId: string; username: string; avatarUrl: string }[] }> = {};
  for (const id of roleIds) {
    const faces = Array.isArray(people[id]) ? people[id] : [];
    census[id] = {
      total: Number(counts[id]) || 0,
      people: faces
        .map((item) => {
          const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          const discordId = text(row.discord_id);
          if (!/^\d{15,22}$/.test(discordId)) return null;
          const picture = text(row.avatar_url);
          return { discordId, username: text(row.username) || "collector", avatarUrl: picture.startsWith("https://") ? picture : "" };
        })
        .filter((row): row is { discordId: string; username: string; avatarUrl: string } => !!row)
        .slice(0, 6),
    };
  }
  return { ok: true, census };
}

const POINT_QUEUE = "rd-point-queue";
type PointJob = { delta: number; reason: string; kind: "earn" | "spend" | "refund" };
let pointQueue: PointJob[] = [];
let drainingPoints = false;

function loadPointQueue(): PointJob[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(POINT_QUEUE) || "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((row): row is PointJob => !!row && typeof row === "object" && typeof (row as PointJob).delta === "number" && typeof (row as PointJob).reason === "string" && ((row as PointJob).kind === "earn" || (row as PointJob).kind === "spend" || (row as PointJob).kind === "refund"));
  } catch {
    return [];
  }
}

function savePointQueue() {
  try {
    sessionStorage.setItem(POINT_QUEUE, JSON.stringify(pointQueue));
  } catch {
    /* private mode */
  }
}

const tableAcks: number[] = [];
let tableRev = 0;
let tableEpoch = 0;
let pollFlight: Promise<TableView> | null = null;
let actionChain: Promise<unknown> = Promise.resolve();
let mutations = 0;
let ticket = 0;
let appliedTicket = 0;

function takeLedger(view: Record<string, unknown>, mirror: boolean): string {
  const ledger = Array.isArray(view.ledger) ? view.ledger : [];
  for (const raw of ledger) {
    const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const delta = Number(row.delta);
    const id = Number(row.id);
    if (!Number.isFinite(delta) || !Number.isFinite(id)) continue;
    if (mirror) {
      const kind: MoveKind = row.kind === "refund" || row.kind === "spend" || row.kind === "earn" ? row.kind : delta < 0 ? "spend" : "earn";
      const moved = useFloor.getState().movePoints("me", delta, String(row.reason || "Table"), kind, false);
      if (!moved.ok && delta < 0) return moved.note || "Not enough points.";
    }
    tableAcks.push(id);
  }
  return "";
}

async function roomSyncNow(input: Record<string, unknown>): Promise<TableView> {
  const mine = ++ticket;
  const who = signer();
  if (!who) return { ok: false, error: "Open your /verify link again." };
  const mineMember = useFloor.getState().members.find((member) => member.id === "me");
  const picture = mineMember?.avatarUrl?.startsWith("https://") ? mineMember.avatarUrl : "";
  const country = /^[A-Za-z]{2}$/.test(mineMember?.country || "") ? String(mineMember?.country).toUpperCase() : "";
  const payload = { ...whoBody(who), ...input, points: mineMember?.points ?? 0, avatar: picture, country, ack: tableAcks.splice(0) };
  const remote = await askBot("POST", "/v1/rooms", payload);
  let view: Record<string, unknown> | null = null;
  let mirror = false;
  const remoteError = remote?.body && typeof remote.body.error === "string" ? remote.body.error : "";
  // Tables run only on the bot. There is no copy on the website: it could not check who is playing.
  if (!remote || remote.status === 0 || remote.status === 404 || remoteError === "Tables run on the website.") {
    return { ok: false, error: "The tables are offline right now. Try again in a minute." };
  }
  view = remote.body;
  mirror = true;
  if (!view) return { ok: false, error: "The table did not answer." };
  if (mine < appliedTicket) return { ok: true, stale: true };
  appliedTicket = mine;
  const epoch = Number(view.epoch) || 0;
  if (epoch && epoch !== tableEpoch) {
    tableEpoch = epoch;
    tableRev = 0;
  }
  const rev = Number(view.rev) || 0;
  if (rev && rev + 30 < tableRev) tableRev = 0;
  if (rev && rev < tableRev) return { ok: true, stale: true };
  if (rev > tableRev) tableRev = rev;
  const short = takeLedger(view, mirror);
  if (short) return { ...view, ok: false, error: short };
  if (String(input.action || "state") !== "state" && (!Array.isArray(view.ledger) || view.ledger.length === 0)) void pullAccount();
  return view;
}

export function roomSync(input: Record<string, unknown>): Promise<TableView> {
  if (String(input.action || "state") === "state") {
    if (mutations > 0 || pollFlight) return Promise.resolve({ ok: true, stale: true });
    const job = roomSyncNow(input);
    pollFlight = job;
    return job.finally(() => {
      if (pollFlight === job) pollFlight = null;
    });
  }
  mutations += 1;
  const job = actionChain.then(() => roomSyncNow(input));
  actionChain = job.then(
    () => undefined,
    () => undefined,
  );
  return job.finally(() => {
    mutations -= 1;
  });
}

export function useTablePresence(game: string) {
  const seq = useRef(0);
  useEffect(() => {
    const send = (here: boolean) => {
      seq.current += 1;
      void roomSync({ game, action: here ? "here" : "away", seq: seq.current });
    };
    const onHide = () => send(document.visibilityState !== "hidden");
    const onLeave = () => send(false);
    send(true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
      send(false);
    };
  }, [game]);
}

/** Game names the bot uses for run tickets. Must match RUN_RATES (and BOARD_ONLY_RUNS) in the bot. */
export type RunGame =
  | "R-Stack" | "Rariman" | "R-Ari" | "Dump Guys" | "Pinball"
  | "R-Pool" | "R-Snooker" | "Solvable" | "Klondike clear" | "FreeCell clear" | "TriPeaks clear"
  | "Bust-A-Bot" | "Orbit Rush" | "R-Snakes" | "Curling Legends" | "Rarible Golf"
  | "Rarible Boxing Stars" | "Trickmaster";

/** Ask the bot for a run ticket. Points only count while the run for that game is open. */
export async function startRun(game: RunGame) {
  const who = signer();
  if (!who) return;
  await askBot("POST", "/v1/runs/start", { ...whoBody(who), game }).catch(() => null);
}

// ---- Per-game boards ----
export const BOARD_GAMES = [
  { key: "solvable", label: "Solvable" },
  { key: "dump-guys", label: "Dump Guys" },
  { key: "rariman", label: "Rariman" },
  { key: "r-stack", label: "R-Stack" },
  { key: "r-snakes", label: "R-Snakes" },
  { key: "pinball", label: "Pinball" },
  { key: "bust-a-bot", label: "Bust-A-Bot" },
  { key: "r-ari", label: "R-Ari" },
  { key: "orbit-rush", label: "Orbit Rush" },
  { key: "rarible-golf", label: "Rarible Golf" },
  { key: "rarible-boxing-stars", label: "Rarible Boxing Stars" },
  { key: "trickmaster", label: "Trickmaster" },
] as const;
export type BoardGame = (typeof BOARD_GAMES)[number]["key"];
// Games that are switched off for players: no card, no leaderboard tab, and the page leads back to Play.
// Scores stay in the database and admins still see the board. Take a game off this list to bring it back.
const HIDDEN_GAMES: readonly BoardGame[] = ["rarible-boxing-stars"];
export const gameHidden = (game: BoardGame) => HIDDEN_GAMES.includes(game);

// Golf is won with the lowest round, and a board ranks the highest score first. So a round of nine
// is kept as GOLF_BASE minus its strokes, and turned back into strokes wherever it is shown.
export const GOLF_BASE = 200;
const GOLF_PAR = 36;
export function golfToPar(best: number): string {
  const over = GOLF_BASE - best - GOLF_PAR;
  return over === 0 ? "E" : over > 0 ? `+${over}` : `\u2212${-over}`;
}
/** A board score the way players read it: golf as strokes to par, every other game as points. */
export function boardScore(game: BoardGame, best: number): string {
  return game === "rarible-golf" ? `${golfToPar(best)} (${GOLF_BASE - best})` : best.toLocaleString("en-US");
}
export type GameBoardRow = { discord_id: string; username: string; avatar_url: string; country: string | null; best: number; wins: number; plays: number };

/** A game ended (the player died or finished): send its final score, or for Dump Guys a win.
 * The bot keeps the member's best. Nothing is sent without a member link or in practice mode. */
export async function postGameScore(game: BoardGame, score: number, opts: { win?: boolean } = {}): Promise<{ ok: boolean; newBest: boolean }> {
  const who = signer();
  if (!who) return { ok: false, newBest: false };
  if (game !== "dump-guys" && !(Number.isSafeInteger(score) && score > 0)) return { ok: false, newBest: false };
  const body: Record<string, unknown> = { ...whoBody(who), game };
  if (game === "dump-guys") body.win = opts.win === true;
  else body.score = score;
  const res = await askBot("POST", "/v1/scores", body).catch(() => null);
  return { ok: !!res?.ok && res.body.ok !== false, newBest: res?.body.newBest === true };
}

export type GamePrize = { place: number; discord_id: string; username: string; score: number; points: number };
/** What the bot says about one day of a daily board. A board day ends at 23:00 UTC. */
export type DailyBoard = { day: string; today: string; open: boolean; ends: string; prizes: number[]; paidDay: string; paid: GamePrize[] };

/** One game's board: all time, or one day ("daily", today unless a day is given as YYYY-MM-DD). */
export async function loadGameBoard(game: BoardGame, opts: { period?: "all" | "daily"; day?: string } = {}): Promise<{ ok: boolean; note: string; rows: GameBoardRow[]; daily: DailyBoard | null }> {
  const body: Record<string, unknown> = { game };
  if (opts.period === "daily") {
    body.period = "daily";
    if (opts.day) body.day = opts.day;
  }
  const res = await askBot("POST", "/v1/game-board", body).catch(() => null);
  if (!res?.ok || res.body.ok === false || !Array.isArray(res.body.rows)) return { ok: false, note: text(res?.body.error) || "The board could not be loaded.", rows: [], daily: null };
  const rows = (res.body.rows as Record<string, unknown>[]).map((r) => ({
    discord_id: text(r.discord_id),
    username: text(r.username) || "collector",
    avatar_url: text(r.avatar_url),
    country: typeof r.country === "string" ? r.country : null,
    best: Number(r.best) || 0,
    wins: Number(r.wins) || 0,
    plays: Number(r.plays) || 0,
  }));
  if (opts.period !== "daily") return { ok: true, note: "", rows, daily: null };
  // an older bot answers the all-time board whatever is asked: say so instead of showing it as today's
  if (res.body.period !== "daily") return { ok: false, note: "Daily boards start once the bot is updated.", rows: [], daily: null };
  const paid = Array.isArray(res.body.paid)
    ? (res.body.paid as Record<string, unknown>[]).map((r) => ({ place: Number(r.place) || 0, discord_id: text(r.discord_id), username: text(r.username) || "collector", score: Number(r.score) || 0, points: Number(r.points) || 0 }))
    : [];
  const daily: DailyBoard = {
    day: text(res.body.day),
    today: text(res.body.today),
    open: res.body.open === true,
    ends: text(res.body.ends),
    prizes: Array.isArray(res.body.prizes) ? (res.body.prizes as unknown[]).map((n) => Number(n) || 0) : [],
    paidDay: text(res.body.paid_day),
    paid,
  };
  return { ok: true, note: "", rows, daily };
}

/** Staff: remove a member's records for one game (or "all"). */
export async function resetGameScores(target: string, game: BoardGame | "all"): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/scores/reset", { ...whoBody(who), target, game }).catch(() => null);
  if (!res?.ok || res.body.ok === false) return { ok: false, note: text(res?.body.error) || "The scores were not removed." };
  return { ok: true, note: "Scores removed." };
}

export type OpenRoom = { code: string; host: string; players: number; max: number };

/** Dump Guys: the multiplayer rooms that are open to everyone right now. null means the list could not be read. */
export async function dumpGuysRooms(): Promise<OpenRoom[] | null> {
  const res = await askBot("POST", "/v1/dg/rooms/list", {}).catch(() => null);
  if (!res || !res.ok || !Array.isArray(res.body.rooms)) return null;
  return (res.body.rooms as unknown[])
    .map((row) => (row && typeof row === "object" ? (row as Record<string, unknown>) : {}))
    .map((row) => ({ code: text(row.code), host: text(row.host), players: Number(row.players) || 1, max: Number(row.max) || 30 }))
    .filter((room) => /^[A-Z0-9]{3,8}$/.test(room.code));
}

/** Dump Guys: announce the room this member hosts as open, or withdraw it. */
export async function dumpGuysRoomSet(code: string, players: number, open: boolean) {
  const who = signer();
  if (!who) return false;
  const res = await askBot("POST", "/v1/dg/rooms/set", { ...whoBody(who), code, players, open }).catch(() => null);
  return !!res && res.ok;
}

/** Open a run when a game page is shown, and again when the player comes back to the tab. */
export function useGameRun(game: RunGame) {
  useEffect(() => {
    void startRun(game);
    const again = () => {
      if (document.visibilityState === "visible") void startRun(game);
    };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [game]);
}

/** Server-run games (slots, the card table): the bot decides the result and moves the points. */
export async function playHouse(path: "/v1/games/reels" | "/v1/games/table", input: Record<string, unknown>) {
  const who = signer();
  if (!who) return { ok: false, error: "Open your /verify link again.", body: {} as Record<string, unknown> };
  const res = await askBot("POST", path, { ...whoBody(who), ...input });
  if (!res) return { ok: false, error: "The bot did not answer.", body: {} as Record<string, unknown> };
  if (typeof res.body.points === "number") {
    const mine = useFloor.getState().members.find((member) => member.id === "me");
    useFloor.getState().applyAccount({ points: Number(res.body.points) || 0, weekly: Number(res.body.weekly_points) || mine?.weekly || 0 });
  }
  if (!res.ok || res.body.ok === false) return { ok: false, error: text(res.body.error) || "The table did not answer.", body: res.body };
  return { ok: true, error: "", body: res.body };
}

export function syncPoints(delta: number, reason: string, kind: "earn" | "spend" | "refund") {
  pointQueue.push({ delta, reason: reason.slice(0, 80), kind });
  savePointQueue();
  void drainPoints();
}

async function drainPoints() {
  if (drainingPoints) return;
  drainingPoints = true;
  try {
    while (pointQueue.length) {
      const job = pointQueue[0];
      if (!job) break;
      const who = signer();
      if (!who) break;
      const res = await askBot("POST", "/v1/points", { ...whoBody(who), delta: job.delta, reason: job.reason, kind: job.kind });
      if (!res) break;
      if (!res.ok || res.body.ok === false) {
        pointQueue.shift();
        savePointQueue();
        void pullAccount();
        toast(text(res.body.error) || "That score was not accepted.");
        continue;
      }
      pointQueue.shift();
      savePointQueue();
      if (res.ok && pointQueue.length === 0 && typeof res.body.points === "number") {
        const mine = useFloor.getState().members.find((member) => member.id === "me");
        useFloor.getState().applyAccount({
          points: Number(res.body.points) || 0,
          weekly: Number(res.body.weekly_points) || mine?.weekly || 0,
        });
      }
    }
  } finally {
    drainingPoints = false;
  }
}

if (typeof window !== "undefined") {
  pointQueue = loadPointQueue();
  void drainPoints();
}

export function useTableClock() {
  const ends = useRef<number | null>(null);
  const keyRef = useRef("");
  const [left, setLeft] = useState<number | null>(null);
  const adopt = useCallback((key: string, serverLeft: number | null) => {
    if (serverLeft === null || !Number.isFinite(serverLeft)) {
      ends.current = null;
      keyRef.current = "";
      setLeft(null);
      return;
    }
    const proposed = Date.now() + serverLeft * 1000;
    if (ends.current === null || key !== keyRef.current || proposed > ends.current + 2500) {
      keyRef.current = key;
      ends.current = proposed;
    } else if (proposed + 500 < ends.current) ends.current = proposed;
    const shown = Math.max(0, Math.round((ends.current - Date.now()) / 1000));
    setLeft((prev) => (prev === shown ? prev : shown));
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (ends.current === null) return;
      const shown = Math.max(0, Math.round((ends.current - Date.now()) / 1000));
      setLeft((prev) => (prev === shown ? prev : shown));
    }, 200);
    return () => window.clearInterval(id);
  }, []);
  return { left, adopt };
}

function asSharedRaffle(raw: unknown, mine: string): Raffle | null {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!row || typeof row.id !== "string") return null;
  const roleIds = Array.isArray(row.role_ids) ? row.role_ids.map((id) => String(id || "")).filter(Boolean) : [];
  const entries = Array.isArray(row.entries)
    ? row.entries.flatMap((item) => {
        const entry = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
        if (!entry) return [];
        const discordId = String(entry.discord_id || "");
        return [{
          memberId: discordId && discordId === mine ? "me" : discordId || "guest",
          ticket: Number(entry.ticket) || 0,
          discordId,
          name: String(entry.name || ""),
          walletEvm: String(entry.wallet_evm || "") || null,
          walletSol: String(entry.wallet_sol || "") || null,
          disqualified: entry.disqualified === true,
        }];
      })
    : [];
  const draw = row.draw && typeof row.draw === "object" ? (row.draw as Record<string, unknown>) : null;
  const winning = Number(draw?.winning_ticket) || 0;
  return {
    id: row.id,
    title: String(row.title || ""),
    prize: String(row.title || ""),
    detail: String(row.detail || ""),
    image: String(row.image || ""),
    link: String(row.link || ""),
    roleId: roleIds[0] || "",
    roleIds,
    maxTickets: Number(row.max_tickets) || 20,
    endsAt: Number(row.ends_at) || 0,
    status: row.status === "drawn" ? "drawn" : "open",
    entries,
    nextTicket: entries.reduce((max, entry) => Math.max(max, entry.ticket), 0) + 1,
    commitment: /^[0-9a-f]{64}$/.test(String(row.commitment || "")) ? String(row.commitment) : undefined,
    draw: winning
      ? {
          winningTicket: winning,
          winnerId: String(draw?.winner_discord_id || "") === mine ? "me" : String(draw?.winner_discord_id || "") || null,
          winnerDiscordId: String(draw?.winner_discord_id || ""),
          shuffleHash: String(draw?.shuffle_hash || ""),
          seed: /^[0-9a-f]{64}$/.test(String(draw?.seed || "")) ? String(draw?.seed) : undefined,
          index: Number(draw?.index) || 0,
          orderLength: Number(draw?.pool) || entries.length,
          sample: [],
          at: Date.now(),
        }
      : undefined,
  };
}

function rememberRaffles(rows: Raffle[]) {
  useFloor.setState({ raffles: rows });
}

function takeShared(body: Record<string, unknown>, mine: string) {
  if (!Array.isArray(body.raffles)) return;
  rememberRaffles(body.raffles.map((row) => asSharedRaffle(row, mine)).filter((row): row is Raffle => !!row));
}

export async function syncSharedRaffles(): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  // Entrants' wallets are only sent to staff (the admin page pays out prizes with them).
  const staff = who && useFloor.getState().members.find((m) => m.id === "me")?.isAdmin
    ? await askBot("POST", "/v1/raffles/staff", whoBody(who)).catch(() => null)
    : null;
  const res = staff && staff.ok && staff.body.ok !== false ? staff : await askBot("GET", "/v1/raffles");
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The raffles could not be read." };
  takeShared(res.body, who?.discordId || "");
  return { ok: true, note: "" };
}

export async function saveSharedRaffle(input: { title: string; detail: string; image: string; link: string; roleIds: string[]; maxTickets: number; endsAt: number }): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/raffles/save", {
    ...whoBody(who),
    title: input.title,
    detail: input.detail,
    image: input.image,
    link: input.link,
    role_ids: input.roleIds,
    max_tickets: input.maxTickets,
    ends_at: input.endsAt,
  });
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The raffle was not shared." };
  takeShared(res.body, who.discordId);
  return { ok: true, note: "Shared." };
}

export async function buySharedTickets(raffleId: string, count: number): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/raffles/buy", { ...whoBody(who), raffle_id: raffleId, count });
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The ticket was not locked." };
  const weekly = useFloor.getState().members.find((member) => member.id === "me")?.weekly ?? 0;
  if (typeof res.body.points === "number") useFloor.getState().applyAccount({ points: Number(res.body.points), weekly });
  takeShared(res.body, who.discordId);
  return { ok: true, note: "Locked in." };
}

export async function drawSharedRaffle(raffleId: string, again = false): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/raffles/draw", { ...whoBody(who), raffle_id: raffleId, ...(again ? { again: true } : {}) });
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The draw did not finish." };
  takeShared(res.body, who.discordId);
  return { ok: true, note: text(res.body.note) || "Drawn." };
}

export async function removeSharedRaffle(raffleId: string): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/raffles/remove", { ...whoBody(who), raffle_id: raffleId });
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The raffle was not removed." };
  takeShared(res.body, who.discordId);
  return { ok: true, note: text(res.body.note) || "Removed." };
}

export type BlockedRow = {
  discordId: string;
  username: string;
  avatarUrl: string;
  country: string;
  ip: string;
  reason: string;
  until: number;
};

export async function loadBlocked(page: number): Promise<{ ok: boolean; note: string; total: number; rows: BlockedRow[] }> {
  const who = signer();
  const empty = { ok: false, note: "Open your /verify link again.", total: 0, rows: [] as BlockedRow[] };
  if (!who) return empty;
  const res = await askBot("POST", "/v1/ip-log", { ...whoBody(who), page });
  if (!res) return { ...empty, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ...empty, note: text(res.body.error) || "Paused accounts could not be read." };
  const rows = Array.isArray(res.body.rows)
    ? res.body.rows.flatMap((item) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        const discordId = text(row.discord_id);
        if (!/^\d{15,22}$/.test(discordId)) return [];
        const picture = text(row.avatar_url);
        return [{
          discordId,
          username: text(row.username) || "collector",
          avatarUrl: picture.startsWith("https://") ? picture : "",
          country: text(row.country),
          ip: text(row.ip),
          reason: text(row.reason) || "Paused",
          until: Number(row.until) || 0,
        }];
      })
    : [];
  return { ok: true, note: "", total: Number(res.body.total) || 0, rows };
}

export type VisitRow = {
  id: string;
  discordId: string;
  username: string;
  avatarUrl: string;
  country: string;
  ip: string;
  at: string;
  banned: boolean;
};

export async function loadVisits(page: number): Promise<{ ok: boolean; note: string; total: number; rows: VisitRow[] }> {
  const who = signer();
  const empty = { ok: false, note: "Open your /verify link again.", total: 0, rows: [] as VisitRow[] };
  if (!who) return empty;
  const res = await askBot("POST", "/v1/ip-log", { ...whoBody(who), page, view: "visits" });
  if (!res) return { ...empty, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ...empty, note: text(res.body.error) || "Visits could not be read." };
  const rows = Array.isArray(res.body.rows)
    ? res.body.rows.flatMap((item) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        const discordId = text(row.discord_id);
        if (!/^\d{15,22}$/.test(discordId)) return [];
        const picture = text(row.avatar_url);
        return [{
          id: text(row.id) || `${discordId}-${text(row.at)}`,
          discordId,
          username: text(row.username) || "collector",
          avatarUrl: picture.startsWith("https://") ? picture : "",
          country: text(row.country),
          ip: text(row.ip),
          at: text(row.at),
          banned: row.banned === true,
        }];
      })
    : [];
  return { ok: true, note: "", total: Number(res.body.total) || 0, rows };
}

export async function placeServerBan(discordId: string, days: number): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/bans/set", { ...whoBody(who), target: discordId, days });
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The account was not paused." };
  return { ok: true, note: "Earning is paused. Open raffle tickets were removed." };
}

export async function liftServerBan(discordId: string): Promise<{ ok: boolean; note: string }> {
  const who = signer();
  if (!who) return { ok: false, note: "Open your /verify link again." };
  const res = await askBot("POST", "/v1/bans/lift", { ...whoBody(who), target: discordId });
  if (!res) return { ok: false, note: "The bot did not answer." };
  if (!res.ok || res.body.ok === false) return { ok: false, note: text(res.body.error) || "The pause was not lifted." };
  return { ok: true, note: "Pause lifted. This account can share that address." };
}
