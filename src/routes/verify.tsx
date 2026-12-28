import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Panel } from "@/components/bits";
import { DISCORD_SERVER, JoinDiscord, Shell, useReady } from "@/components/shell";
import { pullAccount, redeemWalletHandoff } from "@/lib/floor-api";
import { useFloor } from "@/lib/store";

export const Route = createFileRoute("/verify")({ component: VerifyPage });

const APP = "discord://discord.com/channels/722374645528920105";

function VerifyPage() {
  const navigate = useNavigate();
  const linkDiscord = useFloor((s) => s.linkDiscord);
  const ready = useReady();
  const [waiting, setWaiting] = useState(true);

  useEffect(() => {
    if (!ready) return;
    const q = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const handoff = fragment.get("h") ?? "";
    if (handoff) {
      // Opened from a wallet app: swap the one-time code for the login, then carry on as usual.
      window.history.replaceState(window.history.state, "", "/verify");
      void redeemWalletHandoff(handoff).then((login) => {
        if (!login) {
          setWaiting(false);
          return;
        }
        const next = new URLSearchParams({ d: login.d, u: login.u, t: login.t, s: login.s });
        for (const key of ["wallet", "back"]) {
          const value = fragment.get(key);
          if (value) next.set(key, value);
        }
        finish(next);
      });
      return;
    }
    if (fragment.has("d")) {
      for (const key of ["d", "u", "t", "s", "wallet", "back"]) {
        const value = fragment.get(key);
        if (value !== null) q.set(key, value);
      }
    }
    finish(q);

    function finish(q: URLSearchParams) {
      const id = q.get("d") ?? "";
      if (!/^\d{15,22}$/.test(id)) {
        setWaiting(false);
        return;
      }
      const name = (q.get("u") || "collector").replace(/\s+/g, " ").trim().slice(0, 32) || "collector";
      const wallet = q.get("wallet") ?? "";
      // Remove verification credentials from the address bar before any API call.
      window.history.replaceState(window.history.state, "", "/verify");
      linkDiscord(id, name, false, null, q.get("t") ?? "", q.get("s") ?? "");
      void pullAccount().then((account) => {
        if (wallet) {
          const back = q.get("back") === "profile" ? "/profile" : "/onboarding";
          void navigate({ to: back, search: { wallet }, replace: true });
          return;
        }
        if (account?.onboarded) {
          void navigate({ to: "/play", replace: true });
          return;
        }
        const state = useFloor.getState();
        const me = state.members.find((member) => member.id === "me");
        if (state.onboarded && (me?.walletEvm || me?.walletSol) && me.country) {
          void navigate({ to: "/play", replace: true });
          return;
        }
        void navigate({ to: "/onboarding", replace: true });
      });
    }
  }, [ready, linkDiscord, navigate]);

  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Discord</p>
      <h1 className="mt-2 font-wordmark text-4xl">{waiting ? "Your link" : "Start verification"}</h1>
      {waiting ? (
        <p className="mt-3 text-sm text-mute">Opening your seat…</p>
      ) : (
        <Panel className="mt-6 max-w-lg space-y-3">
          <p className="text-sm">Open the Rarible server, type <b>/verify</b> in any channel, then come back with the private link the bot sends.</p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-mute">
            <li>Join the Rarible Discord server (already in it? Continue to Discord).</li>
            <li>Type /verify. The reply is only visible to you.</li>
            <li>Open that link in this browser and connect your wallet. That is how your scores are saved, how you earn points, and how you get Discord roles and enter raffles. The games are open to everyone.</li>
          </ol>
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            <a href={APP} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-volt px-4 text-sm font-semibold text-ink">
              Continue to Discord
            </a>
            <JoinDiscord />
            <a href={DISCORD_SERVER} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-4 text-sm font-semibold">
              Open Discord in browser
            </a>
            <a href="https://discord.com/download" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-4 text-sm font-semibold">
              Download Discord
            </a>
          </div>
        </Panel>
      )}
    </Shell>
  );
}
