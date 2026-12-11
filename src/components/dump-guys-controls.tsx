import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";

type Command = "jump" | "dive" | "grab" | "special";

/**
 * Phone controls for Dump Guys, drawn in the WEBSITE document so they sit above its fixed mobile
 * nav, like the other games. Hidden on mouse/keyboard devices and whenever no round is running.
 *
 * Left: a move pad. Press anywhere on it and slide; the direction comes from where the finger is
 * relative to the pad's centre, so diagonals work. Its corners turn the camera. Right: actions.
 */
export function DumpGuysControls({ frame, active, paused, special, docked = false }: { frame: RefObject<HTMLIFrameElement | null>; active: boolean; paused: boolean; special: string; docked?: boolean }) {
  const [mounted, setMounted] = useState(false);
  const [dir, setDir] = useState({ x: 0, y: 0 });
  const [held, setHeld] = useState<Record<string, boolean>>({});
  const padRef = useRef<HTMLDivElement>(null);
  const padPointer = useRef<number | null>(null);
  useEffect(() => {
    setMounted(true);
  }, []);
  const send = (msg: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ channel: "dump-guys-control", ...msg }, window.location.origin);
  const visible = mounted && active && !paused;
  // let go of everything when the bar hides (round over, pause, leaving the page)
  useEffect(() => {
    if (!visible) {
      send({ command: "release" });
      setDir({ x: 0, y: 0 });
      setHeld({});
      padPointer.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  useEffect(
    () => () => send({ command: "release" }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  if (!visible) return null;

  const buzz = () => {
    try {
      navigator.vibrate?.(8);
    } catch {
      /* not supported */
    }
  };
  const movePad = (e: PointerEvent<HTMLDivElement>) => {
    const r = padRef.current?.getBoundingClientRect();
    if (!r) return;
    let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2.4);
    let y = -(e.clientY - (r.top + r.height / 2)) / (r.height / 2.4);
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    if (m < 0.22) x = y = 0;   // resting thumb in the middle: stand still
    setDir({ x, y });
    send({ command: "move", x, y });
  };
  const releasePad = () => {
    padPointer.current = null;
    setDir({ x: 0, y: 0 });
    send({ command: "move", x: 0, y: 0 });
  };
  const hold = (command: Command) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      buzz();
      setHeld((h) => ({ ...h, [command]: true }));
      send({ command, pressed: true });
    },
    onPointerUp: () => {
      setHeld((h) => ({ ...h, [command]: false }));
      send({ command, pressed: false });
    },
    onPointerCancel: () => {
      setHeld((h) => ({ ...h, [command]: false }));
      send({ command, pressed: false });
    },
  });
  const turn = (d: -1 | 1) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      send({ command: "turn", dir: d });
    },
    onPointerUp: () => send({ command: "turn", dir: 0 }),
    onPointerCancel: () => send({ command: "turn", dir: 0 }),
  });
  const lit = (on: boolean) => (on ? " on" : "");

  return createPortal(
    <>
      <link rel="stylesheet" href="/games/dump-guys/platform-controls.css?v=2" />
      <div className={"dg-platform-controls" + (docked ? " dg-docked" : "")} role="group" aria-label="Dump Guys touch controls">
        <div
          ref={padRef}
          className="dg-pad"
          aria-label="Move: press and slide"
          onPointerDown={(e) => {
            e.preventDefault();
            padPointer.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            movePad(e);
          }}
          onPointerMove={(e) => {
            if (padPointer.current === e.pointerId) movePad(e);
          }}
          onPointerUp={releasePad}
          onPointerCancel={releasePad}
        >
          <button type="button" className="dg-turn" style={{ gridArea: "tl" }} aria-label="Turn camera left" {...turn(-1)}>
            ⟲
          </button>
          <span className={"dg-arrow" + lit(dir.y > 0.35)} style={{ gridArea: "up" }}>▲</span>
          <button type="button" className="dg-turn" style={{ gridArea: "tr" }} aria-label="Turn camera right" {...turn(1)}>
            ⟳
          </button>
          <span className={"dg-arrow" + lit(dir.x < -0.35)} style={{ gridArea: "left" }}>◀</span>
          <span className="dg-hub" style={{ gridArea: "mid" }} />
          <span className={"dg-arrow" + lit(dir.x > 0.35)} style={{ gridArea: "right" }}>▶</span>
          <span className={"dg-arrow" + lit(dir.y < -0.35)} style={{ gridArea: "down" }}>▼</span>
        </div>
        <div className="dg-actions">
          <button type="button" className={"dg-grab" + lit(!!held.grab)} aria-label="Grab (hold)" {...hold("grab")}>
            <span>GRAB</span>
          </button>
          <button type="button" className={"dg-special" + lit(!!held.special)} aria-label={`Special move: ${special}`} {...hold("special")}>
            <span>{special || "SLAM"}</span>
          </button>
          <button type="button" className={"dg-dive" + lit(!!held.dive)} aria-label="Dive" {...hold("dive")}>
            <span>DIVE</span>
          </button>
          <button type="button" className={"dg-jump" + lit(!!held.jump)} aria-label="Jump" {...hold("jump")}>
            <span>JUMP</span>
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
