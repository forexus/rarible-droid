import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Field, Panel } from "@/components/bits";
import { formatPts } from "@/lib/cards";
import { announceRaffle, drawSharedRaffle, removeSharedRaffle, saveSharedRaffle, syncSharedRaffles } from "@/lib/floor-api";
import { raffleCap, raffleRoleIds, TICKET_COST } from "@/lib/raffle";
import { useFloor } from "@/lib/store";
import type { Raffle, RaffleEntry } from "@/lib/types";

export const Route = createFileRoute("/admin/raffles")({ component: AdminRaffles });

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function buyers(entries: RaffleEntry[]) {
  const people = new Map<string, { name: string; count: number; discordId: string }>();
  for (const entry of entries) {
    const key = entry.discordId || entry.memberId;
    const row = people.get(key) ?? { name: entry.name || "collector", count: 0, discordId: entry.discordId || "" };
    row.count += 1;
    if (entry.name) row.name = entry.name;
    people.set(key, row);
  }
  return [...people.values()].sort((a, b) => b.count - a.count);
}

function AdminRaffles() {
  const raffles = useFloor((s) => s.raffles);
  const roles = useFloor((s) => s.roles);
  const members = useFloor((s) => s.members);
  const create = useFloor((s) => s.createRaffle);
  const draw = useFloor((s) => s.drawRaffle);
  const remove = useFloor((s) => s.removeRaffle);
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [image, setImage] = useState("");
  const [link, setLink] = useState("");
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [hours, setHours] = useState(48);
  const [maxTickets, setMaxTickets] = useState(20);
  const cap = Math.min(100, Math.max(1, Math.trunc(maxTickets) || 1));
  const picked = roles.filter((role) => roleIds.includes(role.id));
  useEffect(() => {
    void syncSharedRaffles().then((res) => {
      if (!res.ok && res.note) toast(res.note);
    });
  }, []);

  function toggleRole(id: string) {
    setRoleIds((current) => (current.includes(id) ? current.filter((roleId) => roleId !== id) : [...current, id]));
  }

  return (
    <div className="space-y-4">
      <Panel className="space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-volt">New machine</p>
          <h2 className="mt-1 font-wordmark text-3xl">Open a raffle</h2>
          <p className="mt-1 max-w-xl text-sm text-mute">Three machines at once. Pick every role a player must already hold. Set how many tickets one person can buy on this draw.</p>
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)]">
          <div className="space-y-3">
            <Field label="NFT name" value={title} onChange={(e) => setTitle(e.target.value)} />
            <label className="block text-sm">
              <span className="mb-1 block text-mute">Description</span>
              <textarea value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} className="w-full rounded-lg border border-line bg-ink px-3 py-2 text-paper" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Picture link" value={image} onChange={(e) => setImage(e.target.value)} placeholder="https://" />
              <Field label="Link to the NFT" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
            </div>
            <div>
              <p className="mb-2 text-sm text-mute">Required roles</p>
              {roles.length ? (
                <div className="flex flex-wrap gap-2">
                  {roles.map((role) => {
                    const on = roleIds.includes(role.id);
                    return (
                      <button
                        key={role.id}
                        type="button"
                        onClick={() => toggleRole(role.id)}
                        className={`min-h-11 rounded-full border px-3 text-sm font-semibold ${on ? "border-volt bg-volt text-ink" : "border-line text-paper"}`}
                      >
                        {role.name}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-mute">No roles yet. This raffle will be open to every linked collector.</p>
              )}
              <p className="mt-2 text-xs text-mute">{picked.length ? `A player needs all of these: ${picked.map((role) => role.name).join(", ")}.` : "No role gate. Any linked collector can enter."}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Hours until draw" type="number" min={1} value={hours} onChange={(e) => setHours(Number(e.target.value))} />
              <Field label="Max tickets per person" type="number" min={1} max={100} value={maxTickets} onChange={(e) => setMaxTickets(Number(e.target.value))} />
            </div>
            <Button
              onClick={() => {
                const endsAt = Date.now() + Math.max(1, hours) * 3600000;
                void saveSharedRaffle({ title, detail, image, link, roleIds, maxTickets: cap, endsAt }).then((saved) => {
                  if (!saved.ok) {
                    const local = create({ title, detail, image, link, roleId: roleIds[0] ?? "", roleIds, maxTickets: cap, endsAt });
                    toast(local.ok ? `${saved.note} It is only on this browser until the bot is updated.` : (local.note ?? saved.note));
                    if (!local.ok) return;
                  }
                  void announceRaffle({ title, detail, image, link, endsAt }).then((posted) => {
                    if (saved.ok) toast(posted.ok ? "Raffle open for everyone. Posted in Discord." : `Raffle is open on the site. ${posted.note}`);
                  });
                  setTitle("");
                  setDetail("");
                  setImage("");
                  setLink("");
                  setRoleIds([]);
                  setMaxTickets(20);
                });
              }}
            >
              Open raffle
            </Button>
          </div>
          <aside className="overflow-hidden rounded-2xl border border-line bg-ink">
            <div className="grid aspect-square place-items-center bg-ink-2">
              {image.startsWith("https://") ? <img src={image} alt="" className="h-full w-full object-cover" /> : <span className="font-wordmark text-2xl text-mute">Preview</span>}
            </div>
            <div className="space-y-2 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-volt">{picked.length ? picked.map((role) => role.name).join(" · ") : "Open entry"}</p>
              <h3 className="truncate font-wordmark text-2xl">{title.trim() || "Untitled prize"}</h3>
              <p className="line-clamp-3 text-sm text-mute">{detail.trim() || "The note you write shows on the machine."}</p>
              <dl className="grid grid-cols-2 gap-2 pt-1 text-sm">
                <div><dt className="text-[10px] font-semibold uppercase tracking-widest text-mute">Cap</dt><dd>{cap} each</dd></div>
                <div><dt className="text-[10px] font-semibold uppercase tracking-widest text-mute">Clock</dt><dd>{Math.max(1, hours)}h</dd></div>
                <div><dt className="text-[10px] font-semibold uppercase tracking-widest text-mute">Ticket</dt><dd>{formatPts(TICKET_COST)}</dd></div>
                <div><dt className="text-[10px] font-semibold uppercase tracking-widest text-mute">Slots</dt><dd>{Math.min(3, raffles.filter((raffle) => raffle.status === "open").length + 1)} / 3</dd></div>
              </dl>
            </div>
          </aside>
        </div>
      </Panel>
      {raffles.map((raffle) => (
        <RaffleStat key={raffle.id} raffle={raffle} roles={roles} members={members} onDraw={() => {
          if (raffle.status === "drawn" && !window.confirm(`Draw ${raffle.title} again? Tickets held by paused accounts are left out.`)) return;
          const shared = /^[0-9a-f-]{36}$/i.test(raffle.id);
          void (shared ? drawSharedRaffle(raffle.id, raffle.status === "drawn") : draw(raffle.id)).then((res) => toast(res.note ?? (res.ok ? "Drawn" : "No")));
        }} onRemove={() => {
          const shared = /^[0-9a-f-]{36}$/i.test(raffle.id);
          void (shared ? removeSharedRaffle(raffle.id) : Promise.resolve(remove(raffle.id))).then((res) => toast(res.note ?? (res.ok ? "Removed" : "No")));
        }} />
      ))}
    </div>
  );
}

function RaffleStat({
  raffle,
  roles,
  members,
  onDraw,
  onRemove,
}: {
  raffle: Raffle;
  roles: { id: string; name: string }[];
  members: { id: string; name: string; discordId: string; walletEvm: string | null; walletSol: string | null }[];
  onDraw: () => void;
  onRemove: () => void;
}) {
  const gate = raffleRoleIds(raffle);
  const names = gate.map((id) => roles.find((role) => role.id === id)?.name || "removed");
  const cap = raffleCap(raffle);
  const held = buyers(raffle.entries);
  const tickets = raffle.entries.length;
  const left = raffle.endsAt - Date.now();
  const winning = raffle.draw ? raffle.entries.find((entry) => entry.ticket === raffle.draw?.winningTicket) : undefined;
  const winner = members.find((member) => member.id === raffle.draw?.winnerId);
  const evm = raffle.draw?.winnerEvm || winning?.walletEvm || winner?.walletEvm || "";
  const sol = raffle.draw?.winnerSol || winning?.walletSol || winner?.walletSol || "";
  const name = raffle.draw?.winnerName || winning?.name || winner?.name || "unknown";
  const discordId = raffle.draw?.winnerDiscordId || winning?.discordId || winner?.discordId || "";
  const stats = [
    ["Status", raffle.status === "drawn" ? "Drawn" : left > 0 ? clock(left) : "Due"],
    ["Entrants", String(held.length)],
    ["Tickets", String(tickets)],
    ["Points locked", formatPts(tickets * TICKET_COST)],
    ["Cap", `${cap} each`],
    ["Biggest stack", held[0] ? String(held[0].count) : "0"],
  ];
  return (
    <article className="overflow-hidden rounded-card border border-line bg-ink-2">
      <div className="flex gap-3 p-4">
        {raffle.image ? <img src={raffle.image} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" /> : <div className="grid h-20 w-20 shrink-0 place-items-center rounded-xl border border-line font-wordmark text-mute">NFT</div>}
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-volt">{raffle.status}</p>
          <h3 className="truncate font-wordmark text-3xl">{raffle.title}</h3>
          <p className="line-clamp-2 text-sm text-mute">{raffle.detail || "No description"}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {names.length ? names.map((label) => <span key={label} className="rounded-full border border-volt px-2 py-0.5 text-xs font-semibold text-volt">{label}</span>) : <span className="rounded-full border border-line px-2 py-0.5 text-xs text-mute">Anyone linked</span>}
          </div>
        </div>
      </div>
      <dl className="grid border-y border-line sm:grid-cols-3 lg:grid-cols-6">
        {stats.map(([label, value]) => (
          <div key={label} className="border-b border-line px-4 py-3 sm:border-r lg:border-b-0">
            <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mute">{label}</dt>
            <dd className="mt-1 text-sm">{value}</dd>
          </div>
        ))}
      </dl>
      {held.length ? (
        <ol className="space-y-1 px-4 py-3 text-sm">
          {held.slice(0, 5).map((person) => (
            <li key={`${person.discordId}-${person.name}`} className="flex items-center justify-between gap-3">
              <span className="truncate">{person.name}{person.discordId ? <span className="text-mute"> · {person.discordId}</span> : null}</span>
              <span className="shrink-0 text-volt">{person.count}/{cap}</span>
            </li>
          ))}
          {held.length > 5 ? <li className="text-xs text-mute">+{held.length - 5} more</li> : null}
        </ol>
      ) : <p className="px-4 py-3 text-sm text-mute">No tickets yet.</p>}
      {raffle.status === "drawn" && raffle.draw ? (
        <div className="space-y-1 border-t border-line px-4 py-3 text-sm">
          <p>Winner {name}{discordId ? ` · ${discordId}` : ""} · ticket #{raffle.draw.winningTicket}</p>
          <p className="break-all text-mute">EVM {evm || "not saved"}</p>
          <p className="break-all text-mute">Solana {sol || "not saved"}</p>
          {raffle.draw.orderLength > 0 ? <p className="text-xs text-mute">Shuffle {raffle.draw.shuffleHash.slice(0, 12)} · index {raffle.draw.index} · {raffle.draw.orderLength} tickets</p> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 border-t border-line p-4">
        {raffle.status === "open" ? <Button variant="ghost" onClick={onDraw}>Draw now</Button> : null}
        {raffle.status === "drawn" ? <Button variant="ghost" onClick={onDraw}>Draw again</Button> : null}
        <Button variant="ghost" onClick={onRemove}>{raffle.status === "open" ? "Delete and refund" : "Release machine"}</Button>
        {raffle.link ? <a className="inline-flex min-h-11 items-center text-sm font-semibold text-volt" href={raffle.link} target="_blank" rel="noreferrer">View the NFT</a> : null}
      </div>
    </article>
  );
}
