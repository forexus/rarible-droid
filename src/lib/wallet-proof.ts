/**
 * Wallet ownership proofs.
 *
 * When a wallet connects, it signs a short plain-text message naming the
 * Discord account. The bot checks the signature before that wallet can unlock
 * holder roles or purchase rewards, or be moved off another account.
 * Signing a message costs nothing and sends no transaction.
 */

export type WalletProof = { message: string; signature: string };
type Chain = "evm" | "solana";

const proofs = new Map<string, WalletProof>();
const MAX_AGE_MS = 25 * 60 * 1000;

function key(chain: Chain, address: string) {
  return `${chain}:${chain === "evm" ? address.trim().toLowerCase() : address.trim()}`;
}

export function proofMessage(chain: Chain, address: string, discordId: string): string {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
  return [
    "Rarible Droid wallet check",
    `Discord: ${discordId}`,
    `Wallet: ${address}`,
    `Chain: ${chain}`,
    `Site: ${window.location.host}`,
    `Issued: ${new Date().toISOString()}`,
    `Nonce: ${nonce}`,
    "",
    "Signing proves this wallet is yours. It is free and sends no transaction.",
  ].join("\n");
}

export function rememberProof(chain: Chain, address: string, proof: WalletProof) {
  proofs.set(key(chain, address), proof);
}

function fresh(proof: WalletProof | undefined): WalletProof | undefined {
  if (!proof) return undefined;
  const issued = /^Issued: (.+)$/m.exec(proof.message)?.[1];
  const at = issued ? Date.parse(issued) : NaN;
  return Number.isFinite(at) && Date.now() - at < MAX_AGE_MS ? proof : undefined;
}

/** Proof fields for a bot request that saves these addresses. */
export function proofBody(evm: string, sol: string): { proof_evm?: WalletProof; proof_sol?: WalletProof } {
  const out: { proof_evm?: WalletProof; proof_sol?: WalletProof } = {};
  const evmProof = evm ? fresh(proofs.get(key("evm", evm))) : undefined;
  const solProof = sol ? fresh(proofs.get(key("solana", sol))) : undefined;
  if (evmProof) out.proof_evm = evmProof;
  if (solProof) out.proof_sol = solProof;
  return out;
}

export function utf8Hex(text: string): string {
  return `0x${Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function bytesBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
