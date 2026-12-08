import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

const controls = [
  ["left", "◀", "LEFT", "Left flipper", true],
  ["nudge", "⇕", "NUDGE", "Nudge the table", false],
  ["launch", "▲", "LAUNCH", "Hold to launch", true],
  ["pause", "❚❚", "PAUSE", "Pause", false],
  ["right", "▶", "RIGHT", "Right flipper", true],
] as const;

/** Rendered in the website document so the bar sits above the fixed mobile footer. */
export function PinballControls({ frame }: { frame: RefObject<HTMLIFrameElement | null> }) {
  const [mounted, setMounted] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const send = (command: string, pressed: boolean) => frame.current?.contentWindow?.postMessage({ channel: "pinball-control", command, pressed }, window.location.origin);
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const frameWindow = frame.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data = event.data;
      if (data && data.channel === "pinball-status" && typeof data.paused === "boolean") setPaused(data.paused);
    }
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      send("left", false);
      send("right", false);
      send("launch", false);
    };
  }, [frame]);
  if (!mounted) return null;
  return createPortal(<>
    <link rel="stylesheet" href="/games/pinball/platform-controls.css?v=touch" />
    <div className="pin-platform-controls" role="group" aria-label="Pinball touch controls">
      {controls.map(([command, icon, label, accessible, held]) => <button key={command} type="button" aria-label={accessible} className={command === "launch" ? "pin-launch" : ""}
        onPointerDown={e => { e.preventDefault(); if (held) e.currentTarget.setPointerCapture(e.pointerId); send(command, true); }}
        onPointerUp={() => { if (held) send(command, false); }}
        onPointerCancel={() => { if (held) send(command, false); }}
        onLostPointerCapture={() => { if (held) send(command, false); }}
        onClick={e => { if (e.detail === 0) { send(command, true); if (held) send(command, false); } }}>
        <b>{command === "pause" && paused ? "▶" : icon}</b><span>{command === "pause" && paused ? "RESUME" : label}</span>
      </button>)}
    </div>
  </>, document.body);
}
