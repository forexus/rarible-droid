import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/bits";
import { NeedLink, PauseNote, Shell } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { cn } from "@/lib/cn";
import { roomSync, useTableClock, useTablePresence } from "@/lib/floor-api";
import { useMe } from "@/lib/store";

export const Route = createFileRoute("/play/roulette")({ component: Page });

const EURO = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const YELLOW = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const POCKET = 360 / 37;
const CHIPS = [10, 25, 50, 100];

type Phase = "betting" | "spinning" | "payout";
type Hand = { name: string; you: boolean; total: number; bets: Record<string, number> };

function colorOf(n: number): "green" | "yellow" | "black" {
  if (n === 0) return "green";
  return YELLOW.has(n) ? "yellow" : "black";
}

function covers(id: string, n: number): boolean {
  if (id === `n${n}`) return true;
  if (id === "red" || id === "yellow") return YELLOW.has(n);
  if (id === "black") return n > 0 && !YELLOW.has(n);
  if (id === "odd") return n > 0 && n % 2 === 1;
  if (id === "even") return n > 0 && n % 2 === 0;
  if (id === "low") return n >= 1 && n <= 18;
  if (id === "high") return n >= 19 && n <= 36;
  if (id === "d1") return n >= 1 && n <= 12;
  if (id === "d2") return n >= 13 && n <= 24;
  if (id === "d3") return n >= 25 && n <= 36;
  if (id === "c1") return n > 0 && n % 3 === 1;
  if (id === "c2") return n > 0 && n % 3 === 2;
  if (id === "c3") return n > 0 && n % 3 === 0;
  if (id === "ff") return n >= 0 && n <= 3;
  if (id === "st-0-1") return n === 0 || n === 1 || n === 2;
  if (id === "st-0-2") return n === 0 || n === 2 || n === 3;
  let m = /^sp-(\d+)-(\d+)$/.exec(id);
  if (m) return n === Number(m[1]) || n === Number(m[2]);
  m = /^st-(\d+)$/.exec(id);
  if (m) {
    const a = Number(m[1]);
    return n === a || n === a + 1 || n === a + 2;
  }
  m = /^cr-(\d+)$/.exec(id);
  if (m) {
    const c = Number(m[1]);
    return n === c || n === c + 1 || n === c + 3 || n === c + 4;
  }
  m = /^sx-(\d+)$/.exec(id);
  if (m) {
    const s = Number(m[1]);
    return n >= s && n <= s + 5;
  }
  return false;
}

function norm360(n: number): number {
  n = n % 360;
  return n < 0 ? n + 360 : n;
}

function angleFor(n: number): number {
  const i = EURO.indexOf(n);
  return -(i < 0 ? 0 : i) * POCKET;
}

function easeSpin(u: number): number {
  let p: number;
  if (u < 0.12) p = (u / 0.12) ** 2 * 0.05;
  else if (u < 0.7) p = 0.05 + ((u - 0.12) / 0.58) * 0.7;
  else p = 0.75 + (1 - (1 - (u - 0.7) / 0.3) ** 3) * 0.25;
  return p > 1 ? 1 : p;
}

function readBets(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, number> = {};
  for (const [spot, value] of Object.entries(raw as Record<string, unknown>)) {
    const amount = Number(value);
    if (amount > 0) out[spot] = amount;
  }
  return out;
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">European wheel · single zero</p>
      <h1 className="mt-1 font-wordmark text-4xl">Roulette</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">The ball finishes on the winning number. Yellow covers the red pockets. Edges are splits, dots are corners, the bar under a column is a street.</p>
      <PauseNote />
      <NeedLink>
        <Wheel />
      </NeedLink>
    </Shell>
  );
}

function WheelSvg() {
  return (
    <svg viewBox="-50 -50 100 100" className="rou-svg">
      {EURO.map((num, i) => {
        const a0 = ((i * POCKET - 90 - POCKET / 2) * Math.PI) / 180;
        const a1 = ((((i + 1) * POCKET - 90 - POCKET / 2) * Math.PI) / 180);
        const d = `M${Math.cos(a0) * 49} ${Math.sin(a0) * 49} A49 49 0 0 1 ${Math.cos(a1) * 49} ${Math.sin(a1) * 49} L${Math.cos(a1) * 31} ${Math.sin(a1) * 31} A31 31 0 0 0 ${Math.cos(a0) * 31} ${Math.sin(a0) * 31} Z`;
        const tone = colorOf(num);
        const mid = (a0 + a1) / 2;
        const x = Math.cos(mid) * 40.6;
        const y = Math.sin(mid) * 40.6;
        return (
          <g key={num}>
            <path d={d} fill={tone === "green" ? "#0c3b28" : tone === "yellow" ? "#fbf000" : "#140e0c"} stroke="rgba(251,240,0,.55)" strokeWidth="0.28" />
            <text x={x} y={y} textAnchor="middle" dominantBaseline="middle" transform={`rotate(${(mid * 180) / Math.PI + 90} ${x} ${y})`} fill={tone === "yellow" ? "#111" : "#f4ead8"} fontSize="3.4" fontWeight="600" fontFamily="Oswald, sans-serif">
              {num}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Wheel() {
  const me = useMe();
  useTablePresence("roulette");
  const [phase, setPhase] = useState<Phase>("betting");
  const [bets, setBets] = useState<Record<string, number>>({});
  const [chip, setChip] = useState(10);
  const [result, setResult] = useState<number | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const { left, adopt } = useTableClock();
  const adoptRef = useRef(adopt);
  adoptRef.current = adopt;
  const [note, setNote] = useState("Clock is open. Tap a number, an edge, or an outside bet.");
  const [players, setPlayers] = useState<Hand[]>([]);
  const [sound, setSound] = useState(true);
  const [burst, setBurst] = useState<number | null>(null);
  const soundOn = useRef(sound);
  soundOn.current = sound;
  const seenSpin = useRef(0);
  const spinning = useRef(false);
  const diskRef = useRef<HTMLDivElement>(null);
  const armRef = useRef<HTMLDivElement>(null);
  const ballRef = useRef<HTMLDivElement>(null);
  const angles = useRef({ disk: 0, ball: 0 });
  const raf = useRef(0);
  const betsRef = useRef(bets);
  const phaseRef = useRef(phase);
  const chipRef = useRef(chip);
  const lastBets = useRef<Record<string, number>>({});
  const betsLock = useRef(0);
  betsRef.current = bets;
  phaseRef.current = phase;
  chipRef.current = chip;

  const wheel = useMemo(() => <WheelSvg />, []);

  function setDisk(deg: number, ballDeg: number, radiusPct: number) {
    angles.current = { disk: deg, ball: ballDeg };
    if (diskRef.current) diskRef.current.style.transform = `rotate(${deg}deg)`;
    if (armRef.current) armRef.current.style.transform = `rotate(${ballDeg}deg)`;
    const stage = diskRef.current?.parentElement;
    const w = stage?.clientWidth || 300;
    const px = (radiusPct / 100) * w;
    if (ballRef.current) ballRef.current.style.transform = `translate(-50%, -50%) translateY(${-px}px)`;
  }

  function settle(n: number) {
    setResult(n);
    const tone = colorOf(n);
    setNote(`${n} ${tone}.`);
    stopWheel();
    const won = Object.entries(betsRef.current).some(([id, amount]) => amount > 0 && covers(id, n));
    if (won) {
      winChime(soundOn.current);
      setBurst(n);
      window.setTimeout(() => setBurst(null), 2400);
    } else ballDrop(soundOn.current);
  }

  function animate(n: number) {
    if (raf.current) cancelAnimationFrame(raf.current);
    spinning.current = true;
    setResult(null);
    setBurst(null);
    startWheel(soundOn);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = norm360(angleFor(n));
    const start = angles.current.disk;
    const delta = (target - norm360(start) + 360) % 360;
    const turns = reduce ? 0 : 6;
    const diskEnd = start + turns * 360 + delta;
    const bMod = norm360(angles.current.ball);
    const ballStart = angles.current.ball;
    const ballEnd = ballStart - bMod - (turns + 3) * 360;
    const dur = reduce ? 0 : 3600;
    const t0 = performance.now();
    const frame = (now: number) => {
      const u = dur === 0 ? 1 : Math.min(1, (now - t0) / dur);
      const e = easeSpin(u);
      const radius = u < 0.76 ? 40 : Math.max(31.6, 40 - ((u - 0.76) / 0.24) * 8.4);
      setDisk(start + (diskEnd - start) * e, ballStart + (ballEnd - ballStart) * e, radius);
      if (u < 1) raf.current = requestAnimationFrame(frame);
      else {
        raf.current = 0;
        spinning.current = false;
        setDisk(norm360(angleFor(n)), 0, 31.6);
        settle(n);
      }
    };
    raf.current = requestAnimationFrame(frame);
  }

  function takeView(view: Record<string, unknown>) {
    if (view.phase === "betting" || view.phase === "spinning" || view.phase === "payout") setPhase(view.phase);
    if (Date.now() >= betsLock.current && view.bets && typeof view.bets === "object") setBets(view.bets as Record<string, number>);
    if (typeof view.chip === "number") setChip(view.chip);
    adoptRef.current(`${view.phase}:${view.spin ?? 0}`, typeof view.left === "number" ? view.left : null);
    if (typeof view.note === "string" && !spinning.current) setNote(view.note);
    if (Array.isArray(view.history)) {
      const next = view.history as number[];
      setHistory(spinning.current && typeof view.number === "number" && next[0] === view.number ? next.slice(1) : next);
    }
    if (Array.isArray(view.players)) {
      setPlayers(
        view.players.map((raw) => {
          const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
          return { name: String(row.name || "Player"), you: Boolean(row.you), total: Number(row.total) || 0, bets: readBets(row.bets) };
        }),
      );
    }
    if (typeof view.number === "number" && view.spin !== seenSpin.current && view.phase !== "betting") {
      seenSpin.current = Number(view.spin);
      if (view.phase === "spinning") animate(view.number);
      else if (!spinning.current) {
        setResult(view.number);
        setDisk(norm360(angleFor(view.number)), 0, 31.6);
      }
    }
  }

  useEffect(() => {
    setDisk(0, 0, 40);
    let stop = false;
    const pull = async () => {
      if (document.hidden) return;
      const view = await roomSync({ game: "roulette", action: "state" });
      if (stop || view?.stale) return;
      if (!view || (view.ok === false && !view.phase)) {
        if (view?.error) setNote(String(view.error));
        return;
      }
      takeView(view);
    };
    void pull();
    const id = window.setInterval(() => void pull(), 250);
    return () => {
      stop = true;
      window.clearInterval(id);
      if (raf.current) cancelAnimationFrame(raf.current);
      stopWheel();
    };
  }, []);

  const betGen = useRef(0);

  function place(id: string) {
    if (phaseRef.current !== "betting") return;
    const amount = chipRef.current;
    betGen.current += 1;
    const gen = betGen.current;
    betsLock.current = Date.now() + 900;
    setBets((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + amount }));
    setNote("Chip down.");
    chipClick(soundOn.current);
    void roomSync({ game: "roulette", action: "bet", spot: id, amount }).then((view) => {
      if (view.stale || gen !== betGen.current) return;
      betsLock.current = 0;
      if (view.error) {
        toast(String(view.error));
        setNote(String(view.error));
      }
      takeView(view);
    });
  }

  function clear() {
    if (phaseRef.current !== "betting") return;
    lastBets.current = betsRef.current;
    betsLock.current = Date.now() + 900;
    setBets({});
    void roomSync({ game: "roulette", action: "clear" }).then((view) => {
      betsLock.current = 0;
      if (view.error) toast(String(view.error));
      takeView(view);
    });
  }

  function repeat() {
    if (phase !== "betting") return;
    void roomSync({ game: "roulette", action: "repeat" }).then((view) => {
      if (view.error) toast(String(view.error));
      takeView(view);
    });
  }

  function onBoard(e: React.MouseEvent) {
    const stack = document.elementsFromPoint(e.clientX, e.clientY);
    const edge = stack.find((el) => el.classList?.contains("rou-hit"));
    const node = (edge as HTMLElement | undefined) ?? (e.target as HTMLElement).closest("[data-bet]");
    if (!node) return;
    e.preventDefault();
    const id = node.getAttribute("data-bet");
    if (id) place(id);
  }

  const stake = Object.values(bets).reduce((a, b) => a + b, 0);
  const showWin = phase !== "betting" && result !== null;
  const others = players.filter((p) => !p.you);
  const clockLabel = phase === "betting" ? "Bets close" : phase === "spinning" ? "Spin" : "Next";

  function spotBets(id: string) {
    const piles: { key: string; amount: number; color: number; title: string }[] = [];
    const mine = bets[id] ?? 0;
    if (mine > 0) piles.push({ key: "you", amount: mine, color: 0, title: "You" });
    others.forEach((p, i) => {
      const amount = p.bets[id] ?? 0;
      if (amount > 0) piles.push({ key: `${p.name}-${i}`, amount, color: (i % 5) + 1, title: p.name });
    });
    return piles;
  }

  function mark(id: string, base: string) {
    const piles = spotBets(id);
    const win = showWin && result !== null && covers(id, result);
    return cn(base, piles.some((pile) => pile.color === 0) && "has-chip", piles.some((pile) => pile.color > 0) && "has-other", win && "is-win");
  }

  function stack(id: string) {
    const piles = spotBets(id);
    if (!piles.length) return null;
    return (
      <i className="rou-piles">
        {piles.map((pile) => (
          <b key={pile.key} className={`rou-chip c${pile.color}`} title={`${pile.title} ${formatPts(pile.amount)}`}>
            {formatPts(pile.amount)}
          </b>
        ))}
      </i>
    );
  }

  const numbers = [];
  for (let col = 0; col < 12; col++) {
    for (let row = 2; row >= 0; row--) {
      const n = col * 3 + row + 1;
      const id = `n${n}`;
      numbers.push(
        <button key={id} type="button" className={mark(id, `rou-cell rou-num ${colorOf(n)}`)} data-bet={id} style={{ gridColumn: col + 2, gridRow: 3 - row }} title={`Straight ${n} · 35:1`} onClick={(e) => { e.stopPropagation(); place(id); }}>
          <span>{n}</span>
          {stack(id)}
        </button>,
      );
      if (row < 2) {
        numbers.push(
          <em key={`v-${n}`} className={mark(`sp-${n}-${n + 1}`, "rou-hit v")} data-bet={`sp-${n}-${n + 1}`} style={{ gridColumn: col + 2, gridRow: 3 - row }} title={`${n}/${n + 1} split · 17:1`}>
            {stack(`sp-${n}-${n + 1}`)}
          </em>,
        );
      }
      if (col < 11) {
        numbers.push(
          <em key={`h-${n}`} className={mark(`sp-${n}-${n + 3}`, "rou-hit h")} data-bet={`sp-${n}-${n + 3}`} style={{ gridColumn: col + 2, gridRow: 3 - row }} title={`${n}/${n + 3} split · 17:1`}>
            {stack(`sp-${n}-${n + 3}`)}
          </em>,
        );
      }
      if (col < 11 && row < 2) {
        numbers.push(
          <em key={`c-${n}`} className={mark(`cr-${n}`, "rou-hit c")} data-bet={`cr-${n}`} style={{ gridColumn: col + 2, gridRow: 3 - row }} title="Corner · 8:1">
            {stack(`cr-${n}`)}
          </em>,
        );
      }
    }
    const street = `st-${col * 3 + 1}`;
    numbers.push(
      <em key={street} className={mark(street, "rou-hit street")} data-bet={street} style={{ gridColumn: col + 2, gridRow: 3 }} title={`Street ${col * 3 + 1}–${col * 3 + 3} · 11:1`}>
        {stack(street)}
      </em>,
    );
    if (col < 11) {
      const line = `sx-${col * 3 + 1}`;
      numbers.push(
        <em key={line} className={mark(line, "rou-hit line")} data-bet={line} style={{ gridColumn: col + 2, gridRow: 3 }} title="Six line · 5:1">
          {stack(line)}
        </em>,
      );
    }
  }

  const otherBets = others.flatMap((p, i) => Object.entries(p.bets).map(([spot, amount]) => ({ name: p.name, spot, amount, color: (i % 5) + 1 })));

  return (
    <div className="mt-4">
      <div className="pit-clock-bar">
        <div className={`pit-clock ${left !== null && left <= 5 ? "hot" : ""}`}>
          <span>{clockLabel}</span>
          <b>{left === null ? "—" : left}</b>
        </div>
      </div>
      <div className={cn("rou-stage", phase !== "betting" && "rou-lock")}>
        <section className="rou-panel rou-wheel-panel">
          <div className={cn("rou-stage-wheel", burst !== null && "is-win")}>
            <div className="rou-bowl" />
            <div className="rou-track" />
            <div className="rou-disk" ref={diskRef}>{wheel}</div>
            <div className="rou-hub">R</div>
            <div className="rou-marker" />
            <div className="rou-arm" ref={armRef}>
              <div className="rou-ball" ref={ballRef} />
            </div>
            {burst !== null ? (
              <div className="rou-burst" aria-hidden>
                <b className={colorOf(burst)}>{burst}</b>
                <span>You hit</span>
              </div>
            ) : null}
          </div>
          <div className={cn("rou-call", result !== null && phase !== "betting" ? colorOf(result) : "")}>{result !== null && phase !== "betting" ? result : "—"}</div>
          <div className="rou-history">
            {history.map((n, i) => (
              <i key={`${n}-${i}`} className={colorOf(n)}>{n}</i>
            ))}
          </div>
        </section>
        <section className="rou-panel rou-felt">
          <div className="rou-scroll" onClick={onBoard}>
            {players.length > 1 ? (
              <div className="rou-legend">
                <span><i className="rou-chip c0" /> You</span>
                {others.map((p, i) => (
                  <span key={`${p.name}-${i}`}><i className={`rou-chip c${(i % 5) + 1}`} /> {p.name}</span>
                ))}
              </div>
            ) : null}
            {otherBets.length ? (
              <p className="rou-other-bets">
                {otherBets.map((bet) => (
                  <span key={`${bet.name}-${bet.spot}`}><i className={`rou-chip c${bet.color}`} /> {bet.name} {formatPts(bet.amount)} on {bet.spot}</span>
                ))}
              </p>
            ) : null}
            <div className="rou-board">
              <button type="button" className={mark("n0", "rou-cell zero green")} data-bet="n0" style={{ gridColumn: 1, gridRow: "1 / 4" }} title="Straight 0 · 35:1" onClick={(e) => { e.stopPropagation(); place("n0"); }}>
                <span>0</span>
                {stack("n0")}
              </button>
              <em className={mark("sp-0-3", "rou-hit z-sp z3")} data-bet="sp-0-3" style={{ gridColumn: 1 }} title="0/3 split · 17:1">{stack("sp-0-3")}</em>
              <em className={mark("sp-0-2", "rou-hit z-sp z2")} data-bet="sp-0-2" style={{ gridColumn: 1 }} title="0/2 split · 17:1">{stack("sp-0-2")}</em>
              <em className={mark("sp-0-1", "rou-hit z-sp z1")} data-bet="sp-0-1" style={{ gridColumn: 1 }} title="0/1 split · 17:1">{stack("sp-0-1")}</em>
              <em className={mark("st-0-2", "rou-hit z-st zs2")} data-bet="st-0-2" style={{ gridColumn: 1 }} title="0/2/3 · 11:1">{stack("st-0-2")}</em>
              <em className={mark("st-0-1", "rou-hit z-st zs1")} data-bet="st-0-1" style={{ gridColumn: 1 }} title="0/1/2 · 11:1">{stack("st-0-1")}</em>
              <em className={mark("ff", "rou-hit z-ff")} data-bet="ff" title="0–3 · 8:1">{stack("ff")}</em>
              {numbers}
              <button type="button" className={mark("c3", "rou-cell col")} data-bet="c3" style={{ gridColumn: 14, gridRow: 1 }} title="Column · 2:1" onClick={(e) => { e.stopPropagation(); place("c3"); }}>2:1{stack("c3")}</button>
              <button type="button" className={mark("c2", "rou-cell col")} data-bet="c2" style={{ gridColumn: 14, gridRow: 2 }} title="Column · 2:1" onClick={(e) => { e.stopPropagation(); place("c2"); }}>2:1{stack("c2")}</button>
              <button type="button" className={mark("c1", "rou-cell col")} data-bet="c1" style={{ gridColumn: 14, gridRow: 3 }} title="Column · 2:1" onClick={(e) => { e.stopPropagation(); place("c1"); }}>2:1{stack("c1")}</button>
              <button type="button" className={mark("d1", "rou-cell dozen")} data-bet="d1" style={{ gridColumn: "2 / span 4", gridRow: 4 }} title="1st 12 · 2:1" onClick={(e) => { e.stopPropagation(); place("d1"); }}>1st 12{stack("d1")}</button>
              <button type="button" className={mark("d2", "rou-cell dozen")} data-bet="d2" style={{ gridColumn: "6 / span 4", gridRow: 4 }} title="2nd 12 · 2:1" onClick={(e) => { e.stopPropagation(); place("d2"); }}>2nd 12{stack("d2")}</button>
              <button type="button" className={mark("d3", "rou-cell dozen")} data-bet="d3" style={{ gridColumn: "10 / span 4", gridRow: 4 }} title="3rd 12 · 2:1" onClick={(e) => { e.stopPropagation(); place("d3"); }}>3rd 12{stack("d3")}</button>
              <button type="button" className={mark("low", "rou-cell out")} data-bet="low" style={{ gridColumn: "2 / span 2", gridRow: 5 }} title="1–18 · 1:1" onClick={(e) => { e.stopPropagation(); place("low"); }}>1–18{stack("low")}</button>
              <button type="button" className={mark("even", "rou-cell out")} data-bet="even" style={{ gridColumn: "4 / span 2", gridRow: 5 }} title="Even · 1:1" onClick={(e) => { e.stopPropagation(); place("even"); }}>Even{stack("even")}</button>
              <button type="button" className={mark("yellow", "rou-cell out yellow")} data-bet="yellow" style={{ gridColumn: "6 / span 2", gridRow: 5 }} title="Yellow · 1:1" onClick={(e) => { e.stopPropagation(); place("yellow"); }}><span className="dia yellow" />{stack("yellow")}</button>
              <button type="button" className={mark("black", "rou-cell out black")} data-bet="black" style={{ gridColumn: "8 / span 2", gridRow: 5 }} title="Black · 1:1" onClick={(e) => { e.stopPropagation(); place("black"); }}><span className="dia black" />{stack("black")}</button>
              <button type="button" className={mark("odd", "rou-cell out")} data-bet="odd" style={{ gridColumn: "10 / span 2", gridRow: 5 }} title="Odd · 1:1" onClick={(e) => { e.stopPropagation(); place("odd"); }}>Odd{stack("odd")}</button>
              <button type="button" className={mark("high", "rou-cell out")} data-bet="high" style={{ gridColumn: "12 / span 2", gridRow: 5 }} title="19–36 · 1:1" onClick={(e) => { e.stopPropagation(); place("high"); }}>19–36{stack("high")}</button>
            </div>
          </div>
          <div className="pit-actions" style={{ justifyContent: "center" }}>
            {CHIPS.map((n) => (
              <button key={n} type="button" className={`chip-btn ${chip === n ? "on" : ""}`} onClick={() => { setChip(n); void roomSync({ game: "roulette", action: "chip", amount: n }); }}>
                {n}
              </button>
            ))}
            <Button variant="ghost" onClick={clear} disabled={phase !== "betting" || stake < 1}>Clear</Button>
            <Button variant="ghost" onClick={repeat} disabled={phase !== "betting"}>Repeat</Button>
            <button type="button" className="chip-btn" onClick={() => setSound((on) => !on)}>{sound ? "Sound on" : "Sound off"}</button>
          </div>
          <p className={cn("mt-3 text-center text-sm", note.includes("win") ? "text-volt" : "text-mute")}>{note}</p>
          <p className="mt-1 text-center text-xs text-mute">
            <span className="rou-clock-line">{phase === "betting" ? `Betting closes in ${left ?? "—"}s · ` : phase === "spinning" ? "Spinning · " : "Paying · "}</span>
            Your bet {formatPts(stake)} · Balance {formatPts(me?.points ?? 0)}
            {players.length ? ` · ${players.map((p) => `${p.name}${p.you ? " (you)" : ""} ${formatPts(p.total)}`).join(" · ")}` : ""}
          </p>
        </section>
      </div>
    </div>
  );
}

let wheelAudio: AudioContext | null = null;
let wheelTimer = 0;
let wheelOsc: OscillatorNode | null = null;

function wheelCtx(on: boolean): AudioContext | null {
  if (!on || typeof window === "undefined") return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!wheelAudio) wheelAudio = new AC();
  if (wheelAudio.state === "suspended") void wheelAudio.resume();
  return wheelAudio;
}

function blip(ctx: AudioContext, freq: number, dur: number, gain: number, type: OscillatorType = "sine") {
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function chipClick(on: boolean) {
  const ctx = wheelCtx(on);
  if (!ctx) return;
  blip(ctx, 740, 0.05, 0.07, "triangle");
  blip(ctx, 1180, 0.04, 0.04, "sine");
}

function startWheel(enabled: { current: boolean }) {
  stopWheel();
  const ctx = wheelCtx(enabled.current);
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  const f = ctx.createBiquadFilter();
  o.type = "sawtooth";
  f.type = "lowpass";
  f.frequency.value = 1400;
  o.frequency.value = 70;
  g.gain.value = 0.025;
  o.connect(f);
  f.connect(g);
  g.connect(ctx.destination);
  o.start();
  wheelOsc = o;
  let n = 0;
  const click = () => {
    if (!enabled.current) return;
    const c = wheelCtx(true);
    if (c) blip(c, 180 + n * 18, 0.03, 0.05, "square");
    n += 1;
    if (n > 26) return;
    wheelTimer = window.setTimeout(click, n < 10 ? 80 : n < 18 ? 130 : 210);
  };
  click();
}

function stopWheel() {
  window.clearTimeout(wheelTimer);
  wheelTimer = 0;
  try {
    wheelOsc?.stop();
  } catch {
    /* already stopped */
  }
  wheelOsc = null;
}

function ballDrop(on: boolean) {
  const ctx = wheelCtx(on);
  if (!ctx) return;
  blip(ctx, 140, 0.16, 0.12, "triangle");
  blip(ctx, 420, 0.08, 0.06, "sine");
}

function winChime(on: boolean) {
  const ctx = wheelCtx(on);
  if (!ctx) return;
  [523, 659, 784, 1046].forEach((freq, i) => {
    const t = ctx.currentTime + i * 0.12;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.4);
  });
}
