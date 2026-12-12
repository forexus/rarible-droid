import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { NeedLink, Shell, usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import { useGameRun, postGameScore } from "@/lib/floor-api";

export const Route = createFileRoute("/play/solvable")({ component: Page });

const LEVEL = 10;
const BONUS = 5;
const CLEAR = 25;

function Game() {
  useGameRun("Solvable");
  const frame = useRef<HTMLIFrameElement>(null);
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const paidLevels = useRef(new Set<number>());
  const cleared = useRef(false);

  useEffect(() => {
    function award(points: number, undo: () => void) {
      const res = useFloor.getState().movePoints("me", points, "Solvable", "earn");
      if (!res.ok) {
        undo();
        if (res.note) toast(res.note);
        return;
      }
      toast(`+${points} Solvable`);
    }
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (!data || data.source !== "rarible-droid-game" || data.game !== "solvable") return;
      if (data.event === "game_start") {
        paidLevels.current = new Set();
        cleared.current = false;
        return;
      }
      if (practiceRef.current) return;
      if (data.event === "level_complete") {
        if (data.bonus === true) {
          award(BONUS, () => undefined);
          return;
        }
        const level = Number(data.level);
        if (!Number.isInteger(level) || level < 1 || level > 15 || paidLevels.current.has(level)) return;
        paidLevels.current.add(level);
        award(LEVEL, () => paidLevels.current.delete(level));
        return;
      }
      if (data.event === "game_over") void postGameScore("solvable", Math.floor(Number(data.score)));
      if (data.event === "game_over" && data.win === true && !cleared.current) {
        cleared.current = true;
        award(CLEAR, () => {
          cleared.current = false;
        });
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  return (
    <iframe
      ref={frame}
      title="Solvable"
      src="/games/solvable/index.html?embed=1"
      allow="autoplay; fullscreen"
      className="mt-4 w-full rounded-card border border-line bg-ink"
      style={{ height: "max(550px, calc(100svh - 160px))" }}
    />
  );
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Rarible Originals</p>
      <h1 className="mt-1 font-wordmark text-4xl">Solvable</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">
        Gravity follows the face you are on. Roll the floating blocks, find every key and reach the exit. 10 points a level, 5 for a bonus round, and 25 more for clearing all 15.
      </p>
      <NeedLink>
        <Game />
      </NeedLink>
    </Shell>
  );
}
