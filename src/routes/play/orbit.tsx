import { createFileRoute } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/bits";
import { NeedLink, PauseNote, Shell, usePractice } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import type { OrbitHandle, OrbitHud, Weapon } from "@/lib/orbit";
import { useFloor } from "@/lib/store";
import { useGameRun } from "@/lib/floor-api";

export const Route = createFileRoute("/play/orbit")({ component: Page });

const STAKE = 10;
const BEST_KEY = "orbit-rush-best";
const EMPTY: OrbitHud = { phase: "idle", score: 0, lives: 3, wave: 1, weapon: "bolt", shield: false };

const WEAPON: Record<Weapon, string> = { bolt: "Bolt", spread: "Spread", lance: "Lance", burst: "Burst" };

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Solo</p>
      <h1 className="mt-2 font-wordmark text-4xl">Orbit Rush</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">Spin the yellow ship. Break the rocks before they break you. Grab a weapon when one drifts by.</p>
      <PauseNote />
      <NeedLink>
        <Field />
      </NeedLink>
    </Shell>
  );
}

function Field() {
  useGameRun("Orbit Rush");
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<OrbitHandle | null>(null);
  const hudRef = useRef<OrbitHud>(EMPTY);
  const paid = useRef(false);
  const [hud, setHud] = useState<OrbitHud>(EMPTY);
  const [ready, setReady] = useState(false);
  const [best, setBest] = useState(0);
  const points = useFloor((s) => s.members.find((m) => m.id === "me")?.points ?? 0);

  useEffect(() => {
    setBest(Number(localStorage.getItem(BEST_KEY) || 0));
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let handle: OrbitHandle | null = null;
    let dead = false;
    void import("@/lib/orbit").then(({ mountOrbit }) => {
      if (dead || !canvasRef.current) return;
      handle = mountOrbit(canvasRef.current, (next) => {
        hudRef.current = next;
        setHud(next);
      });
      gameRef.current = handle;
      setReady(true);
    });
    return () => {
      dead = true;
      const last = hudRef.current;
      if (!paid.current && !practiceRef.current && last.score > 0 && (last.phase === "run" || last.phase === "dead")) {
        paid.current = true;
        useFloor.getState().movePoints("me", last.score, "Orbit Rush", "earn");
      }
      handle?.dispose();
      gameRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (hud.phase !== "dead" || paid.current) return;
    paid.current = true;
    if (!practice && hud.score > 0) {
      const earned = useFloor.getState().movePoints("me", hud.score, "Orbit Rush", "earn");
      if (!earned.ok && earned.note) toast(earned.note);
    }
    setBest((prev) => {
      const next = Math.max(prev, hud.score);
      localStorage.setItem(BEST_KEY, String(next));
      return next;
    });
  }, [hud, practice]);

  function play() {
    if (!gameRef.current || hud.phase === "run") return;
    if (!practice) {
      const spent = useFloor.getState().movePoints("me", -STAKE, "Orbit Rush", "spend");
      if (!spent.ok) {
        toast(spent.note || "Not enough points");
        return;
      }
    }
    paid.current = false;
    gameRef.current.start();
  }

  const hold = (code: string) => (e: PointerEvent) => {
    e.preventDefault();
    gameRef.current?.hold(code);
  };
  const release = (code: string) => () => gameRef.current?.release(code);

  return (
    <div className="relative mt-4 h-[min(68dvh,640px)] overflow-hidden rounded-card border border-line bg-ink touch-none sm:h-[min(72vh,720px)]">
      <canvas ref={canvasRef} className="block h-full w-full" />
      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-2">
        <span className="rounded-lg bg-paper px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">Wave {hud.wave}</span>
        <span className="rounded-lg bg-paper px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">Lives {hud.lives}</span>
        <span className="rounded-lg bg-volt px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">{WEAPON[hud.weapon]}{hud.shield ? " · Shield" : ""}</span>
        <span className="rounded-lg bg-paper px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">Bank {formatPts(hud.score)}</span>
      </div>
      {hud.phase !== "run" ? (
        <div className="absolute left-3 top-20 w-[min(22rem,calc(100%-1.5rem))] rounded-card bg-paper p-4 text-ink shadow-xl sm:top-1/2 sm:-translate-y-1/2">
          <p className="font-wordmark text-3xl">{hud.phase === "dead" ? "Hull lost" : "Orbit Rush"}</p>
          <p className="mt-2 text-sm leading-relaxed">
            {hud.phase === "dead"
              ? `${formatPts(hud.score)} banked. Wave ${hud.wave}.`
              : `${formatPts(STAKE)} to launch. Rocks pay 1. A clear wave pays 5. A saucer pays 8.`}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-mute">A turns left, D turns right, W thrusts, S brakes, space fires. Pickups: 3 spread, L lance, B burst, R rapid, O shield.</p>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-mute">Best {best}{practice ? " · practice" : ""}</p>
          <Button className="mt-4 w-full" onClick={play} disabled={!ready || (!practice && points < STAKE)}>
            {hud.phase === "dead" ? "Launch again" : "Launch"} · {formatPts(STAKE)}
          </Button>
        </div>
      ) : null}
      <div className="absolute bottom-3 left-3 flex gap-2">
        <Pad label="Turn left" onPointerDown={hold("KeyA")} onPointerUp={release("KeyA")} onPointerLeave={release("KeyA")}>
          <ChevronLeft />
        </Pad>
        <Pad label="Thrust" onPointerDown={hold("KeyW")} onPointerUp={release("KeyW")} onPointerLeave={release("KeyW")}>
          <ChevronUp />
        </Pad>
        <Pad label="Turn right" onPointerDown={hold("KeyD")} onPointerUp={release("KeyD")} onPointerLeave={release("KeyD")}>
          <ChevronRight />
        </Pad>
      </div>
      <button
        type="button"
        className="absolute bottom-3 right-3 grid h-14 min-w-20 place-items-center rounded-lg bg-volt px-4 text-sm font-extrabold text-ink"
        onPointerDown={hold("Space")}
        onPointerUp={release("Space")}
        onPointerLeave={release("Space")}
      >
        Fire
      </button>
    </div>
  );
}

function Pad({ label, children, onPointerDown, onPointerUp, onPointerLeave }: { label: string; children: ReactNode; onPointerDown: (e: PointerEvent) => void; onPointerUp: () => void; onPointerLeave: () => void }) {
  return (
    <button type="button" aria-label={label} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerLeave={onPointerLeave} className="grid h-12 w-12 place-items-center rounded-lg bg-volt text-ink">
      {children}
    </button>
  );
}
