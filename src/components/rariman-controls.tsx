import { useEffect, useState, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";

const HOST = "rarible-droid-host";

/**
 * Phone controls for Rariman, in the same bar as Dump Guys (it uses the Dump Guys styles), drawn
 * in the WEBSITE document. Hidden on mouse/keyboard devices and whenever no run is being played.
 *
 * Left: four arrows to steer (a swipe on the maze steers too). Right: a big HOP.
 */
export function RarimanControls({ frame, active, docked = false }: { frame: RefObject<HTMLIFrameElement | null>; active: boolean; docked?: boolean }) {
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
  return createPortal(
    <>
      <link rel="stylesheet" href="/games/dump-guys/platform-controls.css?v=2" />
      <style>{`.rm-pad{display:grid;grid-template-columns:repeat(3,58px);grid-template-rows:62px 62px;gap:8px;height:132px}.rm-pad button{border:1px solid #2f5d93;border-radius:12px;background:#14204a;color:#38e8ff;font:400 28px/1 system-ui,-apple-system,Segoe UI,sans-serif;padding:0;cursor:pointer;touch-action:none}.rm-pad button.on{background:#38e8ff;color:#06102a;border-color:#38e8ff}.rm-pad .u{grid-column:2;grid-row:1}.rm-pad .l{grid-column:1;grid-row:2}.rm-pad .d{grid-column:2;grid-row:2}.rm-pad .r{grid-column:3;grid-row:2}.dg-actions.rm-actions{grid-template-columns:150px;grid-template-rows:128px}.rm-actions .dg-jump span{font-size:15px}@media (max-width:380px){.rm-pad{grid-template-columns:repeat(3,52px)}.dg-actions.rm-actions{grid-template-columns:124px}}`}</style>
      <div className={"dg-platform-controls" + (docked ? " dg-docked" : "")} role="group" aria-label="Rariman touch controls">
        <div className="rm-pad">
          <button type="button" className={"u" + lit("up")} aria-label="Up" {...tap("up", { command: "dir", dx: 0, dy: -1 })}>
            ↑
          </button>
          <button type="button" className={"l" + lit("left")} aria-label="Left" {...tap("left", { command: "dir", dx: -1, dy: 0 })}>
            ←
          </button>
          <button type="button" className={"d" + lit("down")} aria-label="Down" {...tap("down", { command: "dir", dx: 0, dy: 1 })}>
            ↓
          </button>
          <button type="button" className={"r" + lit("right")} aria-label="Right" {...tap("right", { command: "dir", dx: 1, dy: 0 })}>
            →
          </button>
        </div>
        <div className="dg-actions rm-actions">
          <button type="button" className={"dg-jump" + lit("hop")} aria-label="Hop" {...tap("hop", { command: "hop" })}>
            <span>HOP</span>
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
