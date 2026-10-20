import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, Panel } from "@/components/bits";
import { Shell } from "@/components/shell";
import { countryList, Flag } from "@/lib/flags";
import { assignedRoles, useFloor, useMe } from "@/lib/store";
import { checkRoles, pullAccount, type RoleHit } from "@/lib/floor-api";
import { pushJoin } from "@/lib/join";
import { isEvmAddress, isSolAddress } from "@/lib/wallets";

export const Route = createFileRoute("/onboarding")({ component: OnboardPage });

type Chain = "evm" | "solana";

const WALLETS: { id: string; name: string; chain: Chain; phone?: boolean }[] = [
  { id: "metamask", name: "MetaMask", chain: "evm" },
  { id: "metamask-sol", name: "MetaMask", chain: "solana" },
  { id: "zerion", name: "Zerion", chain: "evm" },
  { id: "zerion-sol", name: "Zerion", chain: "solana" },
  { id: "ronin", name: "Ronin Wallet", chain: "evm" },
  { id: "ronin-sol", name: "Ronin Wallet", chain: "solana" },
  { id: "phantom-evm", name: "Phantom", chain: "evm" },
  { id: "phantom", name: "Phantom", chain: "solana" },
  { id: "rainbow", name: "Rainbow", chain: "evm" },
  { id: "coinbase", name: "Coinbase Wallet", chain: "evm" },
  { id: "rabby", name: "Rabby", chain: "evm" },
  { id: "solflare", name: "Solflare", chain: "solana" },
  { id: "backpack", name: "Backpack", chain: "solana" },
  { id: "walletconnect", name: "WalletConnect", chain: "evm", phone: true },
];

type EthProvider = {
  request: (args: { method: string }) => Promise<string[]>;
  isZerion?: boolean;
  isMetaMask?: boolean;
  isPhantom?: boolean;
  isRonin?: boolean;
  providers?: EthProvider[];
};
type SolProvider = { connect: () => Promise<{ publicKey: { toString: () => string } }> };

const EVM_RDNS: Record<string, string> = {
  metamask: "io.metamask",
  rainbow: "me.rainbow",
  coinbase: "com.coinbase.wallet",
  rabby: "io.rabby",
  "phantom-evm": "app.phantom",
  zerion: "io.zerion.wallet",
};

type Announced = { rdns: string; name: string; provider: EthProvider };
const announced = new Map<string, EthProvider>();
const announcedList: Announced[] = [];

function requestWallets() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

type StandardAccount = {
  address?: string;
  publicKey?: Uint8Array;
  chains?: readonly string[];
};
type StandardConnect = {
  connect: (input?: { silent?: boolean }) => Promise<{ accounts?: readonly StandardAccount[] }>;
};
type StandardWallet = {
  name?: string;
  chains?: readonly string[];
  accounts?: readonly StandardAccount[];
  features?: Record<string, { connect?: StandardConnect["connect"] } | undefined>;
};

const standardWallets: StandardWallet[] = [];

function registerStandard(...incoming: StandardWallet[]) {
  for (const wallet of incoming) {
    if (!wallet || standardWallets.includes(wallet)) continue;
    standardWallets.push(wallet);
  }
}

function requestStandard() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("wallet-standard:app-ready"));
}

if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (event) => {
    const detail = (event as CustomEvent<{ info?: { rdns?: string; name?: string }; provider?: EthProvider }>).detail;
    const rdns = detail?.info?.rdns;
    if (!rdns || !detail.provider) return;
    announced.set(rdns, detail.provider);
    if (!announcedList.some((item) => item.rdns === rdns && item.provider === detail.provider)) {
      announcedList.push({ rdns, name: detail.info?.name ?? "", provider: detail.provider });
    }
  });
  window.addEventListener("wallet-standard:register-wallet", (event) => {
    const detail = (event as Event & { detail?: unknown }).detail;
    if (typeof detail !== "function") return;
    try {
      (detail as (api: { register: (...wallets: StandardWallet[]) => void }) => void)({ register: registerStandard });
    } catch {
      /* not a standard wallet */
    }
  });
  requestWallets();
  requestStandard();
}

function providers(): { eth?: EthProvider; sol?: SolProvider; phantomEth?: EthProvider } {
  const w = window as unknown as {
    ethereum?: EthProvider;
    solana?: SolProvider & { isPhantom?: boolean };
    phantom?: { solana?: SolProvider; ethereum?: EthProvider };
    solflare?: SolProvider;
    backpack?: SolProvider;
  };
  return { eth: w.ethereum, sol: w.solana ?? w.phantom?.solana, phantomEth: w.phantom?.ethereum };
}

function solProvider(id: string): SolProvider | undefined {
  const w = window as unknown as {
    solana?: SolProvider & { isPhantom?: boolean };
    phantom?: { solana?: SolProvider };
    solflare?: SolProvider;
    backpack?: SolProvider;
  };
  if (id === "phantom") return w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : undefined);
  if (id === "solflare") return w.solflare;
  if (id === "backpack") return w.backpack;
  return w.solana ?? w.phantom?.solana;
}

function zerionEthereum(): EthProvider | undefined {
  const byRdns = announced.get("io.zerion.wallet") ?? announced.get("io.zerion");
  if (byRdns) return byRdns;
  const named = announcedList.find((item) => /zerion/i.test(item.rdns) || /zerion/i.test(item.name));
  if (named) return named.provider;
  const w = window as unknown as {
    ethereum?: EthProvider;
    zerionWallet?: { ethereum?: EthProvider };
    zerion?: { ethereum?: EthProvider };
  };
  const injected = w.zerionWallet?.ethereum ?? w.zerion?.ethereum;
  if (injected?.request) return injected;
  const list = w.ethereum?.providers ?? [];
  const flagged = list.find((provider) => provider.isZerion);
  if (flagged) return flagged;
  if (w.ethereum?.isZerion) return w.ethereum;
  return undefined;
}

function roninEthereum(): EthProvider | undefined {
  const byRdns = announced.get("com.roninchain.wallet") ?? announced.get("xyz.ronin.wallet");
  if (byRdns) return byRdns;
  const named = announcedList.find((item) => /ronin/i.test(item.rdns) || /ronin/i.test(item.name));
  if (named) return named.provider;
  const w = window as unknown as {
    ethereum?: EthProvider;
    ronin?: { provider?: EthProvider; ethereum?: EthProvider };
  };
  const injected = w.ronin?.provider ?? w.ronin?.ethereum;
  if (injected?.request) return injected;
  const list = w.ethereum?.providers ?? [];
  const flagged = list.find((provider) => provider.isRonin);
  if (flagged) return flagged;
  if (w.ethereum?.isRonin) return w.ethereum;
  return undefined;
}

function evmProvider(id: string): EthProvider | undefined {
  if (id === "zerion") return zerionEthereum();
  if (id === "ronin") return roninEthereum();
  const rdns = EVM_RDNS[id];
  if (rdns && announced.has(rdns)) return announced.get(rdns);
  const p = providers();
  if (id === "phantom-evm") return p.phantomEth;
  if (id === "metamask") {
    const eth = p.eth;
    if (eth?.isMetaMask && !eth.isPhantom && !eth.isZerion) return eth;
    return undefined;
  }
  return p.eth;
}

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Encode(bytes: Uint8Array): string {
  if (!bytes.length) return "";
  let zeroes = 0;
  while (zeroes < bytes.length && bytes[zeroes] === 0) zeroes += 1;
  const digits = [0];
  for (let i = zeroes; i < bytes.length; i += 1) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "1".repeat(zeroes);
  if (zeroes === bytes.length) return out;
  for (let i = digits.length - 1; i >= 0; i -= 1) out += BASE58[digits[i]];
  return out;
}

function accountSol(account: StandardAccount): string {
  const chains = account.chains ?? [];
  const solChain = chains.length === 0 || chains.some((chain) => chain.startsWith("solana"));
  if (!solChain) return "";
  if (account.address && isSolAddress(account.address)) return account.address;
  if (account.publicKey?.length) {
    const encoded = base58Encode(account.publicKey);
    if (isSolAddress(encoded)) return encoded;
  }
  return "";
}

function pickStandard(kind: "zerion" | "metamask" | "ronin"): StandardWallet | undefined {
  const matches = standardWallets.filter((wallet) => (wallet.name ?? "").toLowerCase().includes(kind));
  const withSol = matches.filter((wallet) => {
    const chains = [...(wallet.chains ?? []), ...(wallet.accounts ?? []).flatMap((account) => account.chains ?? [])];
    return chains.some((chain) => chain.startsWith("solana"));
  });
  return withSol[0] ?? matches[0];
}

function legacySol(kind: "zerion" | "metamask" | "ronin"): SolProvider | undefined {
  const w = window as unknown as {
    solana?: SolProvider & { isZerion?: boolean; isMetaMask?: boolean; isPhantom?: boolean; isRonin?: boolean; providers?: SolProvider[] };
    zerionWallet?: { solana?: SolProvider };
    zerion?: { solana?: SolProvider };
    ronin?: { solana?: SolProvider };
  };
  if (kind === "zerion") {
    const direct = w.zerionWallet?.solana ?? w.zerion?.solana;
    if (direct) return direct;
    if (w.solana?.isZerion) return w.solana;
    return undefined;
  }
  if (kind === "ronin") {
    if (w.ronin?.solana) return w.ronin.solana;
    if (w.solana?.isRonin) return w.solana;
    const list = [w.solana, ...(w.solana?.providers ?? [])].filter(Boolean) as Array<SolProvider & { isRonin?: boolean }>;
    return list.find((provider) => provider.isRonin);
  }
  const list = [w.solana, ...(w.solana?.providers ?? [])].filter(Boolean) as Array<SolProvider & { isMetaMask?: boolean; isPhantom?: boolean }>;
  return list.find((provider) => provider.isMetaMask && !provider.isPhantom);
}

async function connectNamedSolana(kind: "zerion" | "metamask" | "ronin"): Promise<string> {
  requestStandard();
  const wallet = pickStandard(kind);
  if (wallet) {
    const connectFeature = wallet.features?.["standard:connect"]?.connect;
    let accounts = [...(wallet.accounts ?? [])];
    if (connectFeature) {
      const result = await connectFeature();
      if (result?.accounts?.length) accounts = [...result.accounts];
    }
    const address = accounts.map(accountSol).find(Boolean);
    if (address) return address;
    throw new Error("no account");
  }
  const legacy = legacySol(kind);
  if (!legacy) throw new Error("missing");
  const res = await legacy.connect();
  const address = res.publicKey.toString();
  if (!isSolAddress(address)) throw new Error("no account");
  return address;
}

function OnboardPage() {
  const navigate = useNavigate();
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
  const [phone, setPhone] = useState(false);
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
    if (res.dm) toast(res.dm);
  }

  async function connect(w: (typeof WALLETS)[number]) {
    setPhone(false);
    setWalletNote("");
    setRetryId(w.id);
    if (w.phone) {
      setPhone(true);
      return;
    }
    requestWallets();
    requestStandard();
    await new Promise((resolve) => window.setTimeout(resolve, 80));
    try {
      if (w.id === "zerion-sol" || w.id === "metamask-sol" || w.id === "ronin-sol") {
        const kind = w.id === "zerion-sol" ? "zerion" : w.id === "metamask-sol" ? "metamask" : "ronin";
        const address = await connectNamedSolana(kind);
        setSol(address);
        setSolPreview(false);
        setWalletNote("");
        toast("Solana address saved");
        return;
      }
      if (w.chain === "evm") {
        const eth = evmProvider(w.id);
        if (!eth) throw new Error("missing");
        const accounts = await eth.request({ method: "eth_requestAccounts" });
        if (!accounts[0] || !isEvmAddress(accounts[0])) throw new Error("no account");
        setEvm(accounts[0]);
        setEvmPreview(false);
        setWalletNote("");
        toast("EVM address saved");
        return;
      }
      const solWallet = solProvider(w.id);
      if (!solWallet) throw new Error("missing");
      const res = await solWallet.connect();
      const address = res.publicKey.toString();
      if (!isSolAddress(address)) throw new Error("bad solana address");
      setSol(address);
      setSolPreview(false);
      setWalletNote("");
      toast("Solana address saved");
    } catch (err) {
      const rec = typeof err === "object" && err ? (err as { message?: unknown; code?: unknown }) : undefined;
      const msg = (err instanceof Error ? err.message : String(rec?.message ?? "")).toLowerCase();
      const code = String(rec?.code ?? "");
      const rejected = msg.includes("reject") || msg.includes("denied") || msg.includes("4001") || code === "4001";
      const empty = msg.includes("no account") || msg.includes("bad solana");
      setWalletNote(
        rejected
          ? `${w.name} closed the request. Try again, or use another wallet.`
          : empty
            ? `${w.name} opened, but no ${w.chain === "evm" ? "EVM" : "Solana"} address came back. Switch to that account in ${w.name} and try again.`
            : `${w.name} is not in this browser. Install it and try again, or use another wallet.`,
      );
    }
  }

  function finish() {
    if (!ready || !country) return;
    complete({ evm: evm.trim(), sol: sol.trim(), preview, country });
    const meNow = useFloor.getState().members.find((member) => member.id === "me");
    if (meNow?.discordId) {
      void pushJoin({ discordId: meNow.discordId, name: meNow.name, evm: evm.trim(), sol: sol.trim(), country }).then((note) => {
        if (note) toast(note);
        else void pullAccount();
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
          <div className="grid gap-2 sm:grid-cols-2">
            {WALLETS.map((w) => (
              <button key={w.id} type="button" onClick={() => void connect(w)} className="min-h-11 rounded-lg border border-line bg-ink-2 px-3 text-left text-sm font-semibold hover:border-volt">
                {w.name}
                <span className="mt-0.5 block text-xs font-normal text-mute">{w.phone ? "Phone handoff" : w.chain === "evm" ? "EVM" : "Solana"}</span>
              </button>
            ))}
          </div>
          {phone ? (
            <Panel>
              <p className="text-sm">On a phone, open MetaMask, Zerion, Rainbow, or Phantom and connect from this page. Typing an address is not accepted.</p>
            </Panel>
          ) : null}
          {walletNote ? (
            <Panel className="space-y-3">
              <p className="text-sm">{walletNote}</p>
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
            A Discord role is a membership tag from the Rarible server, or from NFTs in the wallet you saved. It can unlock a raffle. It does not change your points. The bot checks the staff role, holdings, and rare gacha pulls.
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
                    <p className="text-sm text-mute">No Discord role matched this wallet yet. You can still play. A role can unlock a raffle. It does not change your points.</p>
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
