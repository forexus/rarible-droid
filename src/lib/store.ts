import { create } from "zustand";
import { persist } from "zustand/middleware";
import { toast } from "sonner";
import { uid, weekKey } from "./cards";
import { drawTickets, raffleCap, raffleRoleIds, TICKET_COST } from "./raffle";
import type {
  Channels,
  FeedItem,
  LedgerRow,
  Member,
  MoveKind,
  Raffle,
  RoleDef,
  StageEvent,
} from "./types";
import { evmAddress, hasWallet, solAddress } from "./wallets";

export type FloorState = {
  discordLinked: boolean;
  onboarded: boolean;
  members: Member[];
  roles: RoleDef[];
  ledger: LedgerRow[];
  raffles: Raffle[];
  feed: FeedItem[];
  events: StageEvent[];
  channels: Channels;
  weekKey: string;
  refillDay: string;
  supaUrl: string;
  supaKey: string;
  siteUrl: string;
  apiBase: string;
  raribleKey: string;
  verifyT: string;
  verifyS: string;
  hydrated: boolean;
  linkDiscord: (discordId: string, name: string, asAdmin: boolean, avatarUrl?: string | null, stamp?: string, sig?: string) => void;
  completeOnboarding: (input: {
    evm: string;
    sol: string;
    preview: boolean;
    country: string;
  }) => void;
  setWallets: (evm: string, sol: string) => { ok: boolean; note?: string };
  setWalletSide: (chain: "evm" | "solana", address: string) => { ok: boolean; note?: string; evm: string; sol: string };
  setX: (handle: string) => void;
  setAvatar: (url: string) => void;
  replayOnboarding: () => void;
  movePoints: (
    memberId: string,
    delta: number,
    reason: string,
    kind?: MoveKind,
    sync?: boolean,
  ) => { ok: boolean; applied: number; note?: string };
  setRole: (memberId: string, roleId: string, value: boolean) => void;
  saveRole: (role: RoleDef) => void;
  deleteRole: (roleId: string) => void;
  ban: (memberId: string, until: number) => void;
  liftBan: (memberId: string) => void;
  setChannel: (key: keyof Channels, value: string) => void;
  createRaffle: (input: {
    title: string;
    detail: string;
    image: string;
    link: string;
    roleId: string;
    roleIds: string[];
    maxTickets: number;
    endsAt: number;
  }) => { ok: boolean; note?: string };
  buyTickets: (raffleId: string, count: number) => { ok: boolean; note?: string };
  drawRaffle: (raffleId: string) => Promise<{ ok: boolean; note?: string }>;
  removeRaffle: (raffleId: string) => { ok: boolean; note?: string };
  pushFeed: (item: Omit<FeedItem, "id" | "at"> & { at?: number }) => void;
  createEvent: (name: string, points: number, url: string, guildId: string, eventId: string) => void;
  setEventActive: (id: string, active: boolean) => void;
  checkIn: (eventId: string) => { ok: boolean; note?: string };
  claimRefill: () => { ok: boolean; note?: string };
  tick: () => string[];
  setConnection: (patch: { supaUrl?: string; supaKey?: string; siteUrl?: string; apiBase?: string; raribleKey?: string }) => void;
  setAdmin: (isAdmin: boolean) => void;
  replaceRoles: (roles: RoleDef[]) => void;
  applyRoleResult: (input: { isAdmin: boolean; grants: Record<string, boolean>; awarded: { reason: string; points: number }[] }) => void;
  applyAccount: (input: {
    points: number;
    weekly: number;
    isAdmin?: boolean;
    name?: string;
    country?: string;
    avatarUrl?: string;
    walletEvm?: string;
    walletSol?: string;
    onboarded?: boolean;
    ledger?: LedgerRow[];
    bannedUntil?: number | null;
  }) => void;
};

const GROUPS_NOTE = "gacha trader partner verified";
void GROUPS_NOTE;

function meOf(members: Member[]): Member {
  return members.find((m) => m.id === "me") ?? members[0]!;
}

export function banActive(m: Member | undefined): boolean {
  return !!m && !!m.bannedUntil && m.bannedUntil > Date.now();
}

function applyAuto(m: Member, roles: RoleDef[]): Member {
  const rolesState = { ...m.roles };
  for (const role of roles) {
    if (role.rule.type === "manual") {
      if (rolesState[role.id] === undefined) rolesState[role.id] = false;
      continue;
    }
    if (role.rule.type === "min_points") rolesState[role.id] = m.points >= role.rule.min;
    if (role.rule.type === "allowlist") {
      const owned = [evmAddress(m), solAddress(m)].filter(Boolean).map((a) => a.toLowerCase());
      rolesState[role.id] = role.rule.addresses.some((a) => owned.includes(a.trim().toLowerCase()));
    }
    if (role.rule.type === "nft" || role.rule.type === "gacha" || role.rule.type === "og_verified") {
      if (rolesState[role.id] === undefined) rolesState[role.id] = false;
    }
  }
  return { ...m, roles: rolesState };
}

function syncAll(members: Member[], roles: RoleDef[]): Member[] {
  return members.map((m) => applyAuto(m, roles));
}

export function assignedRoles(me: Member, roles: RoleDef[], evm: string, sol: string): { role: RoleDef; why: string }[] {
  const next = applyAuto({ ...me, wallet: evm, walletEvm: evm, walletSol: sol, chain: "evm" }, roles);
  const owned = [evm, sol].map((a) => a.trim().toLowerCase());
  return roles
    .filter((role) => next.roles[role.id])
    .map((role) => {
      if (role.rule.type === "min_points") return { role, why: `${me.points} points clears ${role.rule.min}.` };
      if (role.rule.type === "allowlist") {
        const hit = role.rule.addresses.find((a) => owned.includes(a.trim().toLowerCase()));
        const which = hit && hit.trim().toLowerCase() === evm.trim().toLowerCase() ? "EVM" : "Solana";
        return { role, why: hit ? `${which} wallet is on the list.` : "On the list." };
      }
      if (role.rule.type === "nft") return { role, why: `Holds ${role.rule.min} from that collection.` };
      if (role.rule.type === "gacha") {
        const days = role.rule.days ?? 0;
        return { role, why: days ? `${role.rule.min} rare pulls in the last ${days} days.` : `${role.rule.min} rare pulls.` };
      }
      if (role.rule.type === "og_verified") return { role, why: "Yellow check on the saved EVM wallet." };
      return { role, why: "Already on your account." };
    });
}

const defaultRoles: RoleDef[] = [
  {
    id: "gacha-pilot",
    group: "gacha",
    name: "Gacha Pilot",
    blurb: "Assigned when a gacha pull is indexed to this wallet.",
    badge: false,
    discordRoleId: "",
    rule: { type: "manual" },
  },
  {
    id: "gacha-whale",
    group: "gacha",
    name: "Gacha Whale",
    blurb: "Opens once a collector passes 500 Rarible Points.",
    badge: false,
    discordRoleId: "",
    rule: { type: "min_points", min: 500 },
  },
  {
    id: "trader",
    group: "trader",
    name: "Floor Trader",
    blurb: "Active traders. Auto-grants at 150 points, or toggle it by hand.",
    badge: false,
    discordRoleId: "",
    rule: { type: "min_points", min: 150 },
  },
  {
    id: "market-maker",
    group: "trader",
    name: "Market Maker",
    blurb: "Staff-assigned for desks that actually post size.",
    badge: false,
    discordRoleId: "",
    rule: { type: "manual" },
  },
  {
    id: "partner",
    group: "partner",
    name: "Partnership Collector",
    blurb: "Wallets on the partner allowlist.",
    badge: false,
    discordRoleId: "",
    rule: { type: "allowlist", addresses: [] },
  },
  {
    id: "verified",
    group: "verified",
    name: "Verified",
    blurb: "Yellow check. Staff only.",
    badge: true,
    discordRoleId: "",
    rule: { type: "manual" },
  },
];

function demoMember(
  id: string,
  name: string,
  country: string,
  points: number,
  weekly: number,
  verified: boolean,
): Member {
  return {
    id,
    discordId: id,
    name,
    country,
    wallet: null,
    walletEvm: null,
    walletSol: null,
    chain: null,
    walletPreview: false,
    xHandle: null,
    points,
    weekly,
    seedWeekly: weekly,
    roles: { verified },
    bannedUntil: null,
    isAdmin: false,
    avatarUrl: null,
  };
}

const COLLECTIONS = ["Volt Frames", "Black Letter", "Floor Relics", "Yellow Room", "Droid Studies"];
const RARITIES = ["Common", "Uncommon", "Rare", "Mythic"];

function seedFeed(): FeedItem[] {
  const now = Date.now();
  const items: FeedItem[] = [];
  for (let i = 0; i < 8; i++) {
    const sale = i % 2 === 0;
    const name = COLLECTIONS[i % COLLECTIONS.length]!;
    items.push(
      sale
        ? {
            id: `seed-s-${i}`,
            kind: "sale",
            title: `${name} #${120 + i * 17}`,
            subtitle: "Sale",
            meta: `${(0.12 + i * 0.07).toFixed(2)} ETH`,
            at: now - i * 1000 * 60 * 6,
          }
        : {
            id: `seed-g-${i}`,
            kind: "gacha",
            title: `${RARITIES[i % RARITIES.length]} pull`,
            subtitle: "Droid Crate",
            meta: `#${8800 + i}`,
            at: now - i * 1000 * 60 * 6,
          },
    );
  }
  return items;
}

function freshMe(): Member {
  return {
    id: "me",
    discordId: "",
    name: "You",
    country: null,
    wallet: null,
    walletEvm: null,
    walletSol: null,
    chain: null,
    walletPreview: false,
    xHandle: null,
    points: 0,
    weekly: 0,
    seedWeekly: 0,
    roles: {},
    bannedUntil: null,
    isAdmin: false,
    avatarUrl: null,
  };
}

function initialMembers(): Member[] {
  return syncAll(
    [
      freshMe(),
      demoMember("88421", "mina", "NL", 980, 260, true),
      demoMember("88422", "ocelot", "EC", 870, 240, true),
      demoMember("88423", "bram", "DE", 760, 180, false),
      demoMember("88424", "solace", "US", 640, 220, true),
      demoMember("88425", "quito", "MX", 510, 140, false),
      demoMember("88426", "nola", "FR", 430, 90, false),
      demoMember("88427", "reef", "JP", 390, 160, true),
      demoMember("88428", "polder", "NL", 275, 70, false),
    ],
    defaultRoles,
  );
}

let drawing = new Set<string>();

export const useFloor = create<FloorState>()(
  persist(
    (set, get) => ({
      discordLinked: false,
      onboarded: false,
      members: initialMembers(),
      roles: defaultRoles,
      ledger: [],
      raffles: [],
      feed: seedFeed(),
      events: [],
      channels: { verify: "", gacha: "", sales: "", leaderboard: "", raffles: "", stage: "" },
      weekKey: weekKey(),
      refillDay: "",
      supaUrl: "",
      supaKey: "",
      siteUrl: "",
      apiBase: "",
      raribleKey: "",
      verifyT: "",
      verifyS: "",
      hydrated: false,
      linkDiscord: (discordId, name, asAdmin, avatarUrl, stamp, sig) =>
        set((s) => ({
          discordLinked: true,
          verifyT: stamp || s.verifyT,
          verifyS: sig || s.verifyS,
          members: syncAll(
            s.members.map((m) =>
              m.id === "me"
                ? {
                    ...m,
                    discordId: discordId.trim(),
                    name: name.trim().slice(0, 32) || "collector",
                    isAdmin: stamp && sig ? false : asAdmin || m.isAdmin,
                    avatarUrl: avatarUrl ? avatarUrl : m.avatarUrl,
                    points: m.discordId ? m.points : 0,
                    weekly: m.discordId ? m.weekly : 0,
                  }
                : m,
            ),
            s.roles,
          ),
        })),
      completeOnboarding: (input) =>
        set((s) => ({
          onboarded: true,
          members: syncAll(
            s.members.map((m) =>
              m.id === "me"
                ? {
                    ...m,
                    wallet: input.evm || input.sol,
                    walletEvm: input.evm || null,
                    walletSol: input.sol || null,
                    chain: input.evm ? "evm" : "solana",
                    walletPreview: input.preview,
                    country: input.country,
                  }
                : m,
            ),
            s.roles,
          ),
        })),
      setWallets: (evm, sol) => {
        const evmClean = evm.trim();
        const solClean = sol.trim();
        if (!/^0x[a-fA-F0-9]{40}$/.test(evmClean)) return { ok: false, note: "That is not an EVM address." };
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(solClean)) return { ok: false, note: "That is not a Solana address." };
        set((s) => ({
          members: syncAll(
            s.members.map((m) =>
              m.id === "me"
                ? { ...m, wallet: evmClean, walletEvm: evmClean, walletSol: solClean, chain: "evm", walletPreview: false }
                : m,
            ),
            s.roles,
          ),
        }));
        return { ok: true };
      },
      setWalletSide: (chain, address) => {
        const clean = address.trim();
        const current = get().members.find((m) => m.id === "me");
        const evm = chain === "evm" ? clean : evmAddress(current ?? {});
        const sol = chain === "solana" ? clean : solAddress(current ?? {});
        if (chain === "evm" && !/^0x[a-fA-F0-9]{40}$/.test(evm)) return { ok: false, note: "That is not an EVM address.", evm, sol };
        if (chain === "solana" && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(sol)) return { ok: false, note: "That is not a Solana address.", evm, sol };
        set((s) => ({
          members: syncAll(
            s.members.map((m) =>
              m.id === "me"
                ? { ...m, wallet: evm || sol, walletEvm: evm || null, walletSol: sol || null, chain: evm ? "evm" : "solana", walletPreview: false }
                : m,
            ),
            s.roles,
          ),
        }));
        return { ok: true, evm, sol };
      },
      setX: (handle) =>
        set((s) => ({
          members: s.members.map((m) => (m.id === "me" ? { ...m, xHandle: handle.replace(/^@/, "") } : m)),
        })),
      setAvatar: (url) =>
        set((s) => ({
          members: s.members.map((m) => (m.id === "me" ? { ...m, avatarUrl: url || null } : m)),
        })),
      replayOnboarding: () => set({ onboarded: false }),
      movePoints: (memberId, delta, reason, kind = delta >= 0 ? "earn" : "spend", sync = true) => {
        const state = get();
        const member = state.members.find((m) => m.id === memberId);
        if (!member) return { ok: false, applied: 0, note: "Unknown member" };
        let applied = Math.trunc(delta);
        if (kind === "spend") {
          if (applied >= 0) return { ok: false, applied: 0, note: "Nothing to spend" };
          if (member.points + applied < 0) return { ok: false, applied: 0, note: "Not enough points" };
        }
        if ((kind === "earn" || (kind === "admin" && applied > 0)) && banActive(member) && kind !== "admin") {
          return { ok: false, applied: 0, note: "Earning is paused" };
        }
        if (kind === "earn" && banActive(member)) return { ok: false, applied: 0, note: "Earning is paused" };
        if (applied === 0) return { ok: false, applied: 0, note: "Zero" };
        const row: LedgerRow = { id: uid("pt"), at: Date.now(), memberId, delta: applied, reason };
        if (sync && memberId === "me" && (kind === "earn" || kind === "spend" || kind === "refund")) {
          void import("@/lib/floor-api").then(({ syncPoints }) => syncPoints(applied, reason, kind));
        }
        set((s) => ({
          ledger: [row, ...s.ledger].slice(0, 80),
          members: syncAll(
            s.members.map((m) => {
              if (m.id !== memberId) return m;
              const weekly = kind === "earn" ? m.weekly + applied : m.weekly;
              return { ...m, points: m.points + applied, weekly };
            }),
            s.roles,
          ),
        }));
        return { ok: true, applied };
      },
      setRole: (memberId, roleId, value) =>
        set((s) => ({
          members: s.members.map((m) =>
            m.id === memberId ? { ...m, roles: { ...m.roles, [roleId]: value } } : m,
          ),
        })),
      saveRole: (role) =>
        set((s) => {
          const roles = s.roles.some((r) => r.id === role.id)
            ? s.roles.map((r) => (r.id === role.id ? role : r))
            : [...s.roles, role];
          return { roles, members: syncAll(s.members, roles) };
        }),
      deleteRole: (roleId) =>
        set((s) => {
          const roles = s.roles.filter((r) => r.id !== roleId);
          return {
            roles,
            members: syncAll(
              s.members.map((m) => {
                const next = { ...m.roles };
                delete next[roleId];
                return { ...m, roles: next };
              }),
              roles,
            ),
          };
        }),
      ban: (memberId, until) =>
        set((s) => ({
          members: s.members.map((m) => (m.id === memberId ? { ...m, bannedUntil: until } : m)),
        })),
      liftBan: (memberId) =>
        set((s) => ({
          members: s.members.map((m) => (m.id === memberId ? { ...m, bannedUntil: null } : m)),
        })),
      setChannel: (key, value) => set((s) => ({ channels: { ...s.channels, [key]: value.trim() } })),
      createRaffle: (input) => {
        const live = get().raffles.length;
        if (live >= 3) return { ok: false, note: "Three machines are already on the floor. Release a drawn one first." };
        const title = input.title.trim();
        const image = input.image.trim();
        const link = input.link.trim();
        if (!title) return { ok: false, note: "Name the NFT." };
        if (!/^https:\/\//.test(image)) return { ok: false, note: "Picture needs an https link." };
        if (!/^https:\/\//.test(link)) return { ok: false, note: "NFT link needs to be https." };
        if (input.endsAt <= Date.now()) return { ok: false, note: "The clock has to be in the future." };
        const roleIds = [...new Set((input.roleIds.length ? input.roleIds : input.roleId ? [input.roleId] : []).map((id) => id.trim()).filter(Boolean))];
        const maxTickets = Math.min(100, Math.max(1, Math.trunc(input.maxTickets) || 20));
        const raffle: Raffle = {
          id: uid("raffle"),
          title,
          prize: title,
          detail: input.detail.trim().slice(0, 400),
          image,
          link,
          roleId: roleIds[0] ?? "",
          roleIds,
          maxTickets,
          endsAt: input.endsAt,
          status: "open",
          entries: [],
          nextTicket: 1,
        };
        set((s) => ({ raffles: [raffle, ...s.raffles] }));
        get().pushFeed({ kind: "gacha", title: `Raffle open · ${raffle.title}`, subtitle: raffle.prize, meta: "Live" });
        return { ok: true };
      },
      buyTickets: (raffleId, count) => {
        const me = meOf(get().members);
        if (!get().onboarded) return { ok: false, note: "Finish verification first." };
        if (!get().discordLinked || !me.discordId) return { ok: false, note: "Link Discord before you enter." };
        if (!hasWallet(me)) return { ok: false, note: "Save an EVM or a Solana address first." };
        if (banActive(me)) return { ok: false, note: "Paused accounts cannot buy tickets." };
        const n = Math.trunc(count);
        const afford = Math.floor(me.points / TICKET_COST);
        const raffle = get().raffles.find((r) => r.id === raffleId);
        if (!raffle || raffle.status !== "open" || raffle.endsAt <= Date.now()) {
          return { ok: false, note: "That raffle is closed." };
        }
        const held = raffle.entries.filter((entry) => entry.memberId === "me" || entry.discordId === me.discordId).length;
        const cap = raffleCap(raffle);
        const room = cap - held;
        if (room < 1) return { ok: false, note: `${cap} tickets is the limit on this raffle.` };
        if (n < 1 || n > afford || n > room) {
          if (afford < 1) return { ok: false, note: "100 points buys one ticket." };
          if (n > room) return { ok: false, note: room === 1 ? "You can lock 1 more ticket." : `You can lock ${room} more.` };
          return { ok: false, note: `You can lock ${afford}.` };
        }
        const needed = raffleRoleIds(raffle).filter((id) => !me.roles[id]);
        if (needed.length) {
          const names = needed.map((id) => get().roles.find((role) => role.id === id)?.name || "a role");
          return { ok: false, note: `Needs ${names.join(", ")}.` };
        }
        const spent = get().movePoints("me", -(n * TICKET_COST), `Raffle ticket · ${raffle.title}`, "spend");
        if (!spent.ok) return spent;
        set((s) => ({
          raffles: s.raffles.map((r) => {
            if (r.id !== raffleId) return r;
            const entries = r.entries.slice();
            for (let i = 0; i < n; i++) {
              entries.push({
                memberId: "me",
                ticket: r.nextTicket + i,
                discordId: me.discordId,
                name: me.name,
                walletEvm: me.walletEvm,
                walletSol: me.walletSol,
              });
            }
            return { ...r, entries, nextTicket: r.nextTicket + n };
          }),
        }));
        return { ok: true };
      },
      drawRaffle: async (raffleId) => {
        if (drawing.has(raffleId)) return { ok: false };
        drawing.add(raffleId);
        try {
        const raffle = get().raffles.find((r) => r.id === raffleId);
        if (!raffle || raffle.status === "drawn" || /^[0-9a-f-]{36}$/i.test(raffleId)) return { ok: false, note: "Already drawn." };
        const entries = Array.isArray(raffle.entries) ? raffle.entries : [];
        if (entries.length === 0) {
          set((s) => ({
            raffles: s.raffles.map((r) =>
              r.id === raffleId
                ? {
                    ...r,
                    status: "drawn",
                    endsAt: Math.min(r.endsAt, Date.now()),
                    draw: {
                      winningTicket: 0,
                      winnerId: null,
                      shuffleHash: "no-entries",
                      index: 0,
                      orderLength: 0,
                      sample: [],
                      at: Date.now(),
                    },
                  }
                : r,
            ),
          }));
          return { ok: true, note: "No tickets. Closed empty." };
        }
        const drawn = await drawTickets(entries.map((e) => e.ticket));
        const winner = entries.find((e) => e.ticket === drawn.winningTicket);
        const winnerMember = get().members.find((m) => m.id === winner?.memberId);
        const winnerEvm = winner?.walletEvm || winnerMember?.walletEvm || null;
        const winnerSol = winner?.walletSol || winnerMember?.walletSol || null;
        const winnerName = winner?.name || winnerMember?.name || "unknown";
        const winnerDiscordId = winner?.discordId || winnerMember?.discordId || "";
        set((s) => ({
          raffles: s.raffles.map((r) =>
            r.id === raffleId
              ? {
                  ...r,
                  status: "drawn",
                  endsAt: Math.min(r.endsAt, Date.now()),
                  draw: {
                    winningTicket: drawn.winningTicket,
                    winnerId: winner?.memberId ?? null,
                    winnerName,
                    winnerDiscordId,
                    winnerEvm,
                    winnerSol,
                    shuffleHash: drawn.hash,
                    index: drawn.index,
                    orderLength: drawn.order.length,
                    sample: drawn.sample,
                    at: Date.now(),
                  },
                }
              : r,
          ),
        }));
        get().pushFeed({
          kind: "gacha",
          title: `Raffle won · ${raffle.title}`,
          subtitle: winnerName,
          meta: `Ticket ${drawn.winningTicket}`,
        });
        return { ok: true, note: "raffle won" };
        } finally {
          drawing.delete(raffleId);
        }
      },
      removeRaffle: (raffleId) => {
        const raffle = get().raffles.find((r) => r.id === raffleId);
        if (!raffle) return { ok: false, note: "Missing raffle." };
        if (raffle.status === "open") {
          const counts = new Map<string, number>();
          for (const entry of raffle.entries) counts.set(entry.memberId, (counts.get(entry.memberId) ?? 0) + 1);
          for (const [memberId, n] of counts) {
            get().movePoints(memberId, n * TICKET_COST, `Raffle refund · ${raffle.title}`, "refund", false);
          }
        }
        set((s) => ({ raffles: s.raffles.filter((r) => r.id !== raffleId) }));
        return { ok: true, note: raffle.status === "open" ? "Raffle deleted. Tickets refunded." : "Machine released." };
      },
      pushFeed: (item) =>
        set((s) => ({
          feed: [{ id: uid("feed"), at: item.at ?? Date.now(), kind: item.kind, title: item.title, subtitle: item.subtitle, meta: item.meta }, ...s.feed].slice(0, 40),
        })),
      createEvent: (name, points, url, guildId, eventId) =>
        set((s) => ({
          events: [
            {
              id: uid("stage"),
              name: name.trim() || "Stage",
              points: Math.max(1, Math.trunc(points)),
              active: true,
              attendees: [],
              url,
              guildId,
              eventId,
            },
            ...s.events.filter((event) => event.eventId !== eventId),
          ],
        })),
      setEventActive: (id, active) =>
        set((s) => ({ events: s.events.map((e) => (e.id === id ? { ...e, active } : e)) })),
      checkIn: (eventId) => {
        const me = meOf(get().members);
        if (!get().onboarded) return { ok: false, note: "Finish verification first." };
        if (banActive(me)) return { ok: false, note: "Earning is paused." };
        const event = get().events.find((e) => e.id === eventId);
        if (!event || !event.active) return { ok: false, note: "That stage is dark." };
        if (event.attendees.includes("me")) return { ok: false, note: "Already checked in." };
        const earned = get().movePoints("me", event.points, `Stage · ${event.name}`, "earn", false);
        if (!earned.ok) return { ok: false, note: earned.note };
        set((s) => ({
          events: s.events.map((e) => (e.id === eventId ? { ...e, attendees: [...e.attendees, "me"] } : e)),
        }));
        return { ok: true };
      },
      claimRefill: () => {
        const day = new Date().toISOString().slice(0, 10);
        const me = meOf(get().members);
        if (get().refillDay === day) return { ok: false, note: "Refill already used today." };
        if (me.points >= 20) return { ok: false, note: "You still have points." };
        if (banActive(me)) return { ok: false, note: "Earning is paused." };
        set({ refillDay: day });
        return get().movePoints("me", 40, "Floor refill", "earn");
      },
      tick: () => {
        const notices: string[] = [];
        const current = get();
        const members = Array.isArray(current.members) ? current.members.filter((m) => m && m.id) : [];
        const raffles = Array.isArray(current.raffles) ? current.raffles : [];
        if (!members.some((m) => m.id === "me") || !Array.isArray(current.raffles)) {
          set({
            members: members.some((m) => m.id === "me") ? members : [freshMe(), ...members],
            raffles,
          });
        }
        const key = weekKey();
        if (get().weekKey !== key) set({ weekKey: key });
        const now = Date.now();
        const due = get().raffles.filter((r) => r && r.status === "open" && r.endsAt <= now && !/^[0-9a-f-]{36}$/i.test(r.id));
        for (const r of due) {
          const justEnded = now - r.endsAt < 20000;
          const sample = r.id === "raffle-tcg" || r.id === "raffle-nft";
          void get().drawRaffle(r.id).then((res) => {
            if (res.note === "raffle won" && justEnded && !sample) toast("raffle won");
          });
        }
        return notices;
      },
      setConnection: (patch) => set(patch),
      setAdmin: (isAdmin) =>
        set((s) => ({
          members: s.members.map((m) => (m.id === "me" ? { ...m, isAdmin } : m)),
        })),
      replaceRoles: (roles) => set((s) => ({ roles, members: syncAll(s.members, roles) })),
      applyRoleResult: (input) => {
        set((s) => ({
          members: s.members.map((m) =>
            m.id === "me" ? { ...m, isAdmin: input.isAdmin, roles: { ...m.roles, ...input.grants } } : m,
          ),
        }));
      },
      applyAccount: (input) =>
        set((s) => ({
          onboarded: input.onboarded ? true : s.onboarded,
          ledger: input.ledger ? [...input.ledger, ...s.ledger.filter((row) => row.memberId !== "me")].slice(0, 80) : s.ledger,
          members: syncAll(
            s.members.map((m) => {
              if (m.id !== "me") return m;
              const evm = input.walletEvm || m.walletEvm;
              const sol = input.walletSol || m.walletSol;
              return {
                ...m,
                name: input.name || m.name,
                country: input.country || m.country,
                avatarUrl: input.avatarUrl || m.avatarUrl,
                wallet: evm || sol || m.wallet,
                walletEvm: evm,
                walletSol: sol,
                chain: evm ? "evm" : sol ? "solana" : m.chain,
                walletPreview: input.walletEvm && input.walletSol ? false : m.walletPreview,
                points: input.points,
                weekly: input.weekly,
                isAdmin: typeof input.isAdmin === "boolean" ? input.isAdmin : m.isAdmin,
                bannedUntil: input.bannedUntil === undefined ? m.bannedUntil : input.bannedUntil,
              };
            }),
            s.roles,
          ),
        })),
    }),
    {
      name: "rarible-droid-v1",
      version: 2,
      skipHydration: true,
      migrate: (persisted) =>
        ({ ...(persisted && typeof persisted === "object" ? persisted : {}), raffles: [] }) as never,
      partialize: (s) => ({
        discordLinked: s.discordLinked,
        onboarded: s.onboarded,
        members: s.members,
        roles: s.roles,
        ledger: s.ledger,
        raffles: s.raffles,
        feed: s.feed,
        events: s.events,
        channels: s.channels,
        weekKey: s.weekKey,
        refillDay: s.refillDay,
        supaUrl: s.supaUrl,
        supaKey: s.supaKey,
        siteUrl: s.siteUrl,
        apiBase: s.apiBase,
        raribleKey: s.raribleKey,
        verifyT: s.verifyT,
        verifyS: s.verifyS,
      }),
    },
  ),
);

export function useMe(): Member | undefined {
  return useFloor((s) => s.members.find((m) => m.id === "me"));
}
