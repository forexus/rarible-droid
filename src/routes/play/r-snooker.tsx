import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { OpenToAll, Shell, usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import { useGameRun } from "@/lib/floor-api";
import { unsaved } from "@/lib/guest";

export const Route = createFileRoute("/play/r-snooker")({ component: Page });

// Against the Droid: a win pays WIN when the game ends, a loss LOSS when the Droid wins the game. A loss pays only after a real
// game (MIN_LOSS_MS), so a game thrown in the first shots pays nothing. Two players on one device earn nothing.
const WIN = 200;
const LOSS = 50;
const MIN_LOSS_MS = 3 * 60 * 1000;

function Game() {
  useGameRun("R-Snooker");
  const frame = useRef<HTMLIFrameElement>(null);
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const paid = useRef(false);
  const startedAt = useRef(0);

  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (!data || data.source !== "rarible-droid-game" || data.game !== "r-snooker") return;
      if (data.event === "game_start") {
        paid.current = false;
        startedAt.current = Date.now();
      }
      if (data.event !== "game_over" || data.mode !== "ai" || paid.current) return;
      if (practiceRef.current) {
        paid.current = true;
        unsaved("This game earned no points.");
        return;
      }
      paid.current = true;
      // Only a finished game pays: the player beat the Droid, or the Droid (player 2) won the game.
      // Leaving or starting over mid-game sends no game_over, so it pays nothing.
      const won = data.win === true && data.winner === 0;
      const lost = data.win !== true && data.winner === 1;
      if (!won && !lost) {
        paid.current = false;
        return;
      }
      if (lost && (!startedAt.current || Date.now() - startedAt.current < MIN_LOSS_MS)) {
        toast("A quick loss pays nothing. Games of 3 minutes or more pay 50 points, even when the Droid wins.");
        return;
      }
      const points = won ? WIN : LOSS;
      const res = useFloor.getState().movePoints("me", points, "R-Snooker", "earn");
      if (!res.ok) {
        paid.current = false;
        if (res.note) toast(res.note);
        return;
      }
      toast(won ? `+${points} ${"R-Snooker"} · you beat the Droid` : `+${points} ${"R-Snooker"} · good game`);
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  return (
    <iframe
      ref={frame}
      title="R-Snooker"
      src="/games/r-snooker/index.html?embed=1&v=aim"
      allow="autoplay; fullscreen"
      className="mt-4 w-full rounded-card border border-line bg-ink"
      style={{ height: "max(550px, calc(100svh - 160px))" }}
    />
  );
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Relaxation</p>
      <h1 className="mt-1 font-wordmark text-4xl">R-Snooker</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">
        Full 3D snooker on a 12 ft table. Red, colour, repeat. Beat the Droid for 200 points. Lose a frame of 3 minutes or more and you still get 50. Two players on one device do not earn points.
      </p>
      <OpenToAll>
        <Game />
      </OpenToAll>
    </Shell>
  );
}
