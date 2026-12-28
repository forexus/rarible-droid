import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import gameVersion from "../../../public/games/droid-blackjack/version.json";
import { OpenToAll, PauseNote, Shell } from "@/components/shell";
import { roomSync } from "@/lib/floor-api";
import { isGuest } from "@/lib/guest";
import { useFloor } from "@/lib/store";

export const Route = createFileRoute("/play/blackjack")({ component: Page });

// Droid Blackjack 3D. The game runs in a frame; the cards, the bets and every point are decided by
// the bot server. This page is the messenger between the two: the game asks ("sit", "bet 100",
// "hit"), the page signs the request as the member (roomSync) and hands the server's answer back.
const GAME_SRC = `/games/droid-blackjack/index.html?embed=1&v=${gameVersion.v}`;
const ACTIONS = new Set(["state", "list", "open", "sit", "leave", "rebuy", "bet", "insure", "hit", "stand", "double", "split", "surrender"]);

function Game() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [atTable, setAtTable] = useState(false);
  const [phone, setPhone] = useState(false);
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
      if (data.channel === "droid-blackjack-status") setAtTable(data.show === true);
      // the game asks who is playing, so the table shows the member's name and picture
      if (data.channel === "droid-blackjack-hello") {
        // guests get the practice table inside the game; the tables on the server are for members
        const guest = isGuest();
        const me = useFloor.getState().members.find((m) => m.id === "me");
        const avatar = me?.avatarUrl && me.avatarUrl.startsWith("https://") ? me.avatarUrl : "";
        frameWindow.postMessage({ channel: "droid-blackjack-member", name: guest ? "" : (me?.name ?? ""), avatar, rooms: !guest }, window.location.origin);
      }
      // a request for a server-run table. Only known actions and plain values are passed on; the
      // server checks everything again, this just keeps junk off the wire.
      if (data.channel === "droid-blackjack-room" && typeof data.id === "number" && typeof data.action === "string" && ACTIONS.has(data.action)) {
        const body = data.body && typeof data.body === "object" ? (data.body as Record<string, unknown>) : {};
        const input: Record<string, unknown> = { game: "blackjack", action: data.action };
        if (body.table === "solo") input.table = "solo";
        if (typeof body.code === "string" && /^[A-Za-z0-9]{1,8}$/.test(body.code)) input.code = body.code.toUpperCase();
        if (typeof body.amount === "number" && Number.isSafeInteger(body.amount)) input.amount = body.amount;
        if (typeof body.yes === "boolean") input.yes = body.yes;
        if (body.mode === "chips") input.mode = "chips";
        if (body.bots === true) input.bots = true;
        const id = data.id;
        void roomSync(input).then(
          (view) => frameWindow.postMessage({ channel: "droid-blackjack-room-view", id, view }, window.location.origin),
          () => frameWindow.postMessage({ channel: "droid-blackjack-room-view", id, view: { ok: false, error: "The table did not answer. Try again." } }, window.location.origin),
        );
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  // Invite links hand their table code to the game: #p=CODE is a table on the server.
  useEffect(() => {
    const hash = window.location.hash;
    if (/^#p=[A-Za-z0-9]{6}$/.test(hash) && frame.current) frame.current.src = GAME_SRC + hash;
  }, []);

  return (
    // The box keeps the game's place in the page; on phones the game is lifted to full screen while at the table.
    <div className="mt-4" style={{ height: phone ? "max(460px, calc(100svh - 56px - 88px - 24px - env(safe-area-inset-bottom, 0px)))" : "max(560px, calc(100svh - 160px))" }}>
      <iframe
        ref={frame}
        title="Droid Blackjack 3D table"
        src={GAME_SRC}
        allow="autoplay; fullscreen; clipboard-write"
        className={full ? "fixed inset-0 z-50 w-full bg-ink" : "h-full w-full rounded-card border border-line bg-ink"}
        style={full ? { height: "100dvh" } : undefined}
      />
    </div>
  );
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Blackjack pays 3 to 2 · five seats</p>
      <h1 className="mt-1 font-wordmark text-4xl">Blackjack</h1>
      <p className="mt-2 max-w-2xl text-sm text-mute">
        Play the dealer with free chips and earn 50 points for every round you win, or open a table for friends: with play chips, or for Discord points with a 10,000-point buy-in. Hit, stand, double, split, insurance and surrender.
      </p>
      <PauseNote />
      <OpenToAll>
        <Game />
      </OpenToAll>
    </Shell>
  );
}
