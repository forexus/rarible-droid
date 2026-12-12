import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { NeedLink, PauseNote, Shell, usePractice } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { useFloor } from "@/lib/store";
import { useGameRun, postGameScore } from "@/lib/floor-api";

export const Route = createFileRoute("/play/bust-a-bot")({ component: Page });

const STAKE = 10;
const PAY = 100;
const CAP = 600;
const GAME = "rarible-droid-bust-a-bot";
const HOST = "rarible-droid-host";

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Solo</p>
      <h1 className="mt-2 font-wordmark text-4xl">Bust-A-Bot</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">
        Aim, match three, drop the cluster. {STAKE} points a run. Every {PAY} on the board pays 1 point, as soon as a sector clears and again if the run goes on, up to {CAP}.
      </p>
      <PauseNote />
      <NeedLink>
        <Cabinet />
      </NeedLink>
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
  const [shot, setShot] = useState("normal");
  const [charges, setCharges] = useState<number | null>(null);
  const points = useFloor((s) => s.members.find((m) => m.id === "me")?.points ?? 0);

  function tell(command: "start" | "deny") {
    const frame = frameRef.current?.contentWindow;
    if (!frame) return;
    frame.postMessage({ source: HOST, command }, window.location.origin);
  }

  function payout(raw: number, settle: boolean) {
    if (practiceRef.current) return;
    const due = Math.min(CAP, Math.floor(Math.max(0, raw) / PAY));
    const delta = due - banked.current;
    if (settle) {
      awarded.current = true;
      setLive(false);
    }
    if (delta <= 0) {
      if (settle && banked.current === 0 && raw > 0) toast("Run over. No points back.");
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
      const data = event.data as { source?: string; event?: string; score?: number; level?: number; mode?: string; won?: boolean } | null;
      if (!data || data.source !== GAME) return;
      if (typeof data.score === "number") setScore(data.score);
      if (data.event === "request-start") {
        const api = (frameRef.current?.contentWindow as (Window & { BustAMove?: { getState: () => { score: number; status: string } } }) | null)?.BustAMove;
        const prev = api?.getState();
        if (prev && prev.status !== "playing" && !awarded.current) payout(prev.score, true);
        if (practiceRef.current) {
          awarded.current = true;
          banked.current = 0;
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
      if (data.event === "menu") {
        payout(Number(data.score) || 0, true);
        return;
      }
      if (data.event === "gameover") {
        const continuing = data.won === true && data.mode === "arcade" && Number(data.level) < 12;
        payout(Number(data.score) || 0, !continuing);
        if (!continuing && !practiceRef.current) void postGameScore("bust-a-bot", Math.floor(Number(data.score)));
      }
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      const frame = frameRef.current?.contentWindow as (Window & { BustAMove?: { getState: () => { score: number; status: string } } }) | null;
      const state = frame?.BustAMove?.getState();
      if (state && state.status !== "menu" && state.score > 0) payout(state.score, true);
    };
  }, []);

  useEffect(() => {
    const frame = frameRef.current;
    const mq = window.matchMedia("(max-width: 1023px)");
    function send() {
      frameRef.current?.contentWindow?.postMessage({ source: HOST, command: "touch-dock", on: mq.matches }, window.location.origin);
    }
    function read() {
      const api = (frameRef.current?.contentWindow as (Window & { BustABot?: { getState: () => { charges?: number; power?: string } } }) | null)?.BustABot;
      const next = api?.getState();
      if (!next) return;
      if (typeof next.charges === "number") setCharges(next.charges);
      if (next.power) setShot(next.power);
    }
    const timer = window.setInterval(read, 400);
    mq.addEventListener("change", send);
    frame?.addEventListener("load", send);
    send();
    return () => {
      window.clearInterval(timer);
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
        src="/games/bust-a-bot/index.html?embed=1&v=points"
        title="Bust-A-Bot"
        allow="autoplay; fullscreen"
        className="block h-[920px] w-full rounded-card border border-line bg-ink sm:h-[1000px]"
      />
      <div className="play-dock shots" aria-label="Shot controls">
        <button
          type="button"
          className="wide"
          onPointerDown={(e) => {
            e.preventDefault();
            (frameRef.current?.contentWindow as (Window & { BustABot?: { swapBubbles: () => void } }) | null)?.BustABot?.swapBubbles();
          }}
          aria-label={charges == null ? "Swap bubbles" : `Swap bubbles, ${charges} charges`}
        >
          SWAP
          <br />
          {charges ?? "–"}
        </button>
        {(
          [
            ["normal", "GLASS"],
            ["thunder", "BOLT"],
            ["color", "COLOR"],
            ["nova", "NOVA"],
            ["fire", "FLARE"],
            ["water", "TIDE"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={shot === id ? "wide on" : "wide"}
            disabled={id !== "normal" && charges === 0}
            onPointerDown={(e) => {
              e.preventDefault();
              (frameRef.current?.contentWindow as (Window & { BustABot?: { choose: (name: string) => void } }) | null)?.BustABot?.choose(id);
              setShot(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
