import { askBot } from "./bot-proxy";
import { useFloor } from "./store";

export async function pushJoin(input: { evm: string; sol: string; country: string; name: string; discordId: string }): Promise<string | null> {
  const { verifyT, verifyS } = useFloor.getState();
  if (!input.discordId || !verifyT || !verifyS) return "Open your /verify link again, then save the wallet.";
  const res = await askBot("POST", "/v1/join", {
        discord_id: input.discordId,
        username: input.name,
        wallet_evm: input.evm,
        wallet_sol: input.sol,
        country: input.country,
        t: verifyT,
        s: verifyS,
  });
  if (!res) return "The bot did not save this account.";
  if (!res.ok) return text(res.body.error) || "The bot did not save this account.";
  if (typeof res.body.is_admin === "boolean") useFloor.getState().setAdmin(res.body.is_admin);
  return null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}