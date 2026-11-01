import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

const controls = [
  ["left", "⟲", "DRUM LEFT", "Turn cylinder left"],
  ["rotate", "↻", "TURN BLOCK", "Rotate falling block"],
  ["soft", "↓", "SOFT DROP", "Hold for soft drop"],
  ["drop", "⇣", "HARD DROP", "Hard drop falling block"],
  ["right", "⟳", "DRUM RIGHT", "Turn cylinder right"],
] as const;

/** Rendered in the WEBSITE document, so controls sit above its fixed footer. */
export function RStackControls({ frame, active, paused }: {
  frame: RefObject<HTMLIFrameElement | null>; active: boolean; paused: boolean;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const send = (command: string, pressed: boolean) => frame.current?.contentWindow?.postMessage({ channel: "r-stack-control", command, pressed }, window.location.origin);
  useEffect(() => () => {
    for (const command of ["left", "right", "soft"]) send(command, false);
  }, []);
  if (!mounted || !active || paused) return null;
  return createPortal(<>
    <link rel="stylesheet" href="/games/r-stack/platform-controls.css?v=1" />
    <div className="rstack-platform-controls" role="group" aria-label="R-Stack floating controls">
      {controls.map(([command, icon, label, accessible]) => <button key={command} type="button" aria-label={accessible} disabled={paused} className={command === "drop" ? "rstack-hard-drop" : ""}
        onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); send(command, true); }}
        onPointerUp={() => { send(command, false); frame.current?.contentWindow?.focus(); }} onPointerCancel={() => send(command, false)} onLostPointerCapture={() => send(command, false)}
        onClick={e => { if (e.detail === 0) { send(command, true); send(command, false); } }}>
        <b>{icon}</b><span>{label}</span>
      </button>)}
    </div>
  </>, document.body);
}
