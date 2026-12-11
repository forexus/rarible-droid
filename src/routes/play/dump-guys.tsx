import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { DumpGuysControls } from "@/components/dump-guys-controls";
import { toast } from "sonner";
import gameVersion from "../../../public/games/dump-guys/version.json";
import { NeedLink, Shell, usePractice } from "@/components/shell";
import { useFloor } from "@/lib/store";
import { dumpGuysRoomSet, dumpGuysRooms, useGameRun } from "@/lib/floor-api";

export const Route = createFileRoute("/play/dump-guys")({ component: Page });

// The version changes with every build of the game, so browsers never keep showing an old copy.
const GAME_SRC = `/games/dump-guys/index.html?embed=1&v=${gameVersion.v}`;
const RUN_CAP = 100; // a solo show
const RUN_CAP_ONLINE = 1000; // winning a show against other members
const STEP = 20;
const STEP_ONLINE = 100;

function Game() {
  useGameRun("Dump Guys");
  const frame = useRef<HTMLIFrameElement>(null);
  const practice = usePractice();
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const run = useRef(0);
  // what the game reports: whether a round is running, whether it is paused, the special's name
  const [status, setStatus] = useState({ active: false, paused: false, special: "SLAM" });
  // Phones: the control bar sits above the footer, so the game is sized to the space above it,
  // and scrolled into view when a round starts, so the bean is never hidden behind the buttons.
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse) and (max-width: 1023px)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!phone || !status.active || !frame.current) return;
    const top = frame.current.getBoundingClientRect().top + window.scrollY - 64;
    if (Math.abs(window.scrollY - top) > 8) window.scrollTo({ top, behavior: "smooth" });
  }, [phone, status.active]);
  const given = useRef(0);

  useEffect(() => {
    function credit(data: { run?: unknown; points?: unknown; online?: unknown }) {
      const online = data.online === true;
      const cap = online ? RUN_CAP_ONLINE : RUN_CAP;
      const step = online ? STEP_ONLINE : STEP;
      const nextRun = Number(data.run);
      if (Number.isFinite(nextRun) && nextRun !== run.current) {
        run.current = nextRun;
        given.current = 0;
      }
      const stated = Math.floor(Number(data.points));
      const target = Math.min(cap, Math.max(0, Number.isFinite(stated) ? stated : 0));
      if (target <= given.current || practiceRef.current) {
        given.current = Math.max(given.current, target);
        return;
      }
      let paid = 0;
      while (given.current < target) {
        const delta = Math.min(step, target - given.current);
        const res = useFloor.getState().movePoints("me", delta, "Dump Guys", "earn");
        if (!res.ok) {
          if (res.note) toast(res.note);
          break;
        }
        given.current += delta;
        paid += delta;
      }
      if (paid > 0) toast(`+${paid} Dump Guys`);
    }
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.channel === "dump-guys-run-end") credit(data);
      if (data.channel === "dump-guys-status") {
        // tell the game this page draws the phone buttons, so it can hide its own
        frameWindow.postMessage({ channel: "dump-guys-control", command: "site-controls" }, window.location.origin);
        setStatus({ active: data.active === true, paused: data.paused === true, special: typeof data.special === "string" ? data.special.slice(0, 8) : "SLAM" });
      }
      // Open rooms: the game asks for the list, and a host announces or withdraws their own room.
      if (data.channel === "dump-guys-rooms-list") {
        void dumpGuysRooms().then((rooms) => frameWindow.postMessage({ channel: "dump-guys-rooms", rooms: rooms ?? [], failed: rooms === null }, window.location.origin));
      }
      if (data.channel === "dump-guys-room-set") {
        const code = typeof data.code === "string" ? data.code.toUpperCase() : "";
        const players = Math.max(1, Math.min(30, Math.floor(Number(data.players)) || 1));
        if (/^[A-Z0-9]{3,8}$/.test(code)) {
          const open = data.open === true;
          // tell the host when the room could not be listed (for example an expired verify link)
          void dumpGuysRoomSet(code, players, open).then((ok) => { if (open) frameWindow.postMessage({ channel: "dump-guys-room-listed", ok }, window.location.origin); });
        }
      }
      // The game asks who is playing, so its online lobby can show the member's name and picture.
      if (data.channel === "dump-guys-hello") {
        const me = useFloor.getState().members.find((m) => m.id === "me");
        const avatar = me?.avatarUrl && me.avatarUrl.startsWith("https://") ? me.avatarUrl : "";
        frameWindow.postMessage({ channel: "dump-guys-member", name: me?.name ?? "", avatar }, window.location.origin);
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  // An invite link (/play/dump-guys#r=ROOMCODE) hands its room code to the game, so friends join the same lobby.
  useEffect(() => {
    const hash = window.location.hash;
    if (/^#r=[A-Za-z0-9]{2,12}$/.test(hash) && frame.current) frame.current.src = GAME_SRC + hash;
  }, []);

  return (
    <>
    <iframe
      ref={frame}
      title="Dump Guys 3D knockout party game"
      src={GAME_SRC}
      allow="autoplay; fullscreen; gamepad"
      className="mt-4 w-full rounded-card border border-line bg-ink"
      style={{ height: phone ? "max(380px, calc(100svh - 64px - 88px - 168px - env(safe-area-inset-bottom, 0px)))" : "max(550px, calc(100svh - 160px))" }}
    />
    <DumpGuysControls frame={frame} active={status.active} paused={status.paused} special={status.special} />
    </>
  );
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Rarible Originals</p>
      <h1 className="mt-1 font-wordmark text-4xl">Dump Guys</h1>
      <p className="mt-2 max-w-xl text-sm text-mute">
        Twenty beans. Five knockout rounds across floating islands. One crown. Play solo or online with friends. Win a solo show for 100 points, or an online show for 1,000.
      </p>
      <NeedLink>
        <Game />
      </NeedLink>
    </Shell>
  );
}
