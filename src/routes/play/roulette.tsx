import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import gameVersion from "../../../public/games/droid-roulette/version.json";
import { OpenToAll, PauseNote, Shell } from "@/components/shell";
import { roomSync } from "@/lib/floor-api";
import { isGuest } from "@/lib/guest";
import { useFloor, useMe } from "@/lib/store";

export const Route = createFileRoute("/play/roulette")({ component: Page });

// Droid Roulette 3D. The game runs in a frame; the one shared wheel, every number it lands on and
// every point paid are decided by the bot server. This page is the messenger between the two: the
// game asks ("put a chip on 17", "take it back"), the page signs the request as the member
// (roomSync) and hands the server's answer back.
const GAME_SRC = `/games/droid-roulette/index.html?embed=1&v=${gameVersion.v}`;
const ACTIONS = new Set(["state", "here", "away", "bet", "unbet", "clear", "repeat"]);
const CHIP = 100; // the only chip at this table; the server refuses anything else

function Game() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [atTable, setAtTable] = useState(false);
  const seated = useRef(false);
  const [phone, setPhone] = useState(false);
  const points = useMe()?.points ?? 0;
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse) and (max-width: 1023px)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const full = phone && atTable;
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
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.channel === "droid-roulette-status") {
        seated.current = data.show === true;
        setAtTable(seated.current);
      }
      // the game asks who is playing and what they hold
      if (data.channel === "droid-roulette-hello") {
        const guest = isGuest(); // guests get the practice wheel inside the game
        const me = useFloor.getState().members.find((m) => m.id === "me");
        frameWindow.postMessage({ channel: "droid-roulette-member", name: guest ? "" : (me?.name ?? ""), points: me?.points ?? 0, rooms: !guest }, window.location.origin);
      }
      // a request for the wheel. Only known actions and well-formed spots are passed on, and the chip
      // is always 100; the server checks everything again, this just keeps junk off the wire.
      if (data.channel === "droid-roulette-room" && typeof data.id === "number" && typeof data.action === "string" && ACTIONS.has(data.action)) {
        const body = data.body && typeof data.body === "object" ? (data.body as Record<string, unknown>) : {};
        const input: Record<string, unknown> = { game: "roulette", action: data.action };
        if (data.action === "bet" || data.action === "unbet") {
          if (typeof body.spot !== "string" || !/^[a-z0-9-]{1,10}$/.test(body.spot)) return;
          input.spot = body.spot;
          if (data.action === "bet") input.amount = CHIP;
        }
        const id = data.id;
        void roomSync(input).then(
          (view) => frameWindow.postMessage({ channel: "droid-roulette-room-view", id, view }, window.location.origin),
          () => frameWindow.postMessage({ channel: "droid-roulette-room-view", id, view: { ok: false, error: "The table did not answer. Try again." } }, window.location.origin),
        );
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  // the balance shown at the table follows the member's points
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ channel: "droid-roulette-points", points }, window.location.origin);
  }, [points]);

  // Leaving the page or hiding the tab while seated tells the wheel, so chips that have not been spun
  // yet go back to the member (the server does the same on its own after a few silent seconds).
  useEffect(() => {
    const tell = (here: boolean) => {
      if (seated.current) void roomSync({ game: "roulette", action: here ? "here" : "away" });
    };
    const onHide = () => tell(document.visibilityState !== "hidden");
    const onLeave = () => tell(false);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
      tell(false);
    };
  }, []);

  return (
    // The box keeps the game's place in the page; on phones the game is lifted to full screen while at the table.
    <div className="mt-4" style={{ height: phone ? "max(460px, calc(100svh - 56px - 88px - 24px - env(safe-area-inset-bottom, 0px)))" : "max(560px, calc(100svh - 160px))" }}>
      <iframe
        ref={frame}
        title="Droid Roulette 3D table"
        src={GAME_SRC}
        allow="autoplay; fullscreen"
        className={full ? "fixed inset-0 z-50 w-full bg-ink" : "h-full w-full rounded-card border border-line bg-ink"}
        style={full ? { height: "100dvh" } : undefined}
      />
    </div>
  );
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">European wheel · single zero · every chip is 100 points</p>
      <h1 className="mt-1 font-wordmark text-4xl">Roulette</h1>
      <p className="mt-2 max-w-2xl text-sm text-mute">
        One wheel for everyone at the table. Put 100-point chips on numbers, lines, corners or the outside bets, then watch the ball land. Yellow is red. Winnings count toward the daily limit of 20,000 points from games.
      </p>
      <PauseNote />
      <OpenToAll>
        <Game />
      </OpenToAll>
    </Shell>
  );
}
