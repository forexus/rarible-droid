import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";

/** Touch controls rendered in the WEBSITE document so they sit above its fixed mobile nav. Hidden on mouse/keyboard devices. */
export function AbyssControls({ frame, active, paused }: { frame: RefObject<HTMLIFrameElement | null>; active: boolean; paused: boolean }) {
  const [mounted, setMounted] = useState(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const stickRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  useEffect(() => {
    setMounted(true);
  }, []);
  const send = (msg: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ channel: "the-abyss-control", ...msg }, window.location.origin);
  useEffect(
    () => () => {
      send({ command: "move", x: 0, z: 0 });
      send({ command: "sprint", pressed: false });
      send({ command: "shoot", pressed: false });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  if (!mounted || !active || paused) return null;

  const moveStick = (e: PointerEvent<HTMLDivElement>) => {
    const r = stickRef.current?.getBoundingClientRect();
    if (!r) return;
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dz = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const m = Math.hypot(dx, dz);
    if (m > 1) {
      dx /= m;
      dz /= m;
    }
    setKnob({ x: dx * 36, y: dz * 36 });
    send({ command: "move", x: Math.abs(dx) > 0.18 ? dx : 0, z: Math.abs(dz) > 0.18 ? dz : 0 });
  };
  const releaseStick = () => {
    pointer.current = null;
    setKnob({ x: 0, y: 0 });
    send({ command: "move", x: 0, z: 0 });
  };
  const tap = (command: "pass" | "jump" | "brawl") => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      send({ command, pressed: true });
    },
  });
  /** held buttons: sprint, and shoot (hold to charge a ring or Eye shot) */
  const hold = (command: "sprint" | "shoot") => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      send({ command, pressed: true });
    },
    onPointerUp: () => send({ command, pressed: false }),
    onPointerCancel: () => send({ command, pressed: false }),
  });

  return createPortal(
    <>
      <link rel="stylesheet" href="/games/the-abyss/platform-controls.css?v=1" />
      <div className="ab-platform-controls" role="group" aria-label="The Abyss touch controls">
        <div
          ref={stickRef}
          className="ab-stick"
          aria-label="Move"
          onPointerDown={(e) => {
            e.preventDefault();
            pointer.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            moveStick(e);
          }}
          onPointerMove={(e) => {
            if (pointer.current === e.pointerId) moveStick(e);
          }}
          onPointerUp={releaseStick}
          onPointerCancel={releaseStick}
        >
          <i style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
        </div>
        <div className="ab-buttons">
          <button type="button" className="ab-brawl" aria-label="Weapon or grapple" {...tap("brawl")}>
            <b>WEAPON</b>
            <span>GRAB</span>
          </button>
          <button type="button" className="ab-jump" aria-label="Jump" {...tap("jump")}>
            <b>JUMP</b>
          </button>
          <button type="button" className="ab-sprint" aria-label="Sprint (hold)" {...hold("sprint")}>
            <b>SPRINT</b>
          </button>
          <button type="button" className="ab-pass" aria-label="Pass, tap twice for a one-two" {...tap("pass")}>
            <b>PASS</b>
            <span>SWITCH</span>
          </button>
          <button type="button" className="ab-shoot" aria-label="Shoot (hold to charge) or tackle" {...hold("shoot")}>
            <b>SHOOT</b>
            <span>TACKLE</span>
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
