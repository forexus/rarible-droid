import { useEffect, useState, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";

const HOST = "rarible-droid-host";

/**
 * Phone controls for R-Stack, in the same bar as Dump Guys (it uses the Dump Guys styles), drawn
 * in the WEBSITE document. Hidden on mouse/keyboard devices and whenever no run is being played.
 *
 * Left: hold LEFT or RIGHT to turn the drum under the falling piece (dragging on the drum turns it
 * too). Right: HOLD, DROP and a big ROTATE.
 */
export function RStackControls({ frame, active, docked = false }: { frame: RefObject<HTMLIFrameElement | null>; active: boolean; docked?: boolean }) {
  const [mounted, setMounted] = useState(false);
  const [held, setHeld] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setMounted(true);
  }, []);
  const send = (msg: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ source: HOST, ...msg }, window.location.origin);
  const visible = mounted && active;
  // let go of everything when the bar hides (run over, pause, leaving the page)
  useEffect(() => {
    if (!visible) {
      send({ command: "release" });
      setHeld({});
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
  const lit = (name: string) => (held[name] ? " on" : "");
  const up = (name: string) => () => setHeld((h) => ({ ...h, [name]: false }));
  // acts once per press
  const tap = (name: string, msg: Record<string, unknown>) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      buzz();
      setHeld((h) => ({ ...h, [name]: true }));
      send(msg);
    },
    onPointerUp: up(name),
    onPointerCancel: up(name),
  });
  // turns the drum while it is held down; the game repeats the step
  const hold = (name: "left" | "right", dir: -1 | 1) => {
    const release = () => {
      setHeld((h) => ({ ...h, [name]: false }));
      send({ command: "move", dir: 0 });
    };
    return {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        buzz();
        setHeld((h) => ({ ...h, [name]: true }));
        send({ command: "move", dir });
      },
      onPointerUp: release,
      onPointerCancel: release,
    };
  };

  return createPortal(
    <>
      <link rel="stylesheet" href="/games/dump-guys/platform-controls.css?v=2" />
      <style>{`.bb-pad{display:grid;grid-template-columns:76px 76px;gap:8px;height:132px}.bb-pad button{border:1px solid #2f5d93;border-radius:12px;background:#14204a;color:#38e8ff;font:800 12px/1.2 system-ui,-apple-system,Segoe UI,sans-serif;letter-spacing:.08em;padding:0;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;touch-action:none}.bb-pad button b{font-size:30px;line-height:1;font-weight:400}.bb-pad button.on{background:#38e8ff;color:#06102a;border-color:#38e8ff}.bb-actions .dg-jump{grid-column:1 / span 2}.bb-actions .armed{background:#fbf000;color:#06102a;border-color:#fbf000}@media (max-width:340px){.bb-pad{grid-template-columns:64px 64px}}`}</style>
      <div className={"dg-platform-controls" + (docked ? " dg-docked" : "")} role="group" aria-label="R-Stack touch controls">
        <div className="bb-pad">
          <button type="button" className={lit("left").trim()} aria-label="Turn left (hold)" {...hold("left", -1)}>
            <b>←</b>LEFT
          </button>
          <button type="button" className={lit("right").trim()} aria-label="Turn right (hold)" {...hold("right", 1)}>
            <b>→</b>RIGHT
          </button>
        </div>
        <div className="dg-actions bb-actions">
          <button type="button" className={"dg-dive" + lit("hold")} aria-label="Hold the piece" {...tap("hold", { command: "hold" })}>
            <span>HOLD</span>
          </button>
          <button type="button" className={lit("drop").trim()} aria-label="Drop at once" {...tap("drop", { command: "drop" })}>
            <span>DROP</span>
          </button>
          <button type="button" className={"dg-jump" + lit("rotate")} aria-label="Rotate the piece" {...tap("rotate", { command: "rotate" })}>
            <span>ROTATE</span>
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
