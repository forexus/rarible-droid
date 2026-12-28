import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BustControls } from "@/components/bust-controls";
import { OpenToAll, PauseNote, Shell, usePractice } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { useFloor } from "@/lib/store";
import { useGameRun, postGameScore } from "@/lib/floor-api";
import { unsaved } from "@/lib/guest";

export const Route = createFileRoute("/play/bust-a-bot")({ component: Page });

const STAKE = 10;
const PAY = 100;
const CAP = 600;
const GAME = "rarible-droid-bust-a-bot";
const HOST = "rarible-droid-host";
// The number changes with every release of the game, so browsers never keep showing an old copy.
const GAME_SRC = "/games/bust-a-bot/index.html?embed=1&v=3d-2";

type BustState = { score: number; status: string; level: number };
type RunStatus = { mode: "menu" | "run" | "pause" | "over"; playing: boolean; power: string; charges: number };

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Solo</p>
      <h1 className="mt-2 font-wordmark text-4xl">Bust-A-Bot</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">
        Aim the cannon, match three crystal balls, drop the cluster. Thirty sectors in five zones, each with less time than the last. Every run starts at sector 1 with three lives. {STAKE} points a run. Every {PAY} on the board pays 1 point, as soon as a sector clears, up to {CAP}.
      </p>
      <PauseNote />
      <OpenToAll>
        <Cabinet />
      </OpenToAll>
    </Shell>
  );
}

function Cabinet() {
  useGameRun("Bust-A-Bot");
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const awarded = useRef(true);
  const banked = useRef(0);
  const [score, setScore] = useState(0);
  const [live, setLive] = useState(false);
  // What the game reports. Phones: during a run the game takes the whole screen (no site header or
  // footer) and the control bar sits in its own strip below it, like Dump Guys.
  const [status, setStatus] = useState<RunStatus>({ mode: "menu", playing: false, power: "none", charges: 0 });
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse) and (max-width: 1023px)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const full = phone && (status.mode === "run" || status.mode === "pause");
  const buttons = full && status.mode === "run";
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

  function api() {
    return (frameRef.current?.contentWindow as (Window & { BustABot?: { getState: () => BustState; destroy: () => void } }) | null)?.BustABot;
  }

  function tell(command: "start" | "deny" | "site-controls") {
    frameRef.current?.contentWindow?.postMessage({ source: HOST, command }, window.location.origin);
  }

  /* Points for the score so far. A cleared sector pays right away; "settle" closes the run. */
  function payout(raw: number, settle: boolean) {
    if (awarded.current || practiceRef.current) return;
    const due = Math.min(CAP, Math.floor(Math.max(0, raw) / PAY));
    const delta = due - banked.current;
    if (settle) {
      awarded.current = true;
      setLive(false);
    }
    if (delta <= 0) {
      if (settle && banked.current === 0) toast("Run over. No points back.");
      return;
    }
    banked.current = due;
    const res = useFloor.getState().movePoints("me", delta, "Bust-A-Bot", "earn");
    toast(res.ok ? `+${formatPts(delta)} Bust-A-Bot` : res.note || "No points");
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { source?: string; event?: string; score?: number; level?: number; won?: boolean; mode?: string; playing?: boolean; power?: string; charges?: number } | null;
      if (!data || data.source !== GAME) return;
      if (typeof data.score === "number" && data.event !== "status") setScore(data.score);
      if (data.event === "ready" || data.event === "status") {
        // tell the game this page draws the phone buttons, so it does not draw its own
        tell("site-controls");
        if (data.event === "status")
          setStatus({ mode: data.mode === "run" || data.mode === "pause" || data.mode === "over" ? data.mode : "menu", playing: data.playing === true, power: typeof data.power === "string" ? data.power : "none", charges: Number(data.charges) || 0 });
        return;
      }
      if (data.event === "request-start") {
        if (practiceRef.current) {
          awarded.current = true;
          setLive(true);
          setScore(0);
          tell("start");
          return;
        }
        const spent = useFloor.getState().movePoints("me", -STAKE, "Bust-A-Bot", "spend");
        if (!spent.ok) {
          tell("deny");
          toast(spent.note || "Not enough points");
          return;
        }
        awarded.current = false;
        banked.current = 0;
        setLive(true);
        setScore(0);
        tell("start");
        return;
      }
      if (data.event === "levelclear") {
        payout(Number(data.score) || 0, false);
        return;
      }
      // The game reports "gameover" once per run: out of lives, ended from the pause menu, or all 30 sectors cleared.
      if (data.event === "gameover") {
        const total = Math.max(0, Math.floor(Number(data.score) || 0));
        if (practiceRef.current) {
          if (total > 0) unsaved(`Your score of ${total.toLocaleString("en-US")} was not saved.`);
        } else if (!awarded.current) void postGameScore("bust-a-bot", total);
        payout(total, true);
      }
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      const state = api()?.getState();
      if (state && (state.status === "playing" || state.status === "paused") && state.score > 0) payout(state.score, true);
      api()?.destroy();
    };
  }, []);

  return (
    <div className="mt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-lg bg-volt px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">
          {live ? "In a run" : `${STAKE} to play`}
        </span>
        <span className="rounded-lg bg-paper px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">
          Board {score.toLocaleString()}
        </span>
        <span className="text-mute">{practice ? "Practice. Points stay put." : `${formatPts(points)} on your account`}</span>
      </div>
      {/* The box keeps the game's place in the page while the game itself is lifted to full screen. */}
      <div style={{ height: phone ? "max(460px, calc(100svh - 56px - 88px - 70px - env(safe-area-inset-bottom, 0px)))" : "max(640px, calc(100svh - 210px))" }}>
        <iframe
          ref={frameRef}
          src={GAME_SRC}
          title="Bust-A-Bot"
          allow="autoplay; fullscreen"
          className={full ? "fixed inset-x-0 top-0 z-50 w-full bg-ink" : "block h-full w-full rounded-card border border-line bg-ink"}
          style={full ? { height: buttons ? "calc(100dvh - 150px - env(safe-area-inset-bottom, 0px))" : "100dvh" } : undefined}
        />
      </div>
      <BustControls frame={frameRef} active={phone && status.mode === "run"} docked={full} power={status.power} charges={status.charges} />
    </div>
  );
}
