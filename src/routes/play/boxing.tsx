import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import gameVersion from "../../../public/games/rarible-boxing-stars/version.json";
import { OpenToAll, PauseNote, Shell, usePractice } from "@/components/shell";
import { gameHidden, loadGameBoard, postGameScore, startRun, useGameRun } from "@/lib/floor-api";
import { unsaved } from "@/lib/guest";
import { useMe } from "@/lib/store";

export const Route = createFileRoute("/play/boxing")({
  beforeLoad: () => {
    if (gameHidden("rarible-boxing-stars")) throw redirect({ to: "/play" });
  },
  component: Page,
});

// Boxing pays no Discord Points. The score of an arcade run goes to the global leaderboard when the run
// ends; tournaments, quick fights and training are for fun.
const GAME = "rarible-droid-boxing";
const HOST = "rarible-droid-host";
// The fingerprint changes with every build of the game, so browsers never keep showing an old copy.
const GAME_SRC = `/games/rarible-boxing-stars/index.html?embed=1&v=${gameVersion.v}`;

type RunStatus = { mode: "menu" | "run" | "pause" | "over"; playing: boolean };
type GameMessage = { source?: string; event?: string; score?: number; wins?: number; ranked?: boolean; finished?: boolean; mode?: string; playing?: boolean } | null;

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Rarible Originals</p>
      <h1 className="mt-1 font-wordmark text-3xl sm:mt-2 sm:text-4xl">Rarible Boxing Stars</h1>
      {/* On a phone the game starts right under its name; its own menu says the rest. */}
      <p className="mt-1 hidden max-w-xl text-sm text-mute sm:block">
        Forty fighters, five arenas and a special attack for every one of them. Climb the arcade ladder to the title, win a tournament of sixteen or pick any fight you like. Your best arcade run goes on the global leaderboard. Free to play.
      </p>
      <PauseNote />
      <OpenToAll>
        <Cabinet />
      </OpenToAll>
    </Shell>
  );
}

function Cabinet() {
  useGameRun("Rarible Boxing Stars");
  const practice = usePractice();
  const me = useMe();
  const latest = useRef({ practice, id: me?.discordId ?? "" });
  latest.current = { practice, id: me?.discordId ?? "" };
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const counted = useRef(true);
  // Phones: during a fight the game takes the whole screen (no site header or footer). Its own buttons
  // are part of the game, so nothing else is drawn round it.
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

  useEffect(() => {
    function tell(message: Record<string, unknown>) {
      frameRef.current?.contentWindow?.postMessage({ source: HOST, ...message }, window.location.origin);
    }
    async function sendBoard() {
      const res = await loadGameBoard("rarible-boxing-stars");
      tell({ command: "board", note: res.ok ? "" : res.note, rows: res.rows.map((r) => ({ name: r.username, best: r.best, me: r.discord_id === latest.current.id })) });
    }
    async function finish(data: NonNullable<GameMessage>) {
      if (counted.current) return;
      counted.current = true;
      if (data.finished !== true || data.ranked !== true) return;
      const score = Number(data.score);
      if (!Number.isSafeInteger(score) || score <= 0) return;
      if (latest.current.practice) {
        unsaved("This run is not on the leaderboard.");
        return;
      }
      const res = await postGameScore("rarible-boxing-stars", score);
      const points = score.toLocaleString("en-US");
      toast(!res.ok ? "This run could not be saved to the leaderboard." : res.newBest ? `New best on the global leaderboard: ${points}` : `Run saved: ${points}. Your best still stands.`);
      if (res.ok) void sendBoard();
    }
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as GameMessage;
      if (!data || data.source !== GAME) return;
      if (data.event === "status") {
        setStatus({ mode: data.mode === "run" || data.mode === "pause" || data.mode === "over" ? data.mode : "menu", playing: data.playing === true });
      } else if (data.event === "request-start") {
        counted.current = false;
        void startRun("Rarible Boxing Stars");
        tell({ command: "start" });
      } else if (data.event === "board-request") {
        void sendBoard();
      } else if (data.event === "gameover") {
        void finish(data);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="mt-3 sm:mt-4">
      <div className="mb-3 hidden flex-wrap items-center gap-2 text-sm sm:flex">
        <span className="rounded-lg bg-volt px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">{status.playing ? "In the ring" : "Free to play"}</span>
        <span className="text-mute">{practice ? "Practice. Runs stay off the leaderboard." : "The best arcade run leads the board."}</span>
      </div>
      {/* The box keeps the game's place in the page while the game itself is lifted to full screen. */}
      <div style={{ height: phone ? "max(540px, calc(100svh - 56px - 76px - 100px - env(safe-area-inset-bottom, 0px)))" : "max(640px, calc(100svh - 210px))" }}>
        <iframe
          ref={frameRef}
          src={GAME_SRC}
          title="Rarible Boxing Stars"
          allow="autoplay; fullscreen; vibrate"
          className={full ? "fixed inset-0 z-50 w-full bg-ink" : "block h-full w-full rounded-card border border-line bg-ink"}
          style={full ? { height: "100dvh" } : undefined}
        />
      </div>
    </div>
  );
}
