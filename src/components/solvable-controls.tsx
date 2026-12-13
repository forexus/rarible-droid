import { useEffect, useState, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";

/**
 * Phone controls for Solvable, in the same bar as Dump Guys (it uses the Dump Guys styles), drawn
 * in the WEBSITE document. Hidden on mouse/keyboard devices and whenever no level is being played.
 *
 * Left: the pad. ▲ rolls forward while held, ◀ ▶ turn, ▼ turns around; the top corners look up and
 * down while held. Right: SOLVE (shows the next moves for 300 points), HOP, and a big LEAP.
 */
export function SolvableControls({ frame, active, docked = false }: { frame: RefObject<HTMLIFrameElement | null>; active: boolean; docked?: boolean }) {
  const [mounted, setMounted] = useState(false);
  const [held, setHeld] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setMounted(true);
  }, []);
  const send = (msg: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ channel: "solvable-control", ...msg }, window.location.origin);
  const visible = mounted && active;
  // let go of everything when the bar hides (level over, menu, leaving the page)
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
  // a button that does something while it is held down (rolling, looking)
  const hold = (name: string, down: Record<string, unknown>, up: Record<string, unknown>) => {
    const release = () => {
      setHeld((h) => ({ ...h, [name]: false }));
      send(up);
    };
    return {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        buzz();
        setHeld((h) => ({ ...h, [name]: true }));
        send(down);
      },
      onPointerUp: release,
      onPointerCancel: release,
    };
  };
  // a button that acts once per press (turning, hopping, leaping)
  const tap = (name: string, msg: Record<string, unknown>) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      buzz();
      setHeld((h) => ({ ...h, [name]: true }));
      send(msg);
    },
    onPointerUp: () => setHeld((h) => ({ ...h, [name]: false })),
    onPointerCancel: () => setHeld((h) => ({ ...h, [name]: false })),
  });

  return createPortal(
    <>
      <link rel="stylesheet" href="/games/dump-guys/platform-controls.css?v=2" />
      <style>{`.sv-pad .dg-arrow{cursor:pointer;padding:0;font-size:17px}.sv-actions{grid-template-rows:42px 1fr}.sv-actions .dg-jump{grid-column:1 / span 2}.dg-docked .sv-actions{grid-template-rows:44px 1fr}.sv-actions .sv-solve{border-color:#fbf00088;color:#fbf000}.sv-actions .sv-solve small{display:block;font:700 9px/1 system-ui,sans-serif;opacity:.75;margin-top:2px}`}</style>
      <div className={"dg-platform-controls" + (docked ? " dg-docked" : "")} role="group" aria-label="Solvable touch controls">
        <div className="dg-pad sv-pad">
          <button type="button" className={"dg-turn" + lit("lookUp")} style={{ gridArea: "tl" }} aria-label="Look up (hold)" {...hold("lookUp", { command: "look", dir: 1 }, { command: "look", dir: 0 })}>
            ⤒
          </button>
          <button type="button" className={"dg-arrow" + lit("fwd")} style={{ gridArea: "up" }} aria-label="Roll forward (hold)" {...hold("fwd", { command: "fwd", pressed: true }, { command: "fwd", pressed: false })}>
            ▲
          </button>
          <button type="button" className={"dg-turn" + lit("lookDown")} style={{ gridArea: "tr" }} aria-label="Look down (hold)" {...hold("lookDown", { command: "look", dir: -1 }, { command: "look", dir: 0 })}>
            ⤓
          </button>
          <button type="button" className={"dg-arrow" + lit("L")} style={{ gridArea: "left" }} aria-label="Turn left" {...tap("L", { command: "press", key: "L" })}>
            ◀
          </button>
          <span className="dg-hub" style={{ gridArea: "mid" }} />
          <button type="button" className={"dg-arrow" + lit("R")} style={{ gridArea: "right" }} aria-label="Turn right" {...tap("R", { command: "press", key: "R" })}>
            ▶
          </button>
          <button type="button" className={"dg-arrow" + lit("B")} style={{ gridArea: "down" }} aria-label="Turn around" {...tap("B", { command: "press", key: "B" })}>
            ▼
          </button>
        </div>
        <div className="dg-actions sv-actions">
          <button type="button" className={"sv-solve" + lit("hint")} aria-label="Solve: show the next moves for 300 points" {...tap("hint", { command: "hint" })}>
            <span>
              SOLVE<small>−300</small>
            </span>
          </button>
          <button type="button" className={"dg-dive" + lit("J")} aria-label="Hop" {...tap("J", { command: "press", key: "J" })}>
            <span>HOP</span>
          </button>
          <button type="button" className={"dg-jump" + lit("JF")} aria-label="Leap forward" {...tap("JF", { command: "press", key: "JF" })}>
            <span>LEAP</span>
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
