const EVM = /^0x[a-fA-F0-9]{40}$/;
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isEvmAddress(value: string): boolean {
  return EVM.test(value.trim());
}

export function isSolAddress(value: string): boolean {
  return SOL.test(value.trim());
}

type WalletFields = {
  wallet?: string | null;
  walletEvm?: string | null;
  walletSol?: string | null;
  chain?: "evm" | "solana" | null;
};

export function evmAddress(m: WalletFields): string {
  const saved = m.walletEvm?.trim();
  if (saved && isEvmAddress(saved)) return saved;
  const legacy = m.wallet?.trim() ?? "";
  if ((m.chain === "evm" || legacy.startsWith("0x")) && isEvmAddress(legacy)) return legacy;
  return "";
}

export function solAddress(m: WalletFields): string {
  const saved = m.walletSol?.trim();
  if (saved && isSolAddress(saved)) return saved;
  const legacy = m.wallet?.trim() ?? "";
  if (m.chain === "solana" && isSolAddress(legacy)) return legacy;
  return "";
}

export function hasWallet(m: WalletFields): boolean {
  return evmAddress(m).length > 0 || solAddress(m).length > 0;
}

export function bothWallets(m: WalletFields): boolean {
  return evmAddress(m).length > 0 && solAddress(m).length > 0;
}
