import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import gameVersion from "../../../public/games/droid-holdem/version.json";
import { NeedLink, Shell } from "@/components/shell";
import { useFloor } from "@/lib/store";

export const Route = createFileRoute("/play/droid-holdem")({ component: Page });

// TEST TABLE. Droid Hold'em 3D is not listed on the Play page and uses play chips only: nothing here
// moves Rarible Droid points. The old tables stay as they are until this one is approved.
const GAME_SRC = `/games/droid-holdem/index.html?embed=1&v=${gameVersion.v}`;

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
      if (data.channel === "droid-holdem-status") setAtTable(data.show === true);
      // the game asks who is playing, so the table shows the member's name and picture
      if (data.channel === "droid-holdem-hello") {
        const me = useFloor.getState().members.find((m) => m.id === "me");
        const avatar = me?.avatarUrl && me.avatarUrl.startsWith("https://") ? me.avatarUrl : "";
        frameWindow.postMessage({ channel: "droid-holdem-member", name: me?.name ?? "", avatar }, window.location.origin);
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  // An invite link (/play/droid-holdem#r=RCODE) hands its table code to the game.
  useEffect(() => {
    const hash = window.location.hash;
    if (/^#r=[A-Za-z0-9]{2,12}$/.test(hash) && frame.current) frame.current.src = GAME_SRC + hash;
  }, []);

  return (
    // The box keeps the game's place in the page; on phones the game is lifted to full screen while at the table.
    <div className="mt-4" style={{ height: phone ? "max(460px, calc(100svh - 56px - 88px - 24px - env(safe-area-inset-bottom, 0px)))" : "max(560px, calc(100svh - 160px))" }}>
      <iframe
        ref={frame}
        title="Droid Hold'em 3D poker table"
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
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Rarible Originals · Test table</p>
      <h1 className="mt-1 font-wordmark text-4xl">Droid Hold'em 3D</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">
        No-limit Texas Hold'em at an eight-seat 3D table. Play the house droids or open a table for friends. This is a test: it uses play chips, not your points.
      </p>
      <NeedLink>
        <Game />
      </NeedLink>
    </Shell>
  );
}
