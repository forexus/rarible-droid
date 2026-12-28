import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { OpenToAll, Shell, usePractice } from "@/components/shell";
import { PinballControls } from "@/components/pinball-controls";
import { useFloor } from "@/lib/store";
import { useGameRun, postGameScore } from "@/lib/floor-api";
import { unsaved } from "@/lib/guest";

export const Route = createFileRoute("/play/pinball")({ component: Page });

const STEP = 10;
const PER_TEN_MILLION = 10;
const CAP = 500; // the most one game pays, like the per-run caps of the other games

function Game() {
  useGameRun("Pinball");
  const frame = useRef<HTMLIFrameElement>(null);
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const run = useRef(0);
  const given = useRef(0);

  useEffect(() => {
    function credit(data: { run?: unknown; score?: unknown }) {
      const nextRun = Number(data.run);
      if (Number.isFinite(nextRun) && nextRun !== run.current) {
        run.current = nextRun;
        given.current = 0;
      }
      const score = Math.floor(Number(data.score));
      const target = Number.isFinite(score) ? Math.min(CAP, Math.floor(score / 10_000_000) * PER_TEN_MILLION) : 0;
      if (target <= given.current || practiceRef.current) {
        given.current = Math.max(given.current, target);
        return;
      }
      let paid = 0;
      while (given.current < target) {
        const delta = Math.min(STEP, target - given.current);
        const res = useFloor.getState().movePoints("me", delta, "Pinball", "earn");
        if (!res.ok) {
          if (res.note) toast(res.note);
          break;
        }
        given.current += delta;
        paid += delta;
      }
      if (paid > 0) toast(`+${paid} Pinball`);
    }
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.channel === "pinball-run-end") {
        credit(data);
        const score = Math.floor(Number(data.score)) || 0;
        if (!practiceRef.current) void postGameScore("pinball", score);
        else if (score > 0) unsaved(`Your score of ${score.toLocaleString("en-US")} was not saved.`);
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  return (
    <>
      <iframe
        ref={frame}
        title="Rarible Droid Pinball"
        src="/games/pinball/index.html?embed=1&v=3d2"
        allow="autoplay; fullscreen"
        className="mt-4 w-full rounded-card border border-line bg-ink"
        style={{ height: "max(720px, calc(100svh - 140px))" }}
      />
      <PinballControls frame={frame} />
    </>
  );
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Arcade</p>
      <h1 className="mt-1 font-wordmark text-4xl">Pinball</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">
        A black-and-yellow Rarible table. Six drops, multiballs, and the Grand Mint. Every 10,000,000 score pays 10 points when the game ends, up to 500 points a game.
      </p>
      <OpenToAll>
        <Game />
      </OpenToAll>
    </Shell>
  );
}
