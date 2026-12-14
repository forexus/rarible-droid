import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import gameVersion from "../../../public/games/curling-legends/version.json";
import { NeedLink, PauseNote, Shell, usePractice } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { useFloor } from "@/lib/store";
import { useGameRun, postGameScore } from "@/lib/floor-api";

export const Route = createFileRoute("/play/curling")({ component: Page });

// A match against the Droid pays WIN for a win and LOSS for a loss or a draw, once, when the last
// stone has been thrown. A match given up early pays nothing, and a loss pays only after a real
// match (MIN_LOSS_MS), so a match thrown away in a hurry is not worth anything.
const WIN = 200;
const LOSS = 50;
const MIN_LOSS_MS = 3 * 60 * 1000;
const GAME = "rarible-droid-curling";
const HOST = "rarible-droid-host";
// The fingerprint changes with every build of the game, so browsers never keep showing an old copy.
const GAME_SRC = `/games/curling-legends/index.html?embed=1&v=${gameVersion.v}`;

type RunStatus = { mode: "menu" | "run" | "pause" | "over"; playing: boolean };

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Rarible Originals</p>
      <h1 className="mt-2 font-wordmark text-4xl">Curling Legends</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">
        3D arcade curling on a lane of mirror ice among the stars. Slide granite down the ice, curl it round the guards and sweep it to the button. Outscore the Droid over the ends: {WIN} points for a win, {LOSS} for a finished match you lose. Free to play. Your Legend score goes on the all-time leaderboard.
      </p>
      <PauseNote />
      <NeedLink>
        <Cabinet />
      </NeedLink>
    </Shell>
  );
}

function Cabinet() {
  useGameRun("Curling Legends");
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const paid = useRef(true);
  const startedAt = useRef(0);
  const [score, setScore] = useState(0);
  const [live, setLive] = useState(false);
  // Phones: while a match is on, the game takes the whole screen (no site header or footer). Its own
  // buttons are part of the game, so nothing else is drawn round it.
  const [status, setStatus] = useState<RunStatus>({ mode: "menu", playing: false });
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse) and (max-width: 1023px)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const full = phone && (status.mode === "run" || status.mode === "pause");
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
  const points = useFloor((s) => s.members.find((m) => m.id === "me")?.points ?? 0);

  function tell(command: "start" | "deny") {
    frameRef.current?.contentWindow?.postMessage({ source: HOST, command }, window.location.origin);
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { source?: string; event?: string; score?: number; won?: boolean; draw?: boolean; finished?: boolean; mode?: string; playing?: boolean } | null;
      if (!data || data.source !== GAME) return;
      if (typeof data.score === "number" && data.event !== "status") setScore(Math.max(0, Math.floor(data.score)));
      if (data.event === "status") {
        setStatus({ mode: data.mode === "run" || data.mode === "pause" || data.mode === "over" ? data.mode : "menu", playing: data.playing === true });
        return;
      }
      if (data.event === "request-start") {
        // free to play: the match starts at once; a paused member plays for practice
        paid.current = practiceRef.current;
        startedAt.current = Date.now();
        setLive(true);
        setScore(0);
        tell("start");
        return;
      }
      // The game reports "gameover" once a match: after the last stone, or when the match is ended from the pause menu.
      if (data.event === "gameover") {
        setLive(false);
        if (paid.current) return;
        paid.current = true;
        if (data.finished !== true) {
          toast("Match ended early. No points.");
          return;
        }
        const total = Math.max(0, Math.floor(Number(data.score) || 0));
        if (total > 0) void postGameScore("curling-legends", total);
        const won = data.won === true;
        if (!won && Date.now() - startedAt.current < MIN_LOSS_MS) {
          toast("A quick loss pays nothing. Matches of 3 minutes or more pay 50 points, even when the Droid wins.");
          return;
        }
        const amount = won ? WIN : LOSS;
        const res = useFloor.getState().movePoints("me", amount, "Curling Legends", "earn");
        if (!res.ok) {
          if (res.note) toast(res.note);
          return;
        }
        toast(won ? `+${formatPts(amount)} Curling Legends · you beat the Droid` : `+${formatPts(amount)} Curling Legends · good match`);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="mt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-lg bg-volt px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">{live ? "In a match" : "Free to play"}</span>
        <span className="rounded-lg bg-paper px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">Legend score {score.toLocaleString()}</span>
        <span className="text-mute">{practice ? "Practice. Points stay put." : `${formatPts(points)} on your account`}</span>
      </div>
      {/* The box keeps the game's place in the page while the game itself is lifted to full screen. */}
      <div style={{ height: phone ? "max(460px, calc(100svh - 56px - 88px - 70px - env(safe-area-inset-bottom, 0px)))" : "max(640px, calc(100svh - 210px))" }}>
        <iframe
          ref={frameRef}
          src={GAME_SRC}
          title="Curling Legends"
          allow="autoplay; fullscreen"
          className={full ? "fixed inset-0 z-50 w-full bg-ink" : "block h-full w-full rounded-card border border-line bg-ink"}
          style={full ? { height: "100dvh" } : undefined}
        />
      </div>
    </div>
  );
}
