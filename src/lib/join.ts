import { askBot } from "./bot-proxy";
import { useFloor } from "./store";
import { proofBody } from "./wallet-proof";

export async function pushJoin(input: { evm: string; sol: string; country: string; name: string; discordId: string }): Promise<{ error: string | null; warning: string }> {
  const { verifyT, verifyS } = useFloor.getState();
  if (!input.discordId || !verifyT || !verifyS) return { error: "Open your /verify link again, then save the wallet.", warning: "" };
  const res = await askBot("POST", "/v1/join", {
        discord_id: input.discordId,
        username: input.name,
        wallet_evm: input.evm,
        wallet_sol: input.sol,
        country: input.country,
        t: verifyT,
        s: verifyS,
        ...proofBody(input.evm, input.sol),
  });
  if (!res) return { error: "The bot did not save this account.", warning: "" };
  if (!res.ok) return { error: text(res.body.error) || "The bot did not save this account.", warning: "" };
  if (typeof res.body.is_admin === "boolean") useFloor.getState().setAdmin(res.body.is_admin);
  return { error: null, warning: text(res.body.warning) };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}