import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { NeedLink, PauseNote, Shell, usePractice } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { useFloor } from "@/lib/store";
import { useGameRun } from "@/lib/floor-api";

export const Route = createFileRoute("/play/r-hunt")({ component: Page });

const STAKE = 10;
const PAY = 250;
const CAP = 80;
const GAME = "r-hunt";
const HOST = "rarible-droid";

type HuntState = { state: string; score?: number; practice?: boolean };

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Original</p>
      <h1 className="mt-2 font-wordmark text-4xl">R-Hunt</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">
        Side-scrolling hunt. Eight pilots, six worlds, thirteen weapons. A campaign costs {STAKE} points. Every {PAY} on the board pays 1 point, up to {CAP}. Arsenal lab and boss lab are free practice.
      </p>
      <PauseNote />
      <NeedLink>
        <Cabinet />
      </NeedLink>
    </Shell>
  );
}

function Cabinet() {
  useGameRun("R-Hunt");
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const awarded = useRef(true);
  const [score, setScore] = useState(0);
  const [live, setLive] = useState(false);
  const points = useFloor((s) => s.members.find((m) => m.id === "me")?.points ?? 0);

  function api() {
    return (frameRef.current?.contentWindow as (Window & { RHuntGame?: { getState: () => HuntState; destroy: () => void } }) | null)?.RHuntGame;
  }

  function tell(command: "start" | "deny") {
    frameRef.current?.contentWindow?.postMessage({ source: HOST, command }, window.location.origin);
  }

  function payout(raw: number, lab = false) {
    if (awarded.current || practiceRef.current || lab) return;
    awarded.current = true;
    setLive(false);
    const earned = Math.min(CAP, Math.floor(Math.max(0, raw) / PAY));
    if (earned <= 0) {
      toast("Run over. No points back.");
      return;
    }
    const res = useFloor.getState().movePoints("me", earned, "R-Hunt", "earn");
    toast(res.ok ? `+${formatPts(earned)} R-Hunt` : res.note || "No points");
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { source?: string; type?: string; score?: number; practice?: boolean } | null;
      if (!data || data.source !== GAME) return;
      if (typeof data.score === "number") setScore(data.score);
      if (data.type === "request-start") {
        const prev = api()?.getState();
        if (prev && prev.state !== "hangar" && prev.state !== "playing" && (prev.score ?? 0) > 0) payout(prev.score ?? 0, !!prev.practice);
        if (practiceRef.current) {
          awarded.current = true;
          setLive(true);
          setScore(0);
          tell("start");
          return;
        }
        const spent = useFloor.getState().movePoints("me", -STAKE, "R-Hunt", "spend");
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
      if (data.type === "gameover" || data.type === "complete" || data.type === "hangar") {
        payout(Number(data.score) || 0, !!data.practice);
      }
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      const state = api()?.getState();
      if (state && state.state !== "hangar" && (state.score ?? 0) > 0) payout(state.score ?? 0, !!state.practice);
      api()?.destroy();
    };
  }, []);

  return (
    <div className="mt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-lg bg-volt px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">
          {live ? "In a run" : `${STAKE} for a campaign`}
        </span>
        <span className="rounded-lg bg-paper px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-ink">
          Board {score.toLocaleString()}
        </span>
        <span className="text-mute">{practice ? "Practice. Points stay put." : `${formatPts(points)} on your account`}</span>
      </div>
      <iframe
        ref={frameRef}
        src="/games/r-hunt/index.html"
        title="R-Hunt"
        allow="autoplay; fullscreen"
        className="block h-[calc(100dvh-7.5rem)] min-h-[680px] w-full rounded-card border border-line bg-ink"
      />
    </div>
  );
}
