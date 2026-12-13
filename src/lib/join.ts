import { askBot } from "./bot-proxy";
import { useFloor } from "./store";
import { proofBody } from "./wallet-proof";

export async function pushJoin(input: { evm: string; sol: string; country: string; name: string; discordId: string }): Promise<{ error: string | null; warning: string; welcome: number }> {
  const { verifyT, verifyS } = useFloor.getState();
  if (!input.discordId || !verifyT || !verifyS) return { error: "Open your /verify link again, then save the wallet.", warning: "", welcome: 0 };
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
  if (!res) return { error: "The bot did not save this account.", warning: "", welcome: 0 };
  if (!res.ok) return { error: text(res.body.error) || "The bot did not save this account.", warning: "", welcome: 0 };
  if (typeof res.body.is_admin === "boolean") useFloor.getState().setAdmin(res.body.is_admin);
  const welcome = Number(res.body.welcome);
  return { error: null, warning: text(res.body.warning), welcome: Number.isFinite(welcome) && welcome > 0 ? welcome : 0 };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}