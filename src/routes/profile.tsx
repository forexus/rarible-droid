import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, BadgeCheck, Button, Field, Panel } from "@/components/bits";
import { JoinDiscord, Shell } from "@/components/shell";
import { WalletDialog } from "@/components/wallet-dialog";
import { formatPts, shortAddr } from "@/lib/cards";
import { checkRoles, pullAccount, saveAvatar } from "@/lib/floor-api";
import { countryName, Flag } from "@/lib/flags";
import { banActive, useFloor, useMe } from "@/lib/store";
import { WALLETS } from "@/lib/wallet-connect";
import { evmAddress, hasWallet, solAddress } from "@/lib/wallets";

export const Route = createFileRoute("/profile")({
  validateSearch: (search: Record<string, unknown>): { wallet?: string } => ({
    wallet: typeof search.wallet === "string" ? search.wallet : undefined,
  }),
  component: ProfilePage,
});

function ago(at: number): string {
  const s = Math.max(1, Math.round((Date.now() - at) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function ProfilePage() {
  const me = useMe();
  const roles = useFloor((s) => s.roles);
  const raffles = useFloor((s) => s.raffles);
  const ledgerAll = useFloor((s) => s.ledger);
  const ledger = ledgerAll.filter((l) => l.memberId === "me");
  const setAvatar = useFloor((s) => s.setAvatar);
  const linked = useFloor((s) => s.discordLinked);
  const onboarded = useFloor((s) => s.onboarded);
  const picked = Route.useSearch().wallet;
  const [avatar, setAvatarUrl] = useState("");
  const [checking, setChecking] = useState(false);
  const [adding, setAdding] = useState<"evm" | "solana" | null>(null);
  useEffect(() => {
    const wallet = WALLETS.find((item) => item.id === picked);
    if (wallet) setAdding(wallet.chain);
  }, [picked]);
  useEffect(() => {
    if (!me) return;
    setAvatarUrl(me.avatarUrl ?? "");
  }, [me?.discordId, me?.avatarUrl]);
  if (!me) return <Shell>…</Shell>;
  const person = me;

  const mine = roles.filter((r) => person.roles[r.id]);
  const paused = banActive(me);
  const verified = linked && onboarded && hasWallet(me) && !paused;
  const status = !linked ? "Not verified" : !onboarded ? "Finish setup" : paused ? "Paused" : !hasWallet(me) ? "Wallet missing" : "Verified";
  const earned = ledger.reduce((sum, row) => sum + (row.delta > 0 ? row.delta : 0), 0);
  const spent = ledger.reduce((sum, row) => sum + (row.delta < 0 ? -row.delta : 0), 0);
  const holdings = raffles
    .filter((raffle) => raffle.status === "open")
    .map((raffle) => ({
      raffle,
      tickets: raffle.entries.filter((entry) => entry.memberId === "me" || (!!me.discordId && entry.discordId === me.discordId)),
    }))
    .filter((row) => row.tickets.length > 0);
  const openTickets = holdings.reduce((sum, row) => sum + row.tickets.length, 0);

  function copyAddress(value: string) {
    void navigator.clipboard.writeText(value).then(
      () => toast("Address copied"),
      () => toast("Could not copy that address"),
    );
  }

  function checkDiscordRoles() {
    if (checking) return;
    setChecking(true);
    void checkRoles({ evm: evmAddress(person), sol: solAddress(person), country: person.country ?? "" }).then((res) => {
      setChecking(false);
      if (!res.ok) {
        toast(res.note);
        return;
      }
      const grants: Record<string, boolean> = {};
      for (const hit of res.hits) grants[hit.id] = hit.granted;
      useFloor.getState().applyRoleResult({ isAdmin: res.isAdmin, grants, awarded: res.awarded });
      void pullAccount();
      const got = res.hits.filter((hit) => hit.granted);
      const missed = got.filter((hit) => !res.added.includes(hit.name));
      if (res.added.length) toast(`Roles added: ${res.added.join(", ")}`);
      if (missed.length) toast(`Not added in Discord: ${missed.map((hit) => hit.name).join(", ")}. ${missed.map((hit) => hit.why).filter(Boolean).join(" ")}`);
      if (!res.added.length && !got.length) toast("No roles were added.");
      if (res.warning) toast(res.warning);
      if (res.dm) toast(res.dm);
    });
  }

  return (
    <Shell>
      <section className="overflow-hidden rounded-2xl border border-line bg-ink-2">
        <div className="border-b border-line bg-[radial-gradient(ellipse_at_top_left,rgba(251,240,0,0.16),transparent_55%)] p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-4">
            <Avatar seed={me.discordId || me.name} url={me.avatarUrl} className="h-20 w-20 rounded-2xl" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-volt">{status}</p>
              <h1 className="mt-1 flex items-center gap-2 truncate font-wordmark text-4xl sm:text-5xl">
                {me.name}
                {roles.some((r) => r.badge && me.roles[r.id]) ? <BadgeCheck /> : null}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-mute">
                <span>{me.discordId || "Discord not linked"}</span>
                {me.country ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Flag code={me.country} /> {countryName(me.country)}
                  </span>
                ) : null}
                {me.xHandle ? <span>@{me.xHandle.replace(/^@/, "")}</span> : null}
              </p>
            </div>
            {me.isAdmin ? (
              <Link to="/admin" className="inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
                Admin deck
              </Link>
            ) : null}
          </div>
          <p className="mt-4 max-w-2xl text-sm text-mute">
            {!linked
              ? "Link Discord to open points, raffles, and the tables."
              : !onboarded
                ? "Discord is linked. Finish the wallet and country steps."
                : !hasWallet(me)
                  ? "A saved wallet lets the floor check NFT roles."
                  : paused && me.bannedUntil
                    ? `Earning is paused until ${new Date(me.bannedUntil).toLocaleString()}.`
                    : "Points buy raffle tickets and play the tables. They are not cash."}
          </p>
          {!linked ? (
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <Link to="/verify" className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink sm:w-auto">
                Start verification
              </Link>
              <JoinDiscord />
            </div>
          ) : !onboarded ? (
            <Link to="/onboarding" className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
              Continue setup
            </Link>
          ) : null}
        </div>
        <dl className="grid grid-cols-2 lg:grid-cols-4">
          <Stat k="Balance" v={linked ? formatPts(me.points) : "—"} accent />
          <Stat k="This week" v={formatPts(me.weekly)} />
          <Stat k="Roles" v={String(mine.length)} />
          <Stat k="Open tickets" v={String(openTickets)} />
        </dl>
      </section>

      {verified ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <Link to="/play" className="rounded-xl border border-line bg-ink-2 px-4 py-3 hover:border-volt">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-volt">Play</p>
            <p className="mt-1 text-sm">Spin, stack, and run the arcade.</p>
          </Link>
          <Link to="/raffles" className="rounded-xl border border-line bg-ink-2 px-4 py-3 hover:border-volt">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-volt">Raffles</p>
            <p className="mt-1 text-sm">100 points locks one ticket.</p>
          </Link>
          <Link to="/leaderboard" className="rounded-xl border border-line bg-ink-2 px-4 py-3 hover:border-volt">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-volt">Board</p>
            <p className="mt-1 text-sm">Weekly score clears Monday.</p>
          </Link>
        </div>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-wordmark text-2xl">Discord roles</h2>
              <p className="mt-1 text-sm text-mute">From the Rarible server or NFTs in a saved wallet. A role can unlock raffles, and some roles pay points once.</p>
            </div>
            <Button variant="ghost" disabled={checking || !hasWallet(me)} onClick={checkDiscordRoles}>
              {checking ? "Checking…" : "Check roles"}
            </Button>
          </div>
          {mine.length === 0 ? <p className="text-sm text-mute">No Discord role matched yet.</p> : null}
          <ul className="space-y-2">
            {mine.map((role) => (
              <li key={role.id} className="rounded-xl border border-line px-3 py-3">
                <p className="flex items-center gap-2 font-semibold">
                  {role.name}
                  {role.badge ? <BadgeCheck /> : null}
                </p>
                {role.blurb ? <p className="mt-1 text-sm text-mute">{role.blurb}</p> : null}
              </li>
            ))}
          </ul>
        </Panel>

        <div className="space-y-4">
          <Panel className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-wordmark text-2xl">Wallets</h2>
                <p className="mt-1 text-sm text-mute">Add an EVM wallet and a Solana wallet separately. Connecting one does not remove the other.</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={() => setAdding("evm")}>{evmAddress(me) ? "Replace EVM" : "Add EVM"}</Button>
              <Button variant="ghost" onClick={() => setAdding("solana")}>{solAddress(me) ? "Replace Solana" : "Add Solana"}</Button>
            </div>
            <WalletLine label="EVM" value={evmAddress(me)} onCopy={copyAddress} />
            <WalletLine label="Solana" value={solAddress(me)} onCopy={copyAddress} />
            <p className="text-xs text-mute">{me.walletPreview ? "Preview vault" : "Used for role checks"}</p>
          </Panel>
          <Panel>
            <Field label="Avatar image URL" value={avatar} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://" />
            <Button
              className="mt-3"
              variant="ghost"
              onClick={() => {
                const v = avatar.trim();
                if (v && !/^https:\/\//.test(v)) {
                  toast("Use an https image URL.");
                  return;
                }
                setAvatar(v);
                void saveAvatar(v);
                toast("Avatar saved");
              }}
            >
              Save avatar
            </Button>
          </Panel>
        </div>
      </div>

      {holdings.length ? (
        <Panel className="mt-4">
          <h2 className="font-wordmark text-2xl">Open raffles</h2>
          <ul className="mt-3 space-y-2">
            {holdings.map(({ raffle, tickets }) => (
              <li key={raffle.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{raffle.title}</p>
                  <p className="mt-1 break-words text-xs text-mute">{tickets.map((ticket) => `#${ticket.ticket}`).join("  ")}</p>
                </div>
                <span className="shrink-0 text-sm text-volt">{tickets.length} {tickets.length === 1 ? "ticket" : "tickets"}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel className="mt-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-wordmark text-2xl">Recent points</h2>
            <p className="mt-1 text-sm text-mute">The latest movements on this account.</p>
          </div>
          <p className="text-sm text-mute">
            In <span className="text-volt">+{formatPts(earned)}</span>
            <span className="mx-2 text-line">/</span>
            Out <span>{formatPts(spent)}</span>
          </p>
        </div>
        {ledger.length === 0 ? <p className="mt-4 text-sm text-mute">No point movements yet.</p> : null}
        <ol className="mt-3">
          {ledger.slice(0, 12).map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 border-t border-line py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate">{row.reason}</p>
                <p className="text-xs text-mute">{ago(row.at)}</p>
              </div>
              <span className={row.delta >= 0 ? "shrink-0 font-semibold text-volt" : "shrink-0 text-mute"}>
                {row.delta >= 0 ? "+" : ""}
                {formatPts(row.delta)}
              </span>
            </li>
          ))}
        </ol>
      </Panel>
      {adding ? <WalletDialog chain={adding} highlight={picked} onClose={() => setAdding(null)} /> : null}
    </Shell>
  );
}

function Stat({ k, v, accent }: { k: string; v: string; accent?: boolean }) {
  return (
    <div className="border-t border-line px-4 py-4 sm:px-5 lg:border-r lg:last:border-r-0">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-mute">{k}</dt>
      <dd className={`mt-1 font-wordmark text-3xl ${accent ? "text-volt" : ""}`}>{v}</dd>
    </div>
  );
}

function WalletLine({ label, value, onCopy }: { label: string; value: string; onCopy: (value: string) => void }) {
  return (
    <div className="rounded-xl border border-line px-3 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-mute">{label}</p>
        {value ? (
          <button type="button" className="text-xs font-semibold text-volt" onClick={() => onCopy(value)}>
            Copy
          </button>
        ) : null}
      </div>
      <p className="mt-1 break-all text-sm">{value || "Not connected"}</p>
      {value ? <p className="mt-1 text-xs text-mute">{shortAddr(value)}</p> : null}
    </div>
  );
}
