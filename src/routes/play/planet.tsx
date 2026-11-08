// Rarible Planet (preview): the walk-around globe.
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

export const Route = createFileRoute("/play/planet")({ component: PlanetPage });

function PlanetPage() {
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  const [load, setLoad] = useState<{ p: number; label: string } | null>({ p: 0, label: "Starting" });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let dead = false;
    let h: { dispose(): void } | null = null;
    void import("@/lib/royale/planet/game")
      .then(({ mountPlanet }) => mountPlanet({ container: el, name: "Droid", onProgress: (p, label) => !dead && setLoad(p >= 1 ? null : { p, label }), onExit: () => void nav({ to: "/play/royale" }) }))
      .then((x) => {
        if (dead) x.dispose();
        else h = x;
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      dead = true;
      h?.dispose();
    };
  }, [nav]);
  return (
    <div style={{ position: "fixed", inset: 0, background: "#0c1919", color: "#f3f7f5" }}>
      <div ref={ref} style={{ position: "absolute", inset: 0 }} />
      {load && (
        <div style={{ position: "absolute", left: 24, bottom: 28, font: "800 22px 'Barlow Condensed', Impact, sans-serif", textTransform: "uppercase" }}>
          {load.label} · {Math.round(load.p * 100)}%
        </div>
      )}
      {error && <div style={{ position: "absolute", left: 24, top: 24, fontWeight: 700 }}>{error}</div>}
    </div>
  );
}
