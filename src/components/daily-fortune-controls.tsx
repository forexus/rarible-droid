import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
export function DailyFortuneControls({ enabled, label, onSpin }: { enabled: boolean; label: string; onSpin: () => void }) {
 const [mounted, setMounted] = useState(false);
 useEffect(() => { setMounted(true); }, []);
 if (!mounted) return null;
 return createPortal(<><link rel="stylesheet" href="/games/daily-fortune/platform-controls.css" /><div className="fortune-platform-controls" role="group" aria-label="Daily Fortune floating control"><button type="button" disabled={!enabled} onClick={onSpin}>{label}</button></div></>, document.body);
}
