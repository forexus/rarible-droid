import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, Button } from "@/components/bits";
import { NeedLink, Shell } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { buySharedTickets, syncSharedRaffles } from "@/lib/floor-api";
import { raffleCap, raffleRoleIds, TICKET_COST } from "@/lib/raffle";
import { banActive, useFloor, useMe } from "@/lib/store";
import type { Member, Raffle } from "@/lib/types";
import { hasWallet } from "@/lib/wallets";

export const Route = createFileRoute("/raffles")({ component: RafflesPage });

function fmtTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function RafflesPage() {
  const raffles = useFloor((s) => s.raffles);
  const members = useFloor((s) => s.members);
  const roles = useFloor((s) => s.roles);
  const buy = useFloor((s) => s.buyTickets);
  const draw = useFloor((s) => s.drawRaffle);
  const linked = useFloor((s) => s.discordLinked);
  const me = useMe();
  useEffect(() => {
    void syncSharedRaffles();
  }, [me?.discordId]);
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState("Link Discord and a wallet, then press a machine.");

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    for (const raffle of raffles) {
      if (raffle.status === "open" && raffle.endsAt <= Date.now() && !/^[0-9a-f-]{36}$/i.test(raffle.id)) void draw(raffle.id);
    }
  }, [now, raffles, draw]);

  const live = raffles.slice(0, 3);
  const afford = Math.floor((me?.points ?? 0) / TICKET_COST);

  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Three machines</p>
      <h1 className="mt-2 font-wordmark text-4xl sm:text-5xl">Floor raffle</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">
        One hundred points locks one ticket. Press to enter. Press again before the clock dies to add more. When it hits zero one ticket wins, picked by a seed whose hash each machine shows now. After the draw the seed is shown too, so anyone can check the winner.
      </p>
      <NeedLink>
        <div className="mt-6 grid items-stretch gap-4 md:grid-cols-3">
          {live.map((raffle) => (
            <Machine
              key={raffle.id}
              raffle={raffle}
              members={members}
              me={me}
              now={now}
              linked={linked}
              roleNames={raffleRoleIds(raffle).map((id) => roles.find((role) => role.id === id)?.name || "a role")}
              cap={raffleCap(raffle)}
              afford={afford}
              onBuy={(n) => {
                const shared = /^[0-9a-f-]{36}$/i.test(raffle.id);
                if (shared) {
                  void buySharedTickets(raffle.id, n).then((res) => {
                    const mine = (useFloor.getState().raffles.find((item) => item.id === raffle.id)?.entries ?? []).filter((entry) => entry.memberId === "me");
                    setNote(res.ok ? `Locked in. ${mine.length} tickets on this machine.` : res.note);
                    if (!res.ok) toast(res.note);
                  });
                  return;
                }
                const res = buy(raffle.id, n);
                const mine = (useFloor.getState().raffles.find((r) => r.id === raffle.id)?.entries ?? []).filter((e) => e.memberId === "me");
                setNote(res.ok ? `Locked in. ${mine.length} tickets on this machine.` : (res.note ?? "Could not enter"));
                if (!res.ok) toast(res.note ?? "Could not enter");
              }}
            />
          ))}
          {Array.from({ length: Math.max(0, 3 - live.length) }, (_, i) => (
            <article key={`idle-${i}`} className="flex flex-col rounded-2xl border border-dashed border-line bg-ink-2 p-3.5">
              <p className="text-center text-[11px] font-semibold tracking-[0.18em] text-volt">SLOT {live.length + i + 1}</p>
              <div className="mt-2 grid aspect-square place-items-center rounded-xl border border-line bg-ink">
                <span className="font-wordmark text-2xl text-mute">Open</span>
              </div>
              <p className="mt-3 text-sm text-mute">Waiting for a prize.</p>
            </article>
          ))}
        </div>
        <p className="mt-4 min-h-5 text-center text-sm text-mute">{note}</p>
        <section className="mt-6 rounded-card border border-line bg-ink-2 p-4">
          <h2 className="font-wordmark text-2xl">House rules</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Rule title="Tickets" copy={`${formatPts(TICKET_COST)} points buy one ticket. Each raffle sets how many one person can hold. Points leave your stack when you press.`} />
            <Rule title="Press" copy="Tickets lock when you press. Press again before the clock dies to add more." />
            <Rule title="Draw" copy="At zero the tickets are shuffled, then one index is drawn. That collector wins." />
            <Rule title="Gate" copy="A machine can ask for one or more roles. You need every role it lists." />
            <Rule title="Prize" copy="Staff sends the NFT, then releases the machine. Three raffles run at once." />
          </div>
        </section>
      </NeedLink>
    </Shell>
  );
}

function Rule({ title, copy }: { title: string; copy: string }) {
  return (
    <div className="rounded-lg bg-ink p-3">
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">{title}</p>
      <p className="mt-1 text-sm text-mute">{copy}</p>
    </div>
  );
}

function Machine({
  raffle,
  members,
  me,
  now,
  linked,
  roleNames,
  cap,
  afford,
  onBuy,
}: {
  raffle: Raffle;
  members: Member[];
  me: Member | undefined;
  now: number;
  linked: boolean;
  roleNames: string[];
  cap: number;
  afford: number;
  onBuy: (n: number) => void;
}) {
  const drawn = raffle.status === "drawn";
  const mine = raffle.entries.filter((e) => e.memberId === "me" || (!!me?.discordId && e.discordId === me.discordId));
  const room = Math.max(0, cap - mine.length);
  const winning = raffle.draw ? raffle.entries.find((entry) => entry.ticket === raffle.draw?.winningTicket) : undefined;
  const winner = members.find((m) => m.id === raffle.draw?.winnerId || (m.discordId && m.discordId === raffle.draw?.winnerDiscordId));
  const winnerName = (raffle.draw?.winnerName || winning?.name || winner?.name || "").trim();
  const names = new Map<string, string>();
  for (const entry of raffle.entries) {
    if (entry.name && !names.has(entry.memberId)) names.set(entry.memberId, entry.name);
  }
  const gated = roleNames.length > 0;
  const hasRole = !gated || raffleRoleIds(raffle).every((id) => Boolean(me?.roles[id]));
  const ready = linked && Boolean(me?.discordId) && hasWallet(me ?? {}) && !banActive(me) && hasRole;
  const [n, setN] = useState(1);
  const [rollOpen, setRollOpen] = useState(false);
  const count = Math.min(Math.max(1, n), Math.max(1, Math.min(afford, room || 1)));
  const left = raffle.endsAt - now;

  const groups = new Map<string, number>();
  for (const entry of raffle.entries) groups.set(entry.memberId, (groups.get(entry.memberId) ?? 0) + 1);
  const chips = [...groups.entries()].slice(0, 12);

  let label = "Enter raffle";
  let blocked: "discord" | "wallets" | null = null;
  if (drawn) label = "Drawn";
  else if (!linked || !me?.discordId) {
    label = "Link Discord";
    blocked = "discord";
  } else if (!hasWallet(me)) {
    label = "Add a wallet";
    blocked = "wallets";
  } else if (banActive(me)) label = "Paused";
  else if (!hasRole) label = roleNames.length ? `Need ${roleNames.join(", ")}` : "Need a role";
  else if (room < 1) label = `${cap} ticket cap`;
  else if (afford < 1) label = `Need ${formatPts(TICKET_COST)} pts`;
  else if (mine.length > 0) label = "Add tickets";

  const canPress = !drawn && ready && afford >= 1 && room >= 1 && left > 0;

  return (
    <article className={`flex h-full flex-col rounded-2xl border bg-ink-2 p-3.5 max-md:pr-16 ${drawn ? "border-volt" : "border-volt/40"}`}>
      <div className="mb-2 flex items-center justify-center gap-2">
        <i className="motion-ok h-1.5 w-1.5 rounded-full bg-volt shadow-[0_0_8px_#fbf000]" />
        <b className="text-[11px] font-semibold tracking-[0.18em] text-volt">RARIBLE</b>
        <i className="motion-ok h-1.5 w-1.5 rounded-full bg-volt shadow-[0_0_8px_#fbf000]" />
      </div>
      <div className="relative aspect-square overflow-hidden rounded-xl border border-line bg-ink">
        {raffle.image ? (
          <img src={raffle.image} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="grid h-full place-items-center font-wordmark text-2xl text-mute">RARIBLE</div>
        )}
        {drawn ? (
          <div className="absolute inset-0 grid content-center justify-items-center bg-ink/85 p-3 text-center">
            {winnerName ? <Avatar seed={winning?.discordId || winner?.discordId || winnerName} url={winner?.avatarUrl} className="h-16 w-16" /> : null}
            <p className="mt-2 font-wordmark text-xl">{winnerName || (raffle.draw?.winnerId ? "Winner" : "No tickets")}</p>
            {raffle.draw?.winnerId ? <p className="text-sm text-volt">Ticket #{raffle.draw.winningTicket}</p> : <p className="text-sm text-mute">Nobody pressed in time.</p>}
            {raffle.draw && raffle.draw.orderLength > 0 ? (
              <p className="mt-1 text-xs text-mute">Shuffle {raffle.draw.shuffleHash.slice(0, 10)} · index {raffle.draw.index}</p>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="mt-3 min-w-0">
        <h2 className="truncate font-wordmark text-xl">{raffle.title}</h2>
        <div className="mt-0.5 h-4">
          {raffle.link ? (
            <a className="text-xs text-volt" href={raffle.link} target="_blank" rel="noreferrer">
              View the NFT
            </a>
          ) : null}
        </div>
        <p className="mt-1 line-clamp-3 h-[3.75rem] text-sm leading-5 text-mute">{raffle.detail}</p>
        <p className="mt-1 h-4 truncate text-xs text-volt">{gated ? `Needs ${roleNames.join(" · ")}` : ""}</p>
      </div>
      <dl className="mt-3 space-y-1 font-mono text-xs">
        <Row k="Clock" v={drawn ? "DRAWN" : left > 0 ? fmtTime(left) : "00:00"} />
        <Row k="Joined" v={String(groups.size)} />
        <Row k="Tickets" v={String(raffle.entries.length)} />
        <Row k="You" v={mine.length > 0 ? `${mine.length}/${cap}` : `0/${cap}`} />
        {drawn && raffle.draw?.seed ? <ProofRow k="Seed" v={raffle.draw.seed} /> : raffle.commitment ? <ProofRow k="Seed hash" v={raffle.commitment} /> : null}
      </dl>
      <div className="mt-3 h-11">
        {canPress ? (
          <div className="flex h-11 items-center gap-2">
            <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line" onClick={() => setN(Math.max(1, count - 1))} aria-label="Fewer tickets">
              −
            </button>
            <span className="min-w-16 text-center text-sm">{count} · {formatPts(count * TICKET_COST)}</span>
            <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line" onClick={() => setN(Math.min(afford, room, count + 1))} aria-label="More tickets">
              +
            </button>
          </div>
        ) : null}
      </div>
      {blocked === "discord" ? (
        <Link to="/verify" className="mt-3 flex min-h-11 items-center justify-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
          {label}
        </Link>
      ) : blocked === "wallets" ? (
        <Link to="/profile" className="mt-3 flex min-h-11 items-center justify-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
          {label}
        </Link>
      ) : (
        <Button className="mt-3 w-full" disabled={!canPress} onClick={() => onBuy(count)}>
          {label}
        </Button>
      )}
      {mine.length > 0 ? (
        <p className="mt-2 break-words rounded-lg bg-paper px-2 py-2 text-center text-xs font-semibold text-ink">
          {mine.length} {mine.length === 1 ? "ticket" : "tickets"} · {mine.map((t) => `#${t.ticket}${raffle.draw?.winningTicket === t.ticket ? " won" : ""}`).join(", ")}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {chips.length === 0 ? <span className="text-xs text-mute">No slips in the tray yet.</span> : null}
        {chips.map(([id, tickets]) => {
          const member = members.find((m) => m.id === id);
          return (
            <span key={id} className={`flex max-w-full items-center gap-1.5 rounded-full bg-ink py-0.5 pl-0.5 pr-2 text-[11px] ${id === "me" || id === me?.discordId ? "outline outline-1 outline-volt" : ""}`}>
              <Avatar seed={member?.discordId || member?.name || id} url={member?.avatarUrl} className="h-5 w-5" />
              <span className="truncate">{names.get(id) || member?.name || "collector"} · {tickets}</span>
            </span>
          );
        })}
      </div>
      {drawn && raffle.entries.length > 0 ? (
        <button type="button" className="mt-3 min-h-11 text-left text-sm font-semibold text-volt" onClick={() => setRollOpen(true)}>
          See all tickets
        </button>
      ) : null}
      {rollOpen ? <TicketRoll raffle={raffle} onClose={() => setRollOpen(false)} /> : null}
    </article>
  );
}

function TicketRoll({ raffle, onClose }: { raffle: Raffle; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const winning = raffle.draw?.winningTicket;
  const people = new Map<string, { name: string; tickets: number[]; disqualified: boolean }>();
  for (const entry of raffle.entries) {
    const key = entry.discordId || entry.memberId;
    const person = people.get(key) ?? { name: entry.name || "collector", tickets: [], disqualified: false };
    if (entry.name) person.name = entry.name;
    if (entry.disqualified) person.disqualified = true;
    person.tickets.push(entry.ticket);
    people.set(key, person);
  }
  const rows = [...people.values()]
    .map((person) => ({ ...person, tickets: [...person.tickets].sort((a, b) => a - b) }))
    .sort((a, b) => b.tickets.length - a.tickets.length || a.name.localeCompare(b.name));
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/80 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${raffle.title} tickets`}
        className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-ink-2 p-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-volt">Ticket roll</p>
            <h3 className="font-wordmark text-2xl">{raffle.title}</h3>
            <p className="text-sm text-mute">{raffle.entries.length} tickets · {rows.length} people</p>
          </div>
          <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <ol className="mt-4 space-y-3">
          {rows.map((person) => (
            <li key={`${person.name}-${person.tickets[0]}`} className="border-t border-line pt-3">
              <p className="font-semibold">
                {person.name} <span className="text-mute">· {person.tickets.length}</span>
              </p>
              {person.disqualified ? <p className="text-xs text-volt">Disqualified due to multiple accounts.</p> : null}
              <p className="mt-1 break-words text-sm text-mute">
                {person.tickets.map((ticket) => (
                  <span key={ticket} className={ticket === winning ? "font-semibold text-volt" : undefined}>
                    #{ticket}{ticket === winning ? " won" : ""}{" "}
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** The draw is committed before tickets close: sha256(seed) is shown now, the seed after the draw.
 * Tap to copy the full value. */
function ProofRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3 text-mute">
      <dt>{k}</dt>
      <dd>
        <button type="button" className="text-volt" title={v} aria-label={`Copy ${k.toLowerCase()} ${v}`} onClick={() => void navigator.clipboard?.writeText(v).catch(() => undefined)}>
          {v.slice(0, 12)}…
        </button>
      </dd>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3 text-mute">
      <dt>{k}</dt>
      <dd className="text-volt">{v}</dd>
    </div>
  );
}
