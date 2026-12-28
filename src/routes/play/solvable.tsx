import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { SolvableControls } from "@/components/solvable-controls";
import { toast } from "sonner";
import { OpenToAll, Shell, usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import { useGameRun, postGameScore } from "@/lib/floor-api";
import { unsaved } from "@/lib/guest";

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
  // Phones: while a level is played, the game takes the whole screen (no site header or footer)
  // and the control bar sits in its own strip below it, like Dump Guys. Menus return to normal.
  const [playing, setPlaying] = useState(false);
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse) and (max-width: 1023px)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const full = phone && playing;
  useEffect(() => {
    if (!full) return;
    const html = document.documentElement;
    const before = [html.style.overflow, document.body.style.overflow];
    html.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      html.style.overflow = before[0];
      document.body.style.overflow = before[1];
    };
  }, [full]);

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
      if (data.event === "ready") {
        // tell the game this page draws the phone buttons, so it can hide its own
        frameWindow.postMessage({ channel: "solvable-control", command: "site-controls" }, window.location.origin);
        return;
      }
      if (data.event === "mode") {
        frameWindow.postMessage({ channel: "solvable-control", command: "site-controls" }, window.location.origin);
        setPlaying(data.mode === "play");
        return;
      }
      if (data.event === "game_start") {
        paidLevels.current = new Set();
        cleared.current = false;
        return;
      }
      if (practiceRef.current) {
        const score = Math.floor(Number(data.score)) || 0;
        if (data.event === "game_over" && score > 0) unsaved(`Your score of ${score.toLocaleString("en-US")} was not saved.`);
        return;
      }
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
    // The box keeps the game's place in the page while the game itself is lifted to full screen,
    // so nothing jumps when it comes back. The iframe is never moved in the document (that would reload it).
    <div className="mt-4" style={{ height: phone ? "max(420px, calc(100svh - 56px - 88px - 24px - env(safe-area-inset-bottom, 0px)))" : "max(550px, calc(100svh - 160px))" }}>
      <iframe
        ref={frame}
        title="Solvable"
        src="/games/solvable/index.html?embed=1"
        allow="autoplay; fullscreen"
        className={full ? "fixed inset-x-0 top-0 z-50 w-full bg-ink" : "h-full w-full rounded-card border border-line bg-ink"}
        style={full ? { height: "calc(100dvh - 150px - env(safe-area-inset-bottom, 0px))" } : undefined}
      />
      <SolvableControls frame={frame} active={phone && playing} docked={full} />
    </div>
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
      <OpenToAll>
        <Game />
      </OpenToAll>
    </Shell>
  );
}
