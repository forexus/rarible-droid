import { isEvmAddress, isSolAddress } from "./wallets.ts";
import { bytesBase64, proofMessage, rememberProof, utf8Hex } from "./wallet-proof.ts";

export type Chain = "evm" | "solana";

export const WALLETS: { id: string; name: string; chain: Chain }[] = [
  { id: "walletconnect", name: "WalletConnect", chain: "evm" },
  { id: "metamask", name: "MetaMask", chain: "evm" },
  { id: "metamask-sol", name: "MetaMask", chain: "solana" },
  { id: "zerion", name: "Zerion", chain: "evm" },
  { id: "zerion-sol", name: "Zerion", chain: "solana" },
  { id: "ronin", name: "Ronin Wallet", chain: "evm" },
  { id: "ronin-sol", name: "Ronin Wallet", chain: "solana" },
  { id: "okx", name: "OKX Wallet", chain: "evm" },
  { id: "okx-sol", name: "OKX Wallet", chain: "solana" },
  { id: "phantom-evm", name: "Phantom", chain: "evm" },
  { id: "phantom", name: "Phantom", chain: "solana" },
  { id: "rainbow", name: "Rainbow", chain: "evm" },
  { id: "coinbase", name: "Coinbase Wallet", chain: "evm" },
  { id: "rabby", name: "Rabby", chain: "evm" },
  { id: "solflare", name: "Solflare", chain: "solana" },
  { id: "backpack", name: "Backpack", chain: "solana" },
];

export type EthProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  isZerion?: boolean;
  isMetaMask?: boolean;
  isPhantom?: boolean;
  isRonin?: boolean;
  isCoinbaseWallet?: boolean;
  isRabby?: boolean;
  isRainbow?: boolean;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  providers?: EthProvider[];
};
type SolProvider = {
  // Phantom resolves with { publicKey }; Solflare and Backpack resolve with true (or nothing) and set provider.publicKey
  connect: () => Promise<unknown>;
  publicKey?: { toString: () => string } | null;
  signMessage?: (message: Uint8Array, display?: "utf8" | "hex") => Promise<{ signature: Uint8Array } | Uint8Array>;
};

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
type StandardSignMessage = (input: { account: StandardAccount; message: Uint8Array }) => Promise<readonly { signature: Uint8Array }[]>;
type StandardWallet = {
  name?: string;
  chains?: readonly string[];
  accounts?: readonly StandardAccount[];
  features?: Record<string, { connect?: StandardConnect["connect"]; signMessage?: StandardSignMessage } | undefined>;
};

const standardWallets: StandardWallet[] = [];

function registerStandard(...incoming: StandardWallet[]) {
  for (const wallet of incoming) {
    if (!wallet || standardWallets.includes(wallet)) continue;
    standardWallets.push(wallet);
  }
  return () => {
    for (const wallet of incoming) {
      const index = standardWallets.indexOf(wallet);
      if (index >= 0) standardWallets.splice(index, 1);
    }
  };
}

const standardApi = Object.freeze({ register: registerStandard });

function requestStandard() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: standardApi }));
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

function okxEthereum(): EthProvider | undefined {
  const byRdns = announced.get("com.okex.wallet") ?? announced.get("com.okx.wallet");
  if (byRdns) return byRdns;
  const named = announcedList.find((item) => /okx|okex/i.test(item.rdns) || /okx|okex/i.test(item.name));
  if (named) return named.provider;
  const w = window as unknown as {
    ethereum?: EthProvider;
    okxwallet?: EthProvider & { ethereum?: EthProvider };
  };
  const injected = w.okxwallet?.ethereum?.request ? w.okxwallet.ethereum : w.okxwallet?.request ? w.okxwallet : undefined;
  if (injected?.request) return injected;
  const list = w.ethereum?.providers ?? [];
  const flagged = list.find((provider) => provider.isOkxWallet || provider.isOKExWallet);
  if (flagged) return flagged;
  if (w.ethereum?.isOkxWallet || w.ethereum?.isOKExWallet) return w.ethereum;
  return undefined;
}

export function evmProvider(id: string): EthProvider | undefined {
  if (id === "zerion") return zerionEthereum();
  if (id === "ronin") return roninEthereum();
  if (id === "okx") return okxEthereum();
  const rdns = EVM_RDNS[id];
  if (rdns && announced.has(rdns)) return announced.get(rdns);
  const p = providers();
  if (id === "phantom-evm") return p.phantomEth;
  const list = [...(p.eth?.providers ?? []), ...(p.eth ? [p.eth] : [])];
  if (id === "metamask") return list.find((eth) => eth.isMetaMask && !eth.isPhantom && !eth.isZerion && !eth.isRonin && !eth.isRabby && !eth.isCoinbaseWallet && !eth.isRainbow && !eth.isOkxWallet && !eth.isOKExWallet);
  if (id === "coinbase") return list.find((eth) => eth.isCoinbaseWallet);
  if (id === "rabby") return list.find((eth) => eth.isRabby);
  if (id === "rainbow") return list.find((eth) => eth.isRainbow);
  return undefined;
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

type StandardKind = "zerion" | "metamask" | "ronin" | "okx" | "solflare" | "backpack";

/** The address a legacy Solana provider connected with, whichever way it reports it. */
function legacyAddress(provider: SolProvider, result: unknown): string {
  const fromResult = (result as { publicKey?: { toString?: () => string } } | null | undefined)?.publicKey;
  const key = fromResult?.toString?.() ?? provider.publicKey?.toString?.() ?? "";
  return isSolAddress(key) ? key : "";
}

function pickStandard(kind: StandardKind): StandardWallet | undefined {
  const matches = standardWallets.filter((wallet) => (wallet.name ?? "").toLowerCase().includes(kind));
  const withSol = matches.filter((wallet) => {
    const chains = [...(wallet.chains ?? []), ...(wallet.accounts ?? []).flatMap((account) => account.chains ?? [])];
    return chains.some((chain) => chain.startsWith("solana"));
  });
  return withSol[0] ?? matches[0];
}

function legacySol(kind: StandardKind): SolProvider | undefined {
  const w = window as unknown as {
    solana?: SolProvider & { isZerion?: boolean; isMetaMask?: boolean; isPhantom?: boolean; isRonin?: boolean; isOkxWallet?: boolean; providers?: SolProvider[] };
    zerionWallet?: { solana?: SolProvider };
    zerion?: { solana?: SolProvider };
    ronin?: { solana?: SolProvider };
    okxwallet?: { solana?: SolProvider };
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
  if (kind === "okx") return w.okxwallet?.solana;
  if (kind === "solflare" || kind === "backpack") return solProvider(kind);
  const list = [w.solana, ...(w.solana?.providers ?? [])].filter(Boolean) as Array<SolProvider & { isMetaMask?: boolean; isPhantom?: boolean }>;
  return list.find((provider) => provider.isMetaMask && !provider.isPhantom);
}

async function connectNamedSolana(kind: StandardKind, discordId: string): Promise<string> {
  requestStandard();
  const wallet = pickStandard(kind);
  if (wallet) {
    const connectFeature = wallet.features?.["standard:connect"]?.connect;
    let accounts = [...(wallet.accounts ?? [])];
    if (connectFeature) {
      const result = await connectFeature();
      if (result?.accounts?.length) accounts = [...result.accounts];
    }
    const account = accounts.find((item) => accountSol(item));
    const address = account ? accountSol(account) : "";
    if (!account || !address) throw new Error("no account");
    const sign = wallet.features?.["solana:signMessage"]?.signMessage;
    if (sign && discordId) {
      const message = proofMessage("solana", address, discordId);
      const [signed] = await sign({ account, message: new TextEncoder().encode(message) });
      if (signed?.signature) rememberProof("solana", address, { message, signature: bytesBase64(signed.signature) });
    }
    return address;
  }
  const legacy = legacySol(kind);
  if (!legacy) throw new Error("missing");
  const res = await legacy.connect();
  const address = legacyAddress(legacy, res);
  if (!address) throw new Error("no account");
  await proveLegacySol(legacy, address, discordId);
  return address;
}

async function proveLegacySol(provider: SolProvider, address: string, discordId: string) {
  if (!provider.signMessage || !discordId) return;
  const message = proofMessage("solana", address, discordId);
  const signed = await provider.signMessage(new TextEncoder().encode(message), "utf8");
  const bytes = signed instanceof Uint8Array ? signed : signed?.signature;
  if (bytes instanceof Uint8Array) rememberProof("solana", address, { message, signature: bytesBase64(bytes) });
}

/** Ask an EVM wallet to sign the ownership message. Free; no transaction. */
export async function proveEvm(provider: EthProvider, address: string, discordId: string) {
  if (!discordId) return;
  const message = proofMessage("evm", address, discordId);
  const signature = await provider.request({ method: "personal_sign", params: [utf8Hex(message), address] });
  if (typeof signature === "string" && /^0x[0-9a-fA-F]{130}$/.test(signature)) rememberProof("evm", address, { message, signature });
}


export type WalletOption = (typeof WALLETS)[number];

export function discoverWallets() {
  requestWallets();
  requestStandard();
}

export function hasWalletProvider(wallet: WalletOption): boolean {
  if (wallet.chain === "evm") return Boolean(evmProvider(wallet.id));
  if (wallet.id.endsWith("-sol")) {
    const kind = wallet.id.replace("-sol", "") as "zerion" | "metamask" | "ronin" | "okx";
    return Boolean(pickStandard(kind) || legacySol(kind));
  }
  if (wallet.id === "solflare" || wallet.id === "backpack") return Boolean(pickStandard(wallet.id) || solProvider(wallet.id));
  return Boolean(solProvider(wallet.id));
}

/**
 * Connect a wallet, then ask it to sign the ownership message for this Discord
 * account. Declining the signature cancels the connection.
 */
export async function connectWallet(wallet: WalletOption, discordId = ""): Promise<string> {
  if (wallet.id.endsWith("-sol")) {
    return connectNamedSolana(wallet.id.replace("-sol", "") as "zerion" | "metamask" | "ronin" | "okx", discordId);
  }
  if (wallet.chain === "evm") {
    const provider = evmProvider(wallet.id);
    if (!provider) throw new Error("missing");
    const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
    const address = Array.isArray(accounts) ? accounts[0] : undefined;
    if (!address || !isEvmAddress(address)) throw new Error("no account");
    await proveEvm(provider, address, discordId);
    return address;
  }
  // Solflare and Backpack: through Wallet Standard when they offer it, else their own window object
  if (wallet.id === "solflare" || wallet.id === "backpack") return connectNamedSolana(wallet.id, discordId);
  const provider = solProvider(wallet.id);
  if (!provider) throw new Error("missing");
  const result = await provider.connect();
  const address = legacyAddress(provider, result);
  if (!address) throw new Error("no account");
  await proveLegacySol(provider, address, discordId);
  return address;
}
