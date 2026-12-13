import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Panel } from "@/components/bits";
import { Shell } from "@/components/shell";
import { countryList, Flag } from "@/lib/flags";
import { assignedRoles, useFloor, useMe } from "@/lib/store";
import { checkRoles, pullAccount, type RoleHit } from "@/lib/floor-api";
import { pushJoin } from "@/lib/join";
import { evmAddress, isEvmAddress, isSolAddress, solAddress } from "@/lib/wallets";
import { connectWallet, discoverWallets, hasWalletProvider, WALLETS } from "@/lib/wallet-connect";
import { isMobileBrowser, walletBrowseLink, walletIcon, walletTarget } from "@/lib/wallet-mobile";
import { useWalletHandoff } from "@/lib/wallet-handoff";

const WELCOME_POINTS = 100; // paid once by the bot when setup is finished (WELCOME_POINTS in rarible_droid.py)

export const Route = createFileRoute("/onboarding")({
  validateSearch: (search: Record<string, unknown>): { wallet?: string } => ({ wallet: typeof search.wallet === "string" ? search.wallet : undefined }),
  component: OnboardPage,
});

function OnboardPage() {
  const navigate = useNavigate();
  const selected = Route.useSearch().wallet;
  const complete = useFloor((s) => s.completeOnboarding);
  const roles = useFloor((s) => s.roles);
  const me = useMe();
  const linked = useFloor((s) => s.discordLinked);
  const [step, setStep] = useState(0);
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [hits, setHits] = useState<RoleHit[]>([]);
  const [checkNote, setCheckNote] = useState("");
  const [evm, setEvm] = useState("");
  const [sol, setSol] = useState("");
  const [evmPreview, setEvmPreview] = useState(false);
  const [solPreview, setSolPreview] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [pending, setPending] = useState("");
  const connecting = useRef(false);
  const takeHandoff = useWalletHandoff();
  const [handoff, setHandoff] = useState("");
  const [openLink, setOpenLink] = useState("");
  const [copyLink, setCopyLink] = useState("");
  useEffect(() => {
    setMobile(isMobileBrowser(navigator.userAgent, navigator.maxTouchPoints));
    discoverWallets();
  }, []);
  useEffect(() => {
    if (!me) return;
    setEvm((current) => current || evmAddress(me));
    setSol((current) => current || solAddress(me));
  }, [me]);
  const [walletNote, setWalletNote] = useState("");
  const [retryId, setRetryId] = useState("");
  const [country, setCountry] = useState("");
  const [q, setQ] = useState("");
  const countries = useMemo(() => countryList(), []);
  const shown = countries.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()) || c.code.toLowerCase().includes(q.toLowerCase())).slice(0, 12);
  const preview = evmPreview || solPreview;
  const ready = isEvmAddress(evm) || isSolAddress(sol);
  const granted = useMemo(
    () => (checked && me ? assignedRoles(me, roles, evm.trim(), sol.trim()) : []),
    [checked, me, roles, evm, sol],
  );

  async function runCheck() {
    if (!ready || checking) return;
    setChecking(true);
    setCheckNote("");
    const signed = Boolean(useFloor.getState().verifyT && useFloor.getState().verifyS && me?.discordId && /^\d{15,22}$/.test(me.discordId));
    if (!signed) {
      setHits([]);
      setChecked(true);
      setChecking(false);
      return;
    }
    const res = await checkRoles({ evm: evm.trim(), sol: sol.trim(), country });
    setChecking(false);
    if (!res.ok) {
      setCheckNote(res.note);
      setHits([]);
      setChecked(true);
      return;
    }
    const grants: Record<string, boolean> = {};
    for (const hit of res.hits) grants[hit.id] = hit.granted;
    useFloor.getState().applyRoleResult({ isAdmin: res.isAdmin, grants, awarded: res.awarded });
    void pullAccount();
    setHits(res.hits.filter((hit) => hit.granted));
    setChecked(true);
    if (res.added.length) toast(`Roles added: ${res.added.join(", ")}`);
    else toast("No roles were added.");
    if (res.warning) toast(res.warning);
    if (res.dm) toast(res.dm);
  }

  async function connect(w: (typeof WALLETS)[number]) {
    if (connecting.current) return;
    setWalletNote("");
    setHandoff("");
    setOpenLink("");
    setCopyLink("");
    setRetryId(w.id);
    discoverWallets();
    if (w.id !== "walletconnect" && !hasWalletProvider(w)) {
      const state = useFloor.getState();
      const member = state.members.find((item) => item.id === "me");
      const target = walletTarget(window.location.origin, w.id, {
        discordId: state.discordLinked ? member?.discordId : undefined,
        handoff: takeHandoff(),
      });
      const link = walletBrowseLink(w.id, target);
      setCopyLink(target);
      setOpenLink(link ?? "");
      if (mobile && selected === w.id) {
        setWalletNote(`${w.name} has not made a ${w.chain === "evm" ? "EVM" : "Solana"} account available here. Unlock or update the wallet and try again, or choose another wallet. If you are still in your regular browser, use Open in wallet app below.`);
        return;
      }
      if (mobile && link) {
        setHandoff(w.id);
        // Stay inside the user's tap: awaiting before this can block app opening on iOS.
        window.location.assign(link);
        return;
      }
      setWalletNote(link
        ? `Open this site in ${w.name} on your phone, or enable its browser extension and try again.`
        : `${w.name} is not available in this browser. Enable its extension, or copy your private continuation link into its in-app browser if supported. You can also choose MetaMask or Phantom on your phone.`);
      return;
    }
    connecting.current = true;
    setPending(w.id);
    try {
      const discordId = useFloor.getState().members.find((member) => member.id === "me")?.discordId ?? "";
      const address = w.id === "walletconnect"
        ? await (await import("@/lib/walletconnect")).connectWithWalletConnect(discordId)
        : await connectWallet(w, discordId);
      if (w.chain === "evm") {
        setEvm(address);
        setEvmPreview(false);
      } else {
        setSol(address);
        setSolPreview(false);
      }
      setHandoff("");
      toast(`${w.chain === "evm" ? "EVM" : "Solana"} address saved`);
    } catch (err) {
      const rec = typeof err === "object" && err ? (err as { message?: unknown; code?: unknown }) : undefined;
      const msg = (err instanceof Error ? err.message : String(rec?.message ?? "")).toLowerCase();
      const code = String(rec?.code ?? "");
      const rejected = msg.includes("reject") || msg.includes("denied") || msg.includes("4001") || code === "4001";
      const busy = code === "-32002" || msg.includes("already pending");
      const empty = msg.includes("no account") || msg.includes("bad solana");
      setWalletNote(
        busy ? `A request is already open in ${w.name}. Open the wallet and approve or cancel it before retrying.` : rejected
          ? `${w.name} closed the request. Try again, or use another wallet.`
          : empty
            ? `${w.name} opened, but no ${w.chain === "evm" ? "EVM" : "Solana"} address came back. Switch to that account in ${w.name} and try again.`
            : w.id === "walletconnect"
              ? "Could not complete WalletConnect. Check your connection and try again. If it keeps failing, use a direct wallet option below."
              : `Could not connect to ${w.name}. Unlock it, check its connection permissions, and try again.`,
      );
    } finally {
      connecting.current = false;
      setPending("");
    }
  }

  function finish() {
    if (!ready || !country) return;
    const saved = useFloor.getState().members.find((member) => member.id === "me");
    const nextEvm = isEvmAddress(evm) ? evm.trim() : evmAddress(saved ?? {});
    const nextSol = isSolAddress(sol) ? sol.trim() : solAddress(saved ?? {});
    complete({ evm: nextEvm, sol: nextSol, preview, country });
    const meNow = useFloor.getState().members.find((member) => member.id === "me");
    if (meNow?.discordId) {
      void pushJoin({ discordId: meNow.discordId, name: meNow.name, evm: nextEvm, sol: nextSol, country }).then((saved) => {
        if (saved.error) toast(saved.error);
        else {
          if (saved.warning) toast(saved.warning);
          if (saved.welcome > 0) toast(`Welcome! +${saved.welcome} Discord Points to start playing.`);
          void pullAccount();
        }
      });
    }
    void navigate({ to: "/play" });
  }

  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Step {step + 1} of 4</p>
      <h1 className="mt-2 font-wordmark text-4xl">{step === 0 ? "Save a wallet" : step === 1 ? "Country" : step === 3 ? "Points" : checked ? "Discord role checked" : "Discord role"}</h1>
      {!linked ? <p className="mt-2 text-sm text-volt">Discord is not linked yet. You can still preview, then verify.</p> : null}
      {step === 0 ? (
        <div className="mt-6 space-y-4">
          <p className="max-w-xl text-sm text-mute">
            Add one wallet address to continue—EVM or Solana. Adding a second address is optional and can be done later.
          </p>
          <p className="max-w-xl text-sm text-mute">
            We only store your public address to check role eligibility. No signature is required.
          </p>
          <Panel className="space-y-2">
            <p className="text-sm font-semibold">Connecting on your phone?</p>
            <p className="text-sm text-mute">Use WalletConnect to choose an EVM wallet and approve on your phone, then return here. On a computer, scan its QR code. For Solana, choose a wallet below to connect directly.</p>
            <details className="text-xs text-mute"><summary className="cursor-pointer py-2">Opening from Discord?</summary><p>Choose Open in browser from Discord’s menu, then select your wallet here. Your original browser will not connect automatically.</p></details>
          </Panel>
          {selected && WALLETS.some((w) => w.id === selected) ? <p className="text-sm text-volt" role="status">You’re back. Tap {WALLETS.find((w) => w.id === selected)?.name} below to connect your {WALLETS.find((w) => w.id === selected)?.chain === "evm" ? "EVM" : "Solana"} account.</p> : null}
          <div className="grid grid-cols-2 gap-2" aria-label="Choose a wallet">
            {WALLETS.map((w) => (
              <button key={w.id} type="button" disabled={Boolean(pending)} onClick={() => void connect(w)} aria-label={`Connect ${w.name} ${w.chain === "evm" ? "EVM" : "Solana"}`} className={`flex min-h-16 items-center gap-3 rounded-lg border bg-ink-2 px-3 py-2 text-left text-sm font-semibold hover:border-volt focus-visible:outline-2 focus-visible:outline-volt disabled:opacity-50 ${selected === w.id ? "border-volt" : "border-line"}`}>
                <img src={walletIcon(w.id)} alt="" width="32" height="32" className="h-8 w-8 shrink-0 rounded-lg object-contain" />
                <span className="min-w-0">{w.name}<span className="mt-0.5 block text-xs font-normal text-mute">{pending === w.id ? "Approve in your wallet…" : w.chain === "evm" ? "EVM" : "Solana"}</span></span>
              </button>
            ))}
          </div>
          {handoff ? <Panel className="space-y-3">
            <p className="text-sm" role="status">Continue in {WALLETS.find((w) => w.id === handoff)?.name}. If it didn’t open, tap below. You may need to install the wallet first.</p>
            <a href={openLink} rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">Open wallet app</a>
          </Panel> : null}
          {walletNote ? (
            <Panel className="space-y-3">
              <p className="text-sm" role="status">{walletNote}</p>
              {openLink ? <a href={openLink} rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">Open in wallet app</a> : null}
              {copyLink ? <div className="space-y-2">
                <Button variant="ghost" onClick={() => { void navigator.clipboard?.writeText(copyLink).then(() => toast("Private continuation link copied")).catch(() => toast("Select and copy the link below")); }}>Copy continuation link</Button>
                <p className="text-xs text-mute">This link includes your Discord verification. Keep it private.</p>
                <input aria-label="Private continuation link" readOnly value={copyLink} onFocus={(event) => event.target.select()} className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-ink px-3 text-xs" />
              </div> : null}
              <Button
                variant="ghost"
                onClick={() => {
                  const again = WALLETS.find((item) => item.id === retryId);
                  if (again) void connect(again);
                }}
              >
                Try again
              </Button>
            </Panel>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            <Panel>
              <p className="text-xs text-mute">EVM</p>
              <p className="break-all text-sm">{evm ? `${evmPreview ? "Preview · " : ""}${evm}` : "Not set"}</p>
            </Panel>
            <Panel>
              <p className="text-xs text-mute">Solana (optional)</p>
              <p className="break-all text-sm">{sol ? `${solPreview ? "Preview · " : ""}${sol}` : "Not set"}</p>
            </Panel>
          </div>
          <Button disabled={!ready} onClick={() => setStep(1)}>Continue</Button>
        </div>
      ) : null}
      {step === 1 ? (
        <div className="mt-6 max-w-lg space-y-3">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search countries" className="min-h-11 w-full rounded-lg border border-line bg-ink px-3" />
          <ul className="max-h-80 overflow-y-auto rounded-lg border border-line">
            {shown.map((c) => (
              <li key={c.code}>
                <button type="button" onClick={() => setCountry(c.code)} className={`flex min-h-11 w-full items-center gap-3 px-3 text-left text-sm ${country === c.code ? "bg-volt text-ink" : "hover:bg-ink-3"}`}>
                  <Flag code={c.code} />
                  <span>{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setStep(0)}>Back</Button>
            <Button disabled={!country} onClick={() => { setChecked(false); setStep(2); }}>Continue</Button>
          </div>
        </div>
      ) : null}
      {step === 2 ? (
        <div className="mt-6 max-w-lg space-y-4">
          <p className="text-sm text-mute">
            A Discord role is a membership tag from the Rarible server, or from NFTs in the wallet you saved. It can unlock raffles, and some roles pay Discord Points once, the first time you get them. The bot checks the staff role, holdings, and rare gacha pulls.
          </p>
          <Panel className="space-y-3">
            <div>
              <p className="text-xs text-mute">EVM</p>
              <p className="break-all text-sm">{evm}</p>
            </div>
            <div>
              <p className="text-xs text-mute">Solana</p>
              <p className="break-all text-sm">{sol}</p>
            </div>
            <div>
              <p className="text-xs text-mute">Country</p>
              <p className="flex items-center gap-2">{country ? <><Flag code={country} /> {countries.find((c) => c.code === country)?.name}</> : "—"}</p>
            </div>
          </Panel>
          {checked ? (
            <Panel className="space-y-3">
              {checkNote ? (
                <p className="text-sm text-volt">{checkNote}</p>
              ) : (
                <>
                  <p className="text-sm">The wallet was checked. Read the points notice before the playgrounds open.</p>
                  <p className="text-xs font-semibold uppercase tracking-widest text-volt">Assigned</p>
                  {granted.length || hits.length ? (
                    <ul className="space-y-2">
                      {(hits.length ? hits.map((hit) => ({ key: hit.id, name: hit.name, why: hit.why })) : granted.map(({ role, why }) => ({ key: role.id, name: role.name, why }))).map((row) => (
                        <li key={row.key} className="rounded-lg border border-line bg-ink px-3 py-2">
                          <p className="text-sm font-semibold">{row.name}</p>
                          <p className="text-xs text-mute">{row.why}</p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-mute">No Discord role matched this wallet yet. You can still play. A role can unlock raffles, and some roles pay Discord Points once.</p>
                  )}
                </>
              )}
              {preview ? <p className="text-xs text-mute">These are preview addresses. They are saved, and they are not on any allowlist.</p> : null}
            </Panel>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => { setChecked(false); setStep(1); }}>Back</Button>
            {checked ? (
              <Button onClick={() => setStep(3)}>Continue</Button>
            ) : (
              <Button disabled={checking || !ready} onClick={() => void runCheck()}>{checking ? "Checking…" : "Check Discord role"}</Button>
            )}
          </div>
        </div>
      ) : null}
      {step === 3 ? (
        <div className="mt-6 max-w-lg space-y-4">
          <Panel className="space-y-3">
            <p className="text-sm">Any points you earn on Rarible Droid can only be used to play minigames, enter in raffles and compete on the leaderboard.</p>
            <p className="text-sm">There will be absolutely no Airdrop or Reward campaign involving these "Discord Points".</p>
            <p className="text-sm">
              <span className="font-semibold text-volt">Starting points.</span> When you accept, you get {WELCOME_POINTS} Discord Points to start playing. Some Discord roles pay extra points once, the first time you get them.
            </p>
            <p className="text-sm">
              <span className="font-semibold text-volt">Daily limit: 20,000 points.</span> You can earn up to 20,000 Discord Points from games in any 24-hour period. This covers the arcade games, Poker against the droids, and net winnings at Blackjack, Roulette, Slots and Tic-Tac-Toe.
            </p>
            <p className="text-sm">
              <span className="font-semibold text-volt">Extra points.</span> On top of the daily limit, you can earn points by spinning the Daily Fortune wheel, and by finishing in the top 3 of a game's daily leaderboard (5,000, 2,500 and 1,250 points, paid at 23:00 UTC).
            </p>
            <p className="text-sm">
              <span className="font-semibold text-volt">Raffles are role-gated.</span> Each raffle can only be joined by members who hold the Discord role it asks for.
            </p>
            <p className="text-sm">
              <span className="font-semibold text-volt">Need help?</span> Found a bug, or want to speak with an admin about an issue? Open a support ticket in the Rarible Discord server.
            </p>
            <p className="text-sm">
              <span className="font-semibold text-volt">Fair play.</span> Any attempt to game the system, including scripts, bots, multiple accounts or exploiting errors, is not allowed. The Rarible Droid staff reserve the right to pause or ban any account involved, without prior notice.
            </p>
          </Panel>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => setStep(2)}>Back</Button>
            <Button disabled={!ready || !country} onClick={finish}>I accept</Button>
          </div>
        </div>
      ) : null}
    </Shell>
  );
}
