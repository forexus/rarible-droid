import { HexMatchPresentation } from "@/components/hex-match-presentation";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { NeedLink, PauseNote, Shell } from "@/components/shell";
import { askBot } from "@/lib/bot-proxy";
import { useFloor } from "@/lib/store";

export const Route = createFileRoute("/play/hex-match")({ component: Page });
function Game() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(980);
  useEffect(() => {
    let active = true;
    async function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      const message = event.data;
      if (message?.channel === "hex-match-size" && typeof message.height === "number") {
        setHeight(Math.min(1800, Math.max(720, Math.ceil(message.height))));
        return;
      }
      if (message?.channel !== "hex-match" || typeof message.id !== "string") return;
      const store = useFloor.getState();
      const me = store.members.find(m => m.id === "me");
      if (!me || !store.verifyT || !store.verifyS) {
        event.source?.postMessage({ channel: "hex-match-response", id: message.id, response: { ok: false, error: "Open your Discord /verify link again." } }, { targetOrigin: event.origin });
        return;
      }
      const res = await askBot("POST", "/v1/games/hex-match", {
        discord_id: me.discordId, username: me.name, t: store.verifyT, s: store.verifyS,
        action: message.action, payload: message.payload, version: message.version, action_id: message.actionId,
      });
      if (!active) return;
      if (res?.body.ok && typeof res.body.points === "number") {
        // Reflect the authoritative balance without generating another /points call.
        const after = useFloor.getState().members.find(m => m.id === "me");
        const reward = Number(res.body.reward) || 0;
        useFloor.getState().applyAccount({ points: Number(res.body.points), weekly: typeof res.body.weekly_points === "number" ? res.body.weekly_points : (after?.weekly || 0) + reward });
      }
      frame.current?.contentWindow?.postMessage({ channel: "hex-match-response", id: message.id, response: res?.body ?? { ok: false, error: "The game server did not answer. Please retry." } }, event.origin);
    }
    window.addEventListener("message", onMessage);
    return () => { active = false; window.removeEventListener("message", onMessage); };
  }, []);
  return <iframe ref={frame} src="/games/hex-match/index.html?display_speed=20261026" title="Hex & Match Halloween arcade" allow="autoplay" scrolling="no" className="mt-4 w-full overflow-hidden rounded-card border border-line bg-ink" style={{ height }} />;
}
function Page() { return <Shell><HexMatchPresentation /><p className="text-xs font-semibold uppercase tracking-widest text-volt">Halloween arcade</p><h1 className="mt-1 font-wordmark text-4xl">Hex & Match</h1><p className="mt-2 text-sm text-mute">Match haunted crystals. Chain spectacular spells. Clear levels to earn points. Free to play.</p><PauseNote /><NeedLink><Game /></NeedLink></Shell>; }
