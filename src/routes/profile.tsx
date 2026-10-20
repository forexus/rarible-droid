import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, BadgeCheck, Button, Field, Panel } from "@/components/bits";
import { Shell } from "@/components/shell";
import { formatPts, shortAddr } from "@/lib/cards";
import { checkRoles, pullAccount, saveAvatar } from "@/lib/floor-api";
import { countryName, Flag } from "@/lib/flags";
import { banActive, useFloor, useMe } from "@/lib/store";
import { evmAddress, hasWallet, solAddress } from "@/lib/wallets";

export const Route = createFileRoute("/profile")({ component: ProfilePage });

function ProfilePage() {
  const me = useMe();
  const roles = useFloor((s) => s.roles);
  const ledgerAll = useFloor((s) => s.ledger);
  const ledger = ledgerAll.filter((l) => l.memberId === "me").slice(0, 12);
  const setAvatar = useFloor((s) => s.setAvatar);
  const replay = useFloor((s) => s.replayOnboarding);
  const linked = useFloor((s) => s.discordLinked);
  const onboarded = useFloor((s) => s.onboarded);
  const navigate = useNavigate();
  const [avatar, setAvatarUrl] = useState("");
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (!me) return;
    setAvatarUrl(me.avatarUrl ?? "");
  }, [me?.discordId, me?.avatarUrl]);
  if (!me) return <Shell>…</Shell>;
  const mine = roles.filter((r) => me.roles[r.id]);
  return (
    <Shell>
      <div className="flex items-center gap-4">
        <Avatar seed={me.discordId || me.name} url={me.avatarUrl} className="h-16 w-16" />
        <div>
          <h1 className="flex items-center gap-2 font-wordmark text-4xl">
            {me.name}
            {roles.some((r) => r.badge && me.roles[r.id]) ? <BadgeCheck /> : null}
          </h1>
          <p className="text-sm text-mute">
            {me.discordId || "Discord not linked"}
            {me.country ? (
              <span className="inline-flex items-center gap-1.5">
                {" "}
                · <Flag code={me.country} /> {countryName(me.country)}
              </span>
            ) : null}
          </p>
        </div>
      </div>
      <Panel className="mt-5 max-w-lg space-y-2">
        <p className="text-xs font-semibold uppercase tracking-widest text-volt">
          {!linked ? "Not verified" : onboarded ? "Verified" : "Pending"}
        </p>
        {!linked ? (
          <>
            <p className="text-sm text-mute">Verification required. Link Discord before points and the tables open.</p>
            <Link to="/verify" className="inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
              Start verification
            </Link>
          </>
        ) : !onboarded ? (
          <>
            <p className="text-sm text-mute">Discord is linked. Finish the wallet and country steps.</p>
            <Link to="/onboarding" className="inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
              Continue
            </Link>
          </>
        ) : !hasWallet(me) ? (
          <p className="text-sm text-mute">Wallet not connected. Re-connect a wallet so Discord roles can be checked.</p>
        ) : (
          <p className="text-sm text-mute">Discord is linked and a wallet is saved. Points below are the balance the bot has for this account.</p>
        )}
      </Panel>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Panel>
          <p className="text-xs text-mute">Balance</p>
          <p className="font-wordmark text-3xl text-volt">{linked ? formatPts(me.points) : "—"}</p>
          {!linked ? <p className="text-xs text-mute">Shown after verification.</p> : null}
        </Panel>
        <Panel>
          <p className="text-xs text-mute">This week</p>
          <p className="font-wordmark text-3xl">{formatPts(me.weekly)}</p>
        </Panel>
        <Panel>
          <p className="text-xs text-mute">Wallets</p>
          <p className="truncate text-sm">{evmAddress(me) ? `EVM ${shortAddr(evmAddress(me))}` : "EVM not set"}</p>
          <p className="truncate text-sm">{solAddress(me) ? `SOL ${shortAddr(solAddress(me))}` : "Solana not set"}</p>
          <p className="text-xs text-mute">{me.walletPreview ? "Preview vault" : "Saved for role checks"}</p>
        </Panel>
      </div>
      {banActive(me) && me.bannedUntil ? (
        <p className="mt-4 text-sm text-volt">Earning paused until {new Date(me.bannedUntil).toLocaleString()}.</p>
      ) : null}
      <h2 className="mt-8 font-wordmark text-2xl">Discord roles</h2>
      <p className="mt-2 max-w-lg text-sm text-mute">
        A Discord role comes from the Rarible server or from NFTs in a saved wallet. It can unlock a raffle. It does not change your points.
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {mine.length === 0 ? <li className="text-sm text-mute">No Discord role matched yet.</li> : null}
        {mine.map((r) => (
          <li key={r.id} className="rounded-md border border-line px-3 py-2 text-sm">
            {r.name}
            {r.badge ? " · verified" : ""}
          </li>
        ))}
      </ul>
      <Button
        className="mt-3"
        variant="ghost"
        disabled={checking || !hasWallet(me)}
        onClick={() => {
          if (checking) return;
          setChecking(true);
          void checkRoles({ evm: evmAddress(me), sol: solAddress(me), country: me.country ?? "" }).then((res) => {
            setChecking(false);
            if (!res.ok) {
              toast(res.note);
              return;
            }
            const grants: Record<string, boolean> = {};
            for (const hit of res.hits) grants[hit.id] = hit.granted;
            useFloor.getState().applyRoleResult({ isAdmin: res.isAdmin, grants, awarded: res.awarded });
            void pullAccount();
            const got = res.hits.filter((hit) => hit.granted).map((hit) => hit.name);
            toast(res.added.length ? `Roles added: ${res.added.join(", ")}` : got.length ? `Matched, but not added in Discord: ${got.join(", ")}` : "No roles were added.");
            if (res.dm) toast(res.dm);
          });
        }}
      >
        {checking ? "Checking…" : "Check Discord roles"}
      </Button>
      <h2 className="mt-8 font-wordmark text-2xl">Wallets</h2>
      <p className="mt-2 max-w-md text-sm text-mute">Addresses come from the wallet connection. To change them, connect again.</p>
      <div className="mt-3 max-w-md space-y-2 text-sm">
        <p className="break-all text-mute">EVM · {evmAddress(me) || "Not connected"}</p>
        <p className="break-all text-mute">Solana · {solAddress(me) || "Not connected"}</p>
        <Button
          onClick={() => {
            replay();
            void navigate({ to: "/onboarding" });
          }}
        >
          Re-connect wallets
        </Button>
      </div>
      <div className="mt-8 max-w-md">
        <Field label="Avatar image URL" value={avatar} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://" />
        <Button
          className="mt-2"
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
      </div>
      <h2 className="mt-8 font-wordmark text-2xl">Recent points</h2>
      <ul className="mt-3 space-y-2">
        {ledger.map((row) => (
          <li key={row.id} className="flex items-center justify-between border-b border-line py-2 text-sm">
            <span>{row.reason}</span>
            <span className={row.delta >= 0 ? "text-volt" : "text-mute"}>{row.delta >= 0 ? "+" : ""}{row.delta}</span>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap gap-2">
        {me.isAdmin ? (
          <Link to="/admin" className="inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
            Admin deck
          </Link>
        ) : null}
      </div>
    </Shell>
  );
}
