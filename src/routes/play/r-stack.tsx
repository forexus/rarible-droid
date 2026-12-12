import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { RStackControls } from "@/components/r-stack-controls";
import { NeedLink, Shell, usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import { useGameRun, postGameScore } from "@/lib/floor-api";

export const Route = createFileRoute("/play/r-stack")({ component: Page });

function Game() {
  useGameRun("R-Stack");
  const frame = useRef<HTMLIFrameElement>(null);
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const run = useRef(0);
  const given = useRef(0);
  const [status, setStatus] = useState({ active: false, paused: false });
  useEffect(() => {
    function credit(data: { run?: unknown; score?: unknown; points?: unknown }) {
      const nextRun = Number(data.run);
      if (Number.isFinite(nextRun) && nextRun !== run.current) {
        run.current = nextRun;
        given.current = 0;
      }
      const fromScore = Math.floor(Number(data.score));
      const stated = Math.floor(Number(data.points));
      const target = Math.min(400, Math.max(0, Number.isFinite(stated) ? stated : Number.isFinite(fromScore) ? Math.floor(fromScore / 100) : 0));
      const delta = target - given.current;
      if (delta <= 0 || practiceRef.current) {
        given.current = Math.max(given.current, target);
        return;
      }
      const res = useFloor.getState().movePoints("me", delta, "R-Stack", "earn");
      if (!res.ok) {
        toast(res.note || "No points");
        return;
      }
      given.current = target;
      toast(`+${delta} R-Stack`);
    }
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.channel === "r-stack-status" && typeof data.active === "boolean" && typeof data.paused === "boolean") setStatus({ active: data.active, paused: data.paused });
      if (data.channel === "r-stack-score" || data.channel === "r-stack-run-end") credit(data);
      if (data.channel === "r-stack-run-end" && !practiceRef.current) void postGameScore("r-stack", Math.floor(Number(data.score)));
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  return <>
    <iframe ref={frame} title="R-Stack circular 3D block arcade" src="/games/r-stack/index.html?embed=1&v=3" allow="autoplay" className="mt-4 w-full rounded-card border border-line bg-ink" style={{ height: "max(550px, calc(100svh - 160px))" }} />
    <RStackControls frame={frame} active={status.active} paused={status.paused} />
  </>;
}
function Page() {
  return <Shell><p className="text-xs font-semibold uppercase tracking-widest text-volt">Rarible Originals</p><h1 className="mt-1 font-wordmark text-4xl">R-Stack</h1><p className="mt-2 max-w-xl text-sm text-mute">Turn the drum, complete the ring, keep the reactor clear. The ring holds 24 blocks. Every 100 score adds 1 point while you play, up to 400 a run. A full ring pays more than a single line.</p><NeedLink><Game /></NeedLink></Shell>;
}