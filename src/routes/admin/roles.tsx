import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, Panel } from "@/components/bits";
import { uid } from "@/lib/cards";
import { deleteRoleRemote, saveRoleRemote } from "@/lib/floor-api";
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

function blank(): RoleDef {
  return { id: "", group: "gacha", name: "", blurb: "", badge: false, discordRoleId: "", rule: { type: "manual" } };
}

function RolesPage() {
  const roles = useFloor((s) => s.roles);
  const members = useFloor((s) => s.members);
  const save = useFloor((s) => s.saveRole);
  const remove = useFloor((s) => s.deleteRole);
  const setRole = useFloor((s) => s.setRole);
  const [draft, setDraft] = useState<RoleDef>(blank());
  const [busy, setBusy] = useState(false);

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

  return (
    <div className="space-y-4">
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
        <RoleCard key={role.id} role={role} onSave={commit} onRemove={remove} members={members} setRole={setRole} />
      ))}
    </div>
  );
}

function RoleCard({
  role,
  onSave,
  onRemove,
  members,
  setRole,
}: {
  role: RoleDef;
  onSave: (role: RoleDef) => Promise<boolean>;
  onRemove: (id: string) => void;
  members: { id: string; name: string; discordId: string; roles: Record<string, boolean> }[];
  setRole: (memberId: string, roleId: string, value: boolean) => void;
}) {
  const [rule, setRule] = useState(role.rule);
  const [discordRoleId, setDiscordRoleId] = useState(role.discordRoleId);
  return (
    <Panel className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-widest text-volt">{role.group}</p>
          <h3 className="font-wordmark text-2xl">{role.name}</h3>
          <p className="text-sm text-mute">{role.blurb}</p>
          <p className="text-xs text-mute">Rule {rule.type}{role.discordRoleId ? ` · Discord ${role.discordRoleId}` : ""}</p>
        </div>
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
    </Panel>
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
          {[["hex-match","Hex & Match"],["klondike","Solitaire"],["freecell","FreeCell"],["tripeaks","TriPeaks Solitaire"],["snakes","R-Snakes"],["bust-a-bot","Bust-A-Bot"],["orbit","Orbit Rush"],["mint-rush","Mint Rush+"],["r-hunt","R-Hunt"],["slots","Rarible Slots"],["roulette","Roulette"]].map(([id,label]) => <option value={id} key={id}>{label}</option>)}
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
