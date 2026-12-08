import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

const pad = [
  ["up", "▲", "Up", "up"],
  ["left", "◀", "Left", "left"],
  ["down", "▼", "Down", "down"],
  ["right", "▶", "Right", "right"],
] as const;

/** Touch controls rendered in the WEBSITE document, so they sit above its fixed mobile nav. Hidden on mouse/keyboard devices. */
export function RarimanControls({ frame, active, paused, camera }: { frame: RefObject<HTMLIFrameElement | null>; active: boolean; paused: boolean; camera: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const send = (command: string) => frame.current?.contentWindow?.postMessage({ channel: "rariman-control", command, pressed: true }, window.location.origin);
  if (!mounted || !active || paused) return null;
  const chase = camera === "chase";
  return createPortal(
    <>
      <link rel="stylesheet" href="/games/rariman/platform-controls.css?v=1" />
      <div className="rariman-platform-controls" role="group" aria-label="Rariman touch controls">
        <div className="rariman-pad">
          {pad.map(([command, icon, label, area]) => (
            <button
              key={command}
              type="button"
              aria-label={chase && (command === "left" || command === "right") ? `Turn ${command}` : label}
              style={{ gridArea: area }}
              onPointerDown={(e) => {
                e.preventDefault();
                send(command);
              }}
              onClick={(e) => {
                if (e.detail === 0) send(command);
              }}
            >
              <b>{chase && command === "left" ? "⟲" : chase && command === "right" ? "⟳" : icon}</b>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="rariman-hop"
          aria-label="Hop"
          onPointerDown={(e) => {
            e.preventDefault();
            send("hop");
          }}
          onClick={(e) => {
            if (e.detail === 0) send("hop");
          }}
        >
          <b>⤒</b>
          <span>HOP</span>
        </button>
      </div>
    </>,
    document.body,
  );
}
