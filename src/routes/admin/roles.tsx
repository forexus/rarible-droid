import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, Button, Field, Panel } from "@/components/bits";
import { uid } from "@/lib/cards";
import { deleteRoleRemote, listMembers, roleCensus, saveRoleRemote } from "@/lib/floor-api";
import { useFloor } from "@/lib/store";
import type { NftChain, RoleDef, RoleGroup, RoleRule } from "@/lib/types";

export const Route = createFileRoute("/admin/roles")({ component: RolesPage });

const groups: RoleGroup[] = ["gacha", "trader", "partner", "verified", "gaming"];
const chains: { id: NftChain; label: string }[] = [
  { id: "ethereum", label: "Ethereum" },
  { id: "base", label: "Base" },
  { id: "polygon", label: "Polygon" },
  { id: "robinhood", label: "Robinhood" },
  { id: "solana", label: "Solana" },
];
const games: Record<string, string> = {
  "hex-match": "Hex & Match",
  klondike: "Solitaire",
  freecell: "FreeCell",
  tripeaks: "TriPeaks Solitaire",
  snakes: "R-Snakes",
  "bust-a-bot": "Bust-A-Bot",
  orbit: "Orbit Rush",
  "mint-rush": "Mint Rush+",
  "r-hunt": "R-Hunt",
  slots: "Rarible Slots",
  roulette: "Roulette",
  "r-pool": "R-Pool",
  "r-snooker": "R-Snooker",
  solvable: "Solvable",
};

type Holder = { discordId: string; username: string; avatarUrl: string };
type Census = { total: number; people: Holder[] };

function blank(): RoleDef {
  return { id: "", group: "gacha", name: "", blurb: "", badge: false, discordRoleId: "", rule: { type: "manual" } };
}

function chainLabel(id: NftChain): string {
  return chains.find((chain) => chain.id === id)?.label ?? id;
}

function shortAddress(value: string): string {
  const text = value.trim();
  if (text.length <= 14) return text;
  return `${text.slice(0, 6)}…${text.slice(-4)}`;
}

function ruleFacts(rule: RoleRule): { title: string; detail: string } {
  if (rule.type === "manual") return { title: "Manual", detail: "Staff turns this on for a member." };
  if (rule.type === "game_played") return { title: "Played a game", detail: `${games[rule.game] ?? rule.game} · ${rule.min} recorded play${rule.min === 1 ? "" : "s"}` };
  if (rule.type === "min_points") return { title: "Points", detail: `${rule.min} points or more` };
  if (rule.type === "allowlist") return { title: "Allowlist", detail: `${rule.addresses.length} wallet${rule.addresses.length === 1 ? "" : "s"}` };
  if (rule.type === "nft") return { title: "NFT holding", detail: `${rule.min} on ${chainLabel(rule.chain)}${rule.collection ? ` · ${shortAddress(rule.collection)}` : ""}${rule.points ? ` · ${rule.points} pts once` : ""}` };
  if (rule.type === "gacha") return { title: "Rare gacha", detail: `${rule.min} rare pull${rule.min === 1 ? "" : "s"}${rule.days ? ` in the last ${rule.days} days` : ""}${rule.points ? ` · ${rule.points} pts once` : ""}` };
  return { title: "OG Rarible", detail: `Yellow verified check${rule.points ? ` · ${rule.points} pts once` : ""}` };
}

function RolesPage() {
  const roles = useFloor((s) => s.roles);
  const members = useFloor((s) => s.members);
  const save = useFloor((s) => s.saveRole);
  const remove = useFloor((s) => s.deleteRole);
  const setRole = useFloor((s) => s.setRole);
  const [draft, setDraft] = useState<RoleDef>(blank());
  const [busy, setBusy] = useState(false);
  const [census, setCensus] = useState<Record<string, Census>>({});
  const roleKey = roles.map((role) => role.id).join("|");

  useEffect(() => {
    const ids = roleKey ? roleKey.split("|").filter(Boolean) : [];
    if (!ids.length) return;
    let on = true;
    void (async () => {
      const remote = await roleCensus(ids);
      if (!on) return;
      if (remote.ok) {
        setCensus(remote.census);
        return;
      }
      const next: Record<string, Census> = {};
      for (const id of ids) {
        const res = await listMembers({ page: 1, size: 10, role: id });
        if (!on) return;
        if (!res.ok) continue;
        next[id] = {
          total: res.total,
          people: res.members.slice(0, 6).map((member) => ({ discordId: member.discordId, username: member.username, avatarUrl: member.avatarUrl })),
        };
        setCensus({ ...next });
      }
    })();
    return () => {
      on = false;
    };
  }, [roleKey]);

  async function commit(role: RoleDef): Promise<boolean> {
    const id = role.id || uid(role.group);
    const next = { ...role, id, name: role.name.trim() };
    setBusy(true);
    const res = await saveRoleRemote(next);
    setBusy(false);
    if (!res.ok) {
      toast(res.note);
      return false;
    }
    save(next);
    toast("Role saved");
    return true;
  }

  const grants = Object.values(census).reduce((sum, row) => sum + row.total, 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Panel>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-volt">Roles</p>
          <p className="mt-1 font-wordmark text-4xl">{roles.length}</p>
          <p className="text-sm text-mute">Rules that can grant a Discord role.</p>
        </Panel>
        <Panel>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-volt">Holders</p>
          <p className="mt-1 font-wordmark text-4xl">{Object.keys(census).length ? grants : "—"}</p>
          <p className="text-sm text-mute">Saved accounts with the role. Someone with two roles counts twice.</p>
        </Panel>
      </div>
      <Panel className="space-y-3">
        <h2 className="font-wordmark text-2xl">New role</h2>
        <Button variant="ghost" onClick={() => setDraft({ ...blank(), name: "Halloween", group: "gaming", blurb: "Played Hex & Match during Halloween.", rule: { type: "game_played", game: "hex-match", min: 1 } })}>Halloween game role preset</Button>
        <p className="text-sm text-mute">NFT and gacha rules are checked against the wallets saved at onboarding. Points are awarded once, by the bot.</p>
        <Field label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <label className="block text-sm">
          <span className="mb-1 block text-mute">Group</span>
          <select
            className="min-h-11 w-full rounded-lg border border-line bg-ink px-3"
            value={draft.group}
            onChange={(e) => setDraft({ ...draft, group: e.target.value as RoleGroup, badge: e.target.value === "verified" })}
          >
            {groups.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
        </label>
        <Field label="Discord role ID" value={draft.discordRoleId} onChange={(e) => setDraft({ ...draft, discordRoleId: e.target.value })} />
        <Field label="Note" value={draft.blurb} onChange={(e) => setDraft({ ...draft, blurb: e.target.value })} />
        <RuleEditor rule={draft.rule} onChange={(rule) => setDraft({ ...draft, rule })} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.badge} onChange={(e) => setDraft({ ...draft, badge: e.target.checked })} />
          Yellow verified badge
        </label>
        <Button
          disabled={busy}
          onClick={() => {
            if (!draft.name.trim()) {
              toast("Name the role.");
              return;
            }
            void commit({ ...draft, id: "" }).then((ok) => {
              if (ok) setDraft(blank());
            });
          }}
        >
          Add role
        </Button>
      </Panel>
      {roles.map((role) => (
        <RoleCard key={role.id} role={role} census={census[role.id]} onSave={commit} onRemove={remove} members={members} setRole={setRole} />
      ))}
    </div>
  );
}

function RoleCard({
  role,
  census,
  onSave,
  onRemove,
  members,
  setRole,
}: {
  role: RoleDef;
  census?: Census;
  onSave: (role: RoleDef) => Promise<boolean>;
  onRemove: (id: string) => void;
  members: { id: string; name: string; discordId: string; roles: Record<string, boolean> }[];
  setRole: (memberId: string, roleId: string, value: boolean) => void;
}) {
  const [rule, setRule] = useState(role.rule);
  const [discordRoleId, setDiscordRoleId] = useState(role.discordRoleId);
  const [open, setOpen] = useState(false);
  const facts = ruleFacts(role.rule);
  const holders = census?.total;
  return (
    <article className="overflow-hidden rounded-card border border-line bg-ink-2">
      <div className="flex items-start justify-between gap-4 p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-volt">{role.group}</p>
            {role.badge ? <span className="rounded-full border border-volt px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-volt">Badge</span> : null}
          </div>
          <h3 className="mt-1 truncate font-wordmark text-3xl">{role.name}</h3>
          {role.blurb ? <p className="mt-1 max-w-xl text-sm text-mute">{role.blurb}</p> : null}
        </div>
        <div className="shrink-0 rounded-xl border border-volt/50 bg-ink px-4 py-2 text-right">
          <p className="font-wordmark text-4xl leading-none text-volt">{holders === undefined ? "—" : holders}</p>
          <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-mute">{holders === 1 ? "Holder" : "Holders"}</p>
        </div>
      </div>
      <dl className="grid border-y border-line sm:grid-cols-3">
        <div className="border-b border-line px-4 py-3 sm:border-b-0 sm:border-r">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mute">Rule</dt>
          <dd className="mt-1 text-sm">{facts.title}</dd>
        </div>
        <div className="border-b border-line px-4 py-3 sm:border-b-0 sm:border-r">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mute">Unlock</dt>
          <dd className="mt-1 text-sm">{facts.detail}</dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mute">Discord role</dt>
          <dd className="mt-1 break-all font-mono text-sm">{role.discordRoleId || "Not linked"}</dd>
        </div>
      </dl>
      {census && census.people.length ? (
        <div className="flex items-center gap-3 px-4 pt-4">
          <div className="flex -space-x-2">
            {census.people.map((person) => (
              <Avatar key={person.discordId} seed={person.discordId} url={person.avatarUrl || null} className="h-8 w-8 ring-2 ring-ink-2" />
            ))}
          </div>
          <p className="min-w-0 truncate text-xs text-mute">
            {census.people.map((person) => person.username).join(", ")}
            {holders !== undefined && holders > census.people.length ? ` · +${holders - census.people.length} more` : ""}
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 p-4">
        <Button variant="ghost" onClick={() => setOpen((value) => !value)}>{open ? "Close" : "Edit rule"}</Button>
        <Button
          variant="ghost"
          onClick={() => {
            void deleteRoleRemote(role.id).then((res) => {
              if (!res.ok) {
                toast(res.note);
                return;
              }
              onRemove(role.id);
            });
          }}
        >
          Remove
        </Button>
      </div>
      {open ? (
        <div className="space-y-3 border-t border-line p-4">
          <Field label="Discord role ID" value={discordRoleId} onChange={(e) => setDiscordRoleId(e.target.value.trim())} />
          <RuleEditor rule={rule} onChange={setRule} />
          <Button onClick={() => void onSave({ ...role, rule, discordRoleId })}>Save rule</Button>
          {rule.type === "manual" ? (
            <ul className="space-y-1">
              {members.filter((m) => m.id === "me" || /^\d{15,22}$/.test(m.discordId)).map((m) => (
                <li key={m.id} className="flex items-center justify-between text-sm">
                  <span>{m.name}</span>
                  <button type="button" className="min-h-11 px-2 text-volt" onClick={() => setRole(m.id, role.id, !m.roles[role.id])}>
                    {m.roles[role.id] ? "On" : "Off"}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-mute">Game roles are checked after validated play. Check roles on the profile retries pending grants. Wallet rules keep their existing checks.</p>
          )}
        </div>
      ) : null}
    </article>
  );
}

function RuleEditor({ rule, onChange }: { rule: RoleRule; onChange: (rule: RoleRule) => void }) {
  return (
    <div className="space-y-2">
      <select
        className="min-h-11 w-full rounded-lg border border-line bg-ink px-3 text-sm"
        value={rule.type}
        onChange={(e) => {
          const type = e.target.value;
          if (type === "game_played") onChange({ type: "game_played", game: "hex-match", min: 1 });
          if (type === "manual") onChange({ type: "manual" });
          if (type === "min_points") onChange({ type: "min_points", min: 100 });
          if (type === "allowlist") onChange({ type: "allowlist", addresses: [] });
          if (type === "nft") onChange({ type: "nft", chain: "ethereum", collection: "", min: 1, points: 0 });
          if (type === "gacha") onChange({ type: "gacha", min: 1, points: 0, days: 30 });
          if (type === "og_verified") onChange({ type: "og_verified", points: 0 });
        }}
      >
        <option value="manual">Manual</option>
        <option value="game_played">Played a game</option>
        <option value="min_points">Minimum points</option>
        <option value="allowlist">Wallet allowlist</option>
        <option value="nft">NFT holding</option>
        <option value="gacha">Rare gacha pulls</option>
        <option value="og_verified">OG Rarible yellow check</option>
      </select>
      {rule.type === "game_played" ? (<>
        <label className="block text-sm"><span className="mb-1 block text-mute">Game</span><select className="min-h-11 w-full rounded-lg border border-line bg-ink px-3" value={rule.game} onChange={(e) => onChange({ ...rule, game: e.target.value })}>
          {[["hex-match","Hex & Match"],["klondike","Solitaire"],["freecell","FreeCell"],["tripeaks","TriPeaks Solitaire"],["snakes","R-Snakes"],["bust-a-bot","Bust-A-Bot"],["orbit","Orbit Rush"],["mint-rush","Mint Rush+"],["r-hunt","R-Hunt"],["slots","Rarible Slots"],["roulette","Roulette"],["r-pool","R-Pool"],["r-snooker","R-Snooker"],["solvable","Solvable"]].map(([id,label]) => <option value={id} key={id}>{label}</option>)}
        </select></label>
        <Field label="Minimum recorded plays" type="number" min={1} max={10000} value={rule.min} onChange={(e) => onChange({ ...rule, min: Math.max(1, Math.min(10000, Number(e.target.value) || 1)) })} />
        <p className="text-xs text-mute">Hex & Match counts the first valid swap on each attempt, not opening the page. Other games use their recorded game rewards or wagers. Enter the existing Discord role ID above. The bot needs Manage Roles and a higher role position.</p>
      </>) : null}
      {rule.type === "min_points" ? (
        <Field label="Minimum points" type="number" value={rule.min} onChange={(e) => onChange({ type: "min_points", min: Number(e.target.value) })} />
      ) : null}
      {rule.type === "allowlist" ? (
        <label className="block text-sm">
          <span className="mb-1 block text-mute">Addresses, one per line</span>
          <textarea
            className="min-h-28 w-full rounded-lg border border-line bg-ink p-3"
            value={rule.addresses.join("\n")}
            onChange={(e) => onChange({ type: "allowlist", addresses: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean) })}
          />
        </label>
      ) : null}
      {rule.type === "nft" ? (
        <>
          <label className="block text-sm">
            <span className="mb-1 block text-mute">Blockchain</span>
            <select
              className="min-h-11 w-full rounded-lg border border-line bg-ink px-3"
              value={rule.chain}
              onChange={(e) => onChange({ ...rule, chain: e.target.value as NftChain })}
            >
              {chains.map((chain) => (
                <option key={chain.id} value={chain.id}>{chain.label}</option>
              ))}
            </select>
          </label>
          <Field label="NFT collection address" value={rule.collection} onChange={(e) => onChange({ ...rule, collection: e.target.value.trim() })} placeholder="0x… or Solana mint" />
          <Field label="NFTs required" type="number" value={rule.min} onChange={(e) => onChange({ ...rule, min: Number(e.target.value) })} />
          <Field label="Points awarded once" type="number" value={rule.points} onChange={(e) => onChange({ ...rule, points: Number(e.target.value) })} />
        </>
      ) : null}
      {rule.type === "gacha" ? (
        <>
          <Field label="Rare pulls required" type="number" value={rule.min} onChange={(e) => onChange({ type: "gacha", min: Number(e.target.value), points: rule.points, days: rule.days ?? 30 })} />
          <Field label="Only pulls from the last days" type="number" value={rule.days ?? 30} onChange={(e) => onChange({ type: "gacha", min: rule.min, points: rule.points, days: Number(e.target.value) })} />
          <Field label="Points awarded once" type="number" value={rule.points} onChange={(e) => onChange({ type: "gacha", min: rule.min, points: Number(e.target.value), days: rule.days ?? 30 })} />
          <p className="text-xs text-mute">Use 1 pull and 30 days for anyone who pulled a rare pack in the last month. 0 days counts every rare pull.</p>
        </>
      ) : null}
      {rule.type === "og_verified" ? (
        <>
          <Field label="Points awarded once" type="number" value={rule.points} onChange={(e) => onChange({ type: "og_verified", points: Number(e.target.value) })} />
          <p className="text-xs text-mute">Looks up the saved EVM wallet on OG Rarible. The yellow check is the VERIFIED badge. A Solana-only account cannot match.</p>
        </>
      ) : null}
    </div>
  );
}
