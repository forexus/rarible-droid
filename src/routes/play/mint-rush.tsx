import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { NeedLink, PauseNote, Shell, usePractice } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { useFloor } from "@/lib/store";
import { useGameRun } from "@/lib/floor-api";

export const Route = createFileRoute("/play/mint-rush")({ component: Page });

const STAKE = 10;
const PAY = 50;
const CAP = 80;
const GAME = "rarible-droid-mint-rush-plus";
const HOST = "rarible-droid-host";

type RushState = { score: number; status: string; level: number };

function Page() {
  return <Navigate to="/play" />;
}

function Cabinet() {
  useGameRun("Mint Rush+");
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const awarded = useRef(true);
  const [score, setScore] = useState(0);
  const [live, setLive] = useState(false);
  const points = useFloor((s) => s.members.find((m) => m.id === "me")?.points ?? 0);

  function api() {
    return (frameRef.current?.contentWindow as (Window & { MintRushPlus?: { getState: () => RushState; destroy: () => void } }) | null)?.MintRushPlus;
  }

  function tell(command: "start" | "deny") {
    frameRef.current?.contentWindow?.postMessage({ source: HOST, command }, window.location.origin);
  }

  function payout(raw: number) {
    if (awarded.current || practiceRef.current) return;
    awarded.current = true;
    setLive(false);
    const earned = Math.min(CAP, Math.floor(Math.max(0, raw) / PAY));
    if (earned <= 0) {
      toast("Run over. No points back.");
      return;
    }
    const res = useFloor.getState().movePoints("me", earned, "Mint Rush+", "earn");
    toast(res.ok ? `+${formatPts(earned)} Mint Rush+` : res.note || "No points");
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { source?: string; event?: string; score?: number; level?: number; won?: boolean } | null;
      if (!data || data.source !== GAME) return;
      if (typeof data.score === "number") setScore(data.score);
      if (data.event === "request-start") {
        const prev = api()?.getState();
        if (prev && prev.status !== "playing" && prev.score > 0) payout(prev.score);
        if (practiceRef.current) {
          awarded.current = true;
          setLive(true);
          setScore(0);
          tell("start");
          return;
        }
        const spent = useFloor.getState().movePoints("me", -STAKE, "Mint Rush+", "spend");
        if (!spent.ok) {
          tell("deny");
          toast(spent.note || "Not enough points");
          return;
        }
        awarded.current = false;
        setLive(true);
        setScore(0);
        tell("start");
        return;
      }
      if (data.event === "gameover") {
        const finished = !data.won || Number(data.level) >= 6;
        if (finished) payout(Number(data.score) || 0);
      }
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      const state = api()?.getState();
      if (state && state.status !== "menu" && state.score > 0) payout(state.score);
      api()?.destroy();
    };
  }, []);

  useEffect(() => {
    const frame = frameRef.current;
    const mq = window.matchMedia("(max-width: 1023px)");
    function send() {
      frameRef.current?.contentWindow?.postMessage({ source: HOST, command: "touch-dock", on: mq.matches }, window.location.origin);
    }
    mq.addEventListener("change", send);
    frame?.addEventListener("load", send);
    send();
    return () => {
      mq.removeEventListener("change", send);
      frame?.removeEventListener("load", send);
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
      <iframe
        ref={frameRef}
        src="/games/mint-rush-plus/index.html?embed=1"
        title="Mint Rush+"
        allow="autoplay; fullscreen"
        className="block h-[1560px] w-full rounded-card border border-line bg-ink sm:h-[1280px]"
      />
      <div className="play-dock" aria-label="Hop controls">
        {(
          [
            ["left", "←"],
            ["up", "↑"],
            ["down", "↓"],
            ["right", "→"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="mark"
            aria-label={`Hop ${id}`}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.classList.add("on");
              const api = (frameRef.current?.contentWindow as (Window & { MintRushPlus?: { hold: (dir: string) => void } }) | null)?.MintRushPlus;
              api?.hold(id);
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already ended */ }
            }}
            onPointerUp={(e) => {
              e.currentTarget.classList.remove("on");
              (frameRef.current?.contentWindow as (Window & { MintRushPlus?: { release: (dir: string) => void } }) | null)?.MintRushPlus?.release(id);
            }}
            onPointerCancel={(e) => {
              e.currentTarget.classList.remove("on");
              (frameRef.current?.contentWindow as (Window & { MintRushPlus?: { release: (dir: string) => void } }) | null)?.MintRushPlus?.release(id);
            }}
            onLostPointerCapture={(e) => {
              e.currentTarget.classList.remove("on");
              (frameRef.current?.contentWindow as (Window & { MintRushPlus?: { release: (dir: string) => void } }) | null)?.MintRushPlus?.release(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
