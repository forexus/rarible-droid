import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { RarimanControls } from "@/components/rariman-controls";
import { NeedLink, PauseNote, Shell, usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import { useGameRun, postGameScore } from "@/lib/floor-api";

export const Route = createFileRoute("/play/rariman")({ component: Page });

/** Points: 1 per 100 score, at most 400 a run. Paid out in steps of 20 or less to match the bot's point guard. */
const RUN_CAP = 400;
const STEP = 20;

function Game() {
  useGameRun("Rariman");
  const frame = useRef<HTMLIFrameElement>(null);
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const run = useRef(0);
  const given = useRef(0);
  const [status, setStatus] = useState({ active: false, paused: false, camera: "arcade" });

  useEffect(() => {
    function credit(data: { run?: unknown; score?: unknown; points?: unknown }) {
      const nextRun = Number(data.run);
      if (Number.isFinite(nextRun) && nextRun !== run.current) {
        run.current = nextRun;
        given.current = 0;
      }
      const fromScore = Math.floor(Number(data.score) / 100);
      const stated = Math.floor(Number(data.points));
      const target = Math.min(RUN_CAP, Math.max(0, Number.isFinite(stated) ? stated : Number.isFinite(fromScore) ? fromScore : 0));
      if (target <= given.current || practiceRef.current) {
        given.current = Math.max(given.current, target);
        return;
      }
      let paid = 0;
      while (given.current < target) {
        const delta = Math.min(STEP, target - given.current);
        const res = useFloor.getState().movePoints("me", delta, "Rariman", "earn");
        if (!res.ok) {
          if (res.note) toast(res.note);
          break;
        }
        given.current += delta;
        paid += delta;
      }
      if (paid > 0) toast(`+${paid} Rariman`);
    }
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.channel === "rariman-status" && typeof data.active === "boolean" && typeof data.paused === "boolean") {
        setStatus({ active: data.active, paused: data.paused, camera: typeof data.camera === "string" ? data.camera : "arcade" });
      }
      if (data.channel === "rariman-score" || data.channel === "rariman-run-end") credit(data);
      if (data.channel === "rariman-run-end" && data.reason === "over" && !practiceRef.current) void postGameScore("rariman", Math.floor(Number(data.score)));
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  return (
    <>
      <iframe
        ref={frame}
        title="Rariman 3D maze chase"
        src="/games/rariman/index.html?embed=1&v=2"
        allow="autoplay; gamepad"
        className="mt-4 w-full rounded-card border border-line bg-ink"
        style={{ height: "max(560px, calc(100svh - 160px))" }}
      />
      <RarimanControls frame={frame} active={status.active} paused={status.paused} camera={status.camera} />
    </>
  );
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Rarible Originals</p>
      <h1 className="mt-1 font-wordmark text-4xl">Rariman</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">
        A 3D maze chase. Collect every data bit, grab a volt core to knock the rogue bots offline, and hop over trouble. Every 100 score adds 1 point while you play, up to 400 a run.
      </p>
      <PauseNote />
      <NeedLink>
        <Game />
      </NeedLink>
    </Shell>
  );
}
