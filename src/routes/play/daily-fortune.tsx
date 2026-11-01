import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { NeedLink, PauseNote, Shell } from "@/components/shell";
import { askBot } from "@/lib/bot-proxy";
import { useFloor } from "@/lib/store";
import { DailyFortuneControls } from "@/components/daily-fortune-controls";
export const Route = createFileRoute("/play/daily-fortune")({ component: Page });
function Game() {
 const frame = useRef<HTMLIFrameElement>(null);
 const [controls, setControls] = useState({ enabled: false, label: "CHECKING ELIGIBILITY…" });
 useEffect(() => {
  let alive = true;
  async function receive(event: MessageEvent) {
   if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
   const data = event.data;
   if (data?.channel === "daily-fortune-status" && typeof data.enabled === "boolean" && typeof data.button === "string") {
    setControls({ enabled: data.enabled || data.phase === "error", label: data.button.slice(0, 100) });return;
   }
   if (data?.channel !== "daily-fortune" || typeof data.id !== "string" || !["state", "spin"].includes(data.action)) return;
   const store = useFloor.getState(), me = store.members.find(m => m.id === "me");
   const send = (response: unknown) => { if (alive) frame.current?.contentWindow?.postMessage({ channel: "daily-fortune-response", id: data.id, response }, location.origin); };
   if (!me || !store.verifyT || !store.verifyS) { send({ ok: false, error: "Open your Discord /verify link again." });return; }
   const reply = await askBot("POST", "/v1/games/daily-fortune", { discord_id: me.discordId, username: me.name, t: store.verifyT, s: store.verifyS, action: data.action, ...(data.action === "spin" ? { request_id: data.requestId } : {}) });
   if (!alive) return;
   const body = reply?.body;
   if (body && typeof body.points === "number") store.applyAccount({ points: body.points, weekly: typeof body.weekly_points === "number" ? body.weekly_points : me.weekly });
   send(body ?? { ok: false, error: "The server could not confirm your spin. Please reconnect." });
  }
  window.addEventListener("message", receive);
  return () => { alive = false; window.removeEventListener("message", receive); };
 }, []);
 return <><iframe ref={frame} title="Daily Fortune 36-prize wheel" src="/games/daily-fortune/index.html?embed=1" allow="autoplay" className="mt-4 w-full rounded-card border border-line bg-ink" style={{ height: "max(650px, calc(100svh - 160px))" }} /><DailyFortuneControls enabled={controls.enabled} label={controls.label} onSpin={() => frame.current?.contentWindow?.postMessage({ channel: "daily-fortune-control", command: "spin" }, location.origin)} /></>;
}
function Page() { return <Shell><p className="text-xs font-semibold uppercase tracking-widest text-volt">daily quests</p><h1 className="mt-1 font-wordmark text-4xl">Daily Fortune</h1><p className="mt-2 text-sm text-mute">One free spin every 24 hours. 36 equally likely Discord Point prizes, including one 10,000-point grand prize.</p><PauseNote /><NeedLink><Game /></NeedLink></Shell>; }
