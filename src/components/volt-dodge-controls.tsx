import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";

/** Touch controls rendered in the WEBSITE document so they sit above its fixed mobile nav. Hidden on mouse/keyboard devices. */
export function VoltDodgeControls({ frame, active, paused }: { frame: RefObject<HTMLIFrameElement | null>; active: boolean; paused: boolean }) {
  const [mounted, setMounted] = useState(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const stickRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  useEffect(() => {
    setMounted(true);
  }, []);
  const send = (msg: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ channel: "volt-dodge-control", ...msg }, window.location.origin);
  useEffect(
    () => () => {
      send({ command: "move", x: 0, z: 0 });
      send({ command: "dash", pressed: false });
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
  const tap = (command: "throw" | "pass" | "jump") => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      send({ command, pressed: true });
    },
  });

  return createPortal(
    <>
      <link rel="stylesheet" href="/games/volt-dodge/platform-controls.css?v=1" />
      <div className="vd-platform-controls" role="group" aria-label="Volt Dodge touch controls">
        <div
          ref={stickRef}
          className="vd-stick"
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
        <div className="vd-buttons">
          <button type="button" className="vd-jump" aria-label="Jump" {...tap("jump")}>
            <b>JUMP</b>
          </button>
          <button
            type="button"
            className="vd-dash"
            aria-label="Dash (hold)"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              send({ command: "dash", pressed: true });
            }}
            onPointerUp={() => send({ command: "dash", pressed: false })}
            onPointerCancel={() => send({ command: "dash", pressed: false })}
          >
            <b>DASH</b>
          </button>
          <button type="button" className="vd-pass" aria-label="Pass or dodge" {...tap("pass")}>
            <b>PASS</b>
            <span>DODGE</span>
          </button>
          <button type="button" className="vd-throw" aria-label="Throw or catch" {...tap("throw")}>
            <b>THROW</b>
            <span>CATCH</span>
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
