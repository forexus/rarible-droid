import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { NeedLink, Shell, usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import { useGameRun } from "@/lib/floor-api";

export const Route = createFileRoute("/play/r-snooker")({ component: Page });

function prize(skill: number, reds: number) {
  const tier = skill >= 2 ? 100 : skill >= 1 ? 50 : 25;
  if (reds >= 15) return tier * 2;
  if (reds >= 10) return Math.round(tier * 1.5);
  return tier;
}

function Game() {
  useGameRun("R-Snooker");
  const frame = useRef<HTMLIFrameElement>(null);
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const paid = useRef(false);

  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (!data || data.source !== "rarible-droid-game" || data.game !== "r-snooker") return;
      if (data.event === "game_start") paid.current = false;
      if (data.event !== "game_over" || data.win !== true || paid.current || practiceRef.current) return;
      paid.current = true;
      const points = prize(Number(data.skill) || 0, Number(data.reds) || 6);
      const res = useFloor.getState().movePoints("me", points, "R-Snooker", "earn");
      if (!res.ok) {
        paid.current = false;
        if (res.note) toast(res.note);
        return;
      }
      toast(`+${points} R-Snooker`);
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
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Arcade</p>
      <h1 className="mt-1 font-wordmark text-4xl">R-Snooker</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">
        Full 3D snooker on a 12 ft table. Red, colour, repeat. Beat the Droid for 25 to 200 points, depending on the table and the Droid's skill. Two players on one device do not earn points.
      </p>
      <NeedLink>
        <Game />
      </NeedLink>
    </Shell>
  );
}
