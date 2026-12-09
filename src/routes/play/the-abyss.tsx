import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AbyssControls } from "@/components/abyss-controls";
import { NeedLink, PauseNote, Shell, usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import { useGameRun } from "@/lib/floor-api";

export const Route = createFileRoute("/play/the-abyss")({ component: Page });

/** Points: 1 per 100 score, at most 400 a match. Paid in steps of 20 or less, the size the Discord bot accepts. */
const RUN_CAP = 400;
const STEP = 20;

function Game() {
  useGameRun("The Abyss");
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
        const res = useFloor.getState().movePoints("me", delta, "The Abyss", "earn");
        if (!res.ok) {
          if (res.note) toast(res.note);
          break;
        }
        given.current += delta;
        paid += delta;
      }
      if (paid > 0) toast(`+${paid} The Abyss`);
    }
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.channel === "the-abyss-status" && typeof data.active === "boolean" && typeof data.paused === "boolean") setStatus({ active: data.active, paused: data.paused });
      if (data.channel === "the-abyss-score" || data.channel === "the-abyss-run-end") credit(data);
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  return (
    <>
      <iframe
        ref={frame}
        title="The Abyss cyberpunk prison football"
        src="/games/the-abyss/index.html?embed=1&v=1"
        allow="autoplay; gamepad"
        className="mt-4 w-full rounded-card border border-line bg-ink"
        style={{ height: "max(560px, calc(100svh - 160px))" }}
      />
      <AbyssControls frame={frame} active={status.active} paused={status.paused} />
    </>
  );
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Rarible Originals</p>
      <h1 className="mt-1 font-wordmark text-4xl">The Abyss</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">
        Cyberpunk prison football. Manage an eight-man crew from the Cell Block League to the GeoSphere: weapons are legal, the cage is live and the inmates throw things. Every 100 score adds 1 point while you play, up to 400 a match.
      </p>
      <PauseNote />
      <NeedLink>
        <Game />
      </NeedLink>
    </Shell>
  );
}
