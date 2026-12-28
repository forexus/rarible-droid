import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/bits";
import { OpenToAll, PauseNote, Shell, usePractice } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { cn } from "@/lib/cn";
import {
  BASE_BET,
  EDGE2,
  EDGE3,
  HOLD_FEE,
  PAIR,
  SLOT_SYMBOLS,
  THREE,
  freshSlots,
  pull,
  quoteSpin,
  windowOf,
  spinStrip,
  type LineHit,
  type Pull,
  type RowName,
  type SlotState,
} from "@/lib/slots";
import { useMe } from "@/lib/store";
import { playHouse } from "@/lib/floor-api";

export const Route = createFileRoute("/play/slots")({ component: Page });

const STOP_GAP = 700;

function spinPlan(from: [number, number, number], to: [number, number, number], held: number) {
  const ms = [0, 0, 0];
  const laps = [2, 2, 2];
  let prev = 0;
  let nth = 0;
  for (let i = 0; i < 3; i++) {
    if (held & (1 << i)) continue;
    laps[i] = 2 + nth;
    nth += 1;
    const delta = (((to[i]! - from[i]!) % 21) + 21) % 21;
    const cells = laps[i]! * 21 + delta;
    let dur = Math.round(cells * 32);
    if (dur < prev + STOP_GAP) dur = prev + STOP_GAP;
    ms[i] = dur;
    prev = dur;
  }
  return { ms, laps };
}

function Page() {
  return (
    <Shell>
      <PauseNote />
      <OpenToAll>
        <Machine />
      </OpenToAll>
    </Shell>
  );
}

function Machine() {
  const practice = usePractice();
  const me = useMe();
  const [state, setState] = useState<SlotState>(freshSlots);
  const [holds, setHolds] = useState([false, false, false]);
  const [spinning, setSpinning] = useState(false);
  const [token, setToken] = useState(0);
  const [used, setUsed] = useState(0);
  const [note, setNote] = useState("Pull to spin.");
  const [lastPay, setLastPay] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [linesOn, setLinesOn] = useState<Pull["lines"] | null>(null);
  const [purse, setPurse] = useState(400);
  const [sound, setSound] = useState(true);
  const [charged, setCharged] = useState(BASE_BET);
  const [fromStops, setFromStops] = useState<[number, number, number]>([0, 4, 8]);
  const [durations, setDurations] = useState([0, 0, 0]);
  const [laps, setLaps] = useState([2, 3, 4]);
  const lock = useRef(false);
  const job = useRef<{ pull: Pull; done: boolean } | null>(null);

  useEffect(() => {
    if (practice) return;
    let on = true;
    void playHouse("/v1/games/reels", { action: "state" }).then((res) => {
      const next = res.body.state as SlotState | undefined;
      if (on && res.ok && next && Array.isArray(next.stops)) setState(next);
    });
    return () => {
      on = false;
    };
  }, [practice]);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const practiceRef = useRef(practice);
  practiceRef.current = practice;

  const mask = holds.reduce((m, on, i) => (on ? m | (1 << i) : m), 0);
  const quote = quoteSpin(state, spinning ? 0 : mask);
  const costShown = spinning ? charged : quote.cost;
  const canHold = state.holdsAllowed && !state.holdLock && !spinning;

  useEffect(() => {
    if (token === 0) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wait = reduce ? 280 : Math.max(0, ...durations) + 120;
    const stopSound = startReelSpin(soundRef, durations, used);
    const t = window.setTimeout(() => {
      stopSound();
      const current = job.current;
      if (!current || current.done) return;
      current.done = true;
      lock.current = false;
      const result = current.pull;
      setSpinning(false);
      setLastPay(result.payout);
      setLinesOn(result.payout > 0 ? result.lines : null);
      if (result.payout > 0) {
        if (practiceRef.current) setPurse((p) => p + result.payout);
        const where = (["top", "mid", "bot"] as RowName[]).filter((row) => result.lines[row].pay > 0).map((row) => `${row === "mid" ? "middle" : row} ${formatPts(result.lines[row].pay)}`);
        const big = result.kind === "three" && result.mult >= 20;
        setBanner(big ? `${SLOT_SYMBOLS[result.lines.mid.symbol]!.name.toUpperCase()} · ${formatPts(result.payout)}` : `WIN ${formatPts(result.payout)}`);
        setNote(`Won ${formatPts(result.payout)} (${where.join(", ")}).${result.holdIgnored ? " Hold was locked, so every reel spun." : ""}`);
        chime(soundRef.current, big);
        window.setTimeout(() => setBanner(null), big ? 2200 : 1400);
      } else if (result.kind === "split" && result.state.holdsAllowed && !result.state.holdLock) {
        setBanner(null);
        setNote("Outers match on the middle line. Hold them and spin the center reel.");
        blip(soundRef.current, 220, 0.12);
      } else if (result.kind === "split") {
        setBanner(null);
        setNote(`Outers match. Hold is locked for one spin.${result.holdIgnored ? " Hold was locked, so every reel spun." : ""}`);
        blip(soundRef.current, 180, 0.1);
      } else if (result.state.holdLock) {
        setBanner(null);
        setNote(`No win. Hold is locked for one spin.${result.holdIgnored ? " Hold was locked, so every reel spun." : ""}`);
      } else {
        setBanner(null);
        setNote(`No win. Hold is open.${result.holdIgnored ? " Hold was locked, so every reel spun." : ""}`);
      }
    }, wait);
    return () => {
      window.clearTimeout(t);
      stopSound();
    };
  }, [token, used, durations]);

  function toggleHold(i: number) {
    if (!canHold) return;
    setHolds((prev) => {
      const next = [...prev];
      next[i] = !next[i];
      if (next.filter(Boolean).length > 2) next[i] = false;
      return next;
    });
  }

  async function spin() {
    if (spinning || lock.current) return;
    let result: Pull;
    if (practice) {
      result = pull(state, mask);
      if (purse < result.cost) {
        setPurse(400);
        toast("Play chips topped up. Pull again.");
        return;
      }
      setPurse((p) => p - result.cost);
    } else {
      // The bot spins, charges the spin and pays any win.
      lock.current = true;
      const res = await playHouse("/v1/games/reels", { action: "spin", hold: mask });
      const served = res.body.pull as Pull | undefined;
      if (!res.ok || !served) {
        lock.current = false;
        toast(res.error || "The spin did not go through.");
        return;
      }
      result = served;
    }
    const planned = spinPlan(state.stops, result.stops, result.usedMask);
    lock.current = true;
    job.current = { pull: result, done: false };
    setCharged(result.cost);
    setFromStops(state.stops);
    setDurations(planned.ms);
    setLaps(planned.laps);
    setState(result.state);
    setUsed(result.usedMask);
    setHolds([false, false, false]);
    setLinesOn(null);
    setBanner(null);
    setNote("Spinning…");
    setSpinning(true);
    setToken((n) => n + 1);
    const ctx = ctxOf(sound);
    if (ctx?.state === "suspended") void ctx.resume();
  }

  const grid = state.stops.map((stop, reel) => windowOf(reel, stop));

  return (
    <div className="slot-page">
      <div className={cn("slot-machine", spinning && "is-live", banner && "is-win")}>
        <header className="slot-cap">
          <div>
            <p className="slot-kicker">Three reels · middle line</p>
            <h1 className="font-wordmark">Rarible Slots</h1>
          </div>
          <div className="slot-hud">
            <span>Stack <b>{formatPts(practice ? purse : me?.points ?? 0)}</b></span>
            <span>Spin <b>{formatPts(costShown)}</b></span>
            <span>Last <b>{formatPts(lastPay)}</b></span>
          </div>
        </header>
        <div className="slot-marquee" />
        <div className="slot-body">
          <div className="slot-stage">
            <div className="slot-reels">
              {[0, 1, 2].map((reel) => (
                <Reel
                  key={reel}
                  reel={reel}
                  from={fromStops[reel]!}
                  stop={state.stops[reel]!}
                  laps={laps[reel]!}
                  spinning={spinning && (used & (1 << reel)) === 0}
                  token={token}
                  duration={durations[reel]!}
                  hot={hotRow(grid, linesOn)}
                />
              ))}
              <i className={cn("slot-line top", linesOn?.top.pay && "show")} />
              <i className={cn("slot-line mid", linesOn?.mid.pay && "show")} />
              <i className={cn("slot-line bot", linesOn?.bot.pay && "show")} />
            </div>
            {banner ? <p className="slot-banner">{banner}</p> : null}
            <div className="slot-holds">
              {[0, 1, 2].map((i) => (
                <button key={i} type="button" className={cn("slot-hold", holds[i] && canHold && "on")} disabled={!canHold} onClick={() => toggleHold(i)}>
                  Hold
                </button>
              ))}
            </div>
          </div>
          <aside className="slot-side">
            <p className="slot-side-label">This spin</p>
            <p className="slot-stake">{formatPts(costShown)}</p>
            <Button className="slot-spin" onClick={() => void spin()} disabled={spinning}>
              {spinning ? "Spinning" : "Spin"}
            </Button>
            <button type="button" className="slot-sound" onClick={() => setSound((v) => !v)}>
              {sound ? "Sound on" : "Sound off"}
            </button>
            <p className="slot-note">{note}</p>
          </aside>
        </div>
      </div>
      <section className="slot-rules">
        <h2 className="font-wordmark">How wins work</h2>
        <ul>
          <li>Each reel carries every icon once. The stop is random, so each icon has the same chance to land in the middle.</li>
          <li>Three of a kind on the gold line pays 9× to 80×. Two icons touching the center pay the pair table. The two outers with a different center pay nothing.</li>
          <li>The top and bottom rows pay too, at about one fifth. A pair there pays 1×. A spin is {BASE_BET} points. Hold after a miss is +{HOLD_FEE} a reel.</li>
          <li>A win clears Hold. After you use Hold, the next spin cannot hold.</li>
        </ul>
        <h2 className="mt-8 font-wordmark">Paytable</h2>
        <p className="mt-1 text-sm text-mute">Middle line pays full. Top and bottom pay much less. Shown as a multiple of the {BASE_BET}-point stake.</p>
        <div className="slot-pays">
          {payOrder().map((id) => (
            <article key={id} className={cn("slot-pay", id === 20 && "is-top")}>
              <img src={`/slots/${id + 1}.png`} alt="" />
              <b>{SLOT_SYMBOLS[id]!.name}</b>
              <span>Mid 3 · {THREE[id]}×</span>
              <span className="dim">Mid 2 · {PAIR[id]}×</span>
              <span className="edge">Edge 3 · {EDGE3[id]}×</span>
              <span className="edge">Edge 2 · {EDGE2[id]}×</span>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function hotRow(grid: number[][], lines: Pull["lines"] | null): boolean[][] {
  if (!lines) return [[], [], []];
  return ([0, 1, 2] as const).map((row) => {
    const name: RowName = row === 0 ? "top" : row === 1 ? "mid" : "bot";
    const hit: LineHit = lines[name];
    if (hit.pay <= 0) return [false, false, false];
    return [0, 1, 2].map((reel) => grid[reel]![row] === hit.symbol);
  });
}

function payOrder(): number[] {
  return SLOT_SYMBOLS.map((s) => s.id).sort((a, b) => THREE[b]! - THREE[a]! || b - a);
}

function Reel({
  reel,
  from,
  stop,
  laps,
  spinning,
  token,
  duration,
  hot,
}: {
  reel: number;
  from: number;
  stop: number;
  laps: number;
  spinning: boolean;
  token: number;
  duration: number;
  hot: boolean[][];
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const symbols = useMemo(() => {
    if (!spinning) return [...windowOf(reel, stop)];
    return spinStrip(reel, from, stop, laps);
  }, [reel, from, stop, laps, spinning]);

  useEffect(() => {
    const strip = stripRef.current;
    const frame = frameRef.current;
    if (!strip || !frame) return;
    const cell = frame.clientHeight / 3 || (strip.firstElementChild as HTMLElement | null)?.offsetHeight || 1;
    if (!spinning) {
      strip.style.transition = "none";
      strip.style.transform = "translate3d(0,0,0)";
      return;
    }
    const final = (symbols.length - 3) * cell;
    strip.style.transition = "none";
    strip.style.transform = "translate3d(0,0,0)";
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        strip.style.transition = `transform ${duration}ms cubic-bezier(.2,.35,.12,1)`;
        strip.style.transform = `translate3d(0,${-final}px,0)`;
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [spinning, symbols, duration, token]);

  const landed = !spinning;

  return (
    <div className="slot-frame" ref={frameRef}>
      <div className="slot-window">
        <div className="slot-strip" ref={stripRef}>
          {symbols.map((id, i) => {
            const row = landed ? i : -1;
            return (
              <div key={`${token}-${spinning ? "s" : "p"}-${i}`} className={cn("slot-sym", row >= 0 && hot[row]?.[reel] && "is-hot")}>
                <img src={`/slots/${SLOT_SYMBOLS[id]!.file}.png`} alt={SLOT_SYMBOLS[id]!.name} draggable={false} />
              </div>
            );
          })}
        </div>
      </div>
      <div className="slot-shade" />
      <div className="slot-midband" />
    </div>
  );
}

let audioCtx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;

function ctxOf(on: boolean): AudioContext | null {
  if (!on || typeof window === "undefined") return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx) audioCtx = new AC();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

function noise(ctx: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  const len = Math.floor(ctx.sampleRate * 0.04);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  noiseBuf = buf;
  return buf;
}

function tick(ctx: AudioContext, when: number, gain: number) {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 700 + Math.random() * 900;
  bp.Q.value = 0.7;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
  src.connect(bp);
  bp.connect(g);
  g.connect(ctx.destination);
  src.start(when);
  src.stop(when + 0.05);

  const o = ctx.createOscillator();
  const og = ctx.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(150 + Math.random() * 50, when);
  o.frequency.exponentialRampToValueAtTime(48, when + 0.05);
  og.gain.setValueAtTime(gain * 0.45, when);
  og.gain.exponentialRampToValueAtTime(0.0001, when + 0.06);
  o.connect(og);
  og.connect(ctx.destination);
  o.start(when);
  o.stop(when + 0.07);
}

function clack(ctx: AudioContext) {
  const when = ctx.currentTime;
  tick(ctx, when, 0.32);
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(110, when);
  o.frequency.exponentialRampToValueAtTime(42, when + 0.12);
  g.gain.setValueAtTime(0.22, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.16);
  o.connect(g);
  g.connect(ctx.destination);
  o.start(when);
  o.stop(when + 0.18);
}

function arm(ctx: AudioContext) {
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  const f = ctx.createBiquadFilter();
  o.type = "sawtooth";
  f.type = "lowpass";
  f.frequency.setValueAtTime(1600, t);
  f.frequency.exponentialRampToValueAtTime(220, t + 0.18);
  o.frequency.setValueAtTime(280, t);
  o.frequency.exponentialRampToValueAtTime(70, t + 0.18);
  g.gain.setValueAtTime(0.09, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  o.connect(f);
  f.connect(g);
  g.connect(ctx.destination);
  o.start(t);
  o.stop(t + 0.22);
}

function startReelSpin(enabled: { current: boolean }, reelMs: number[], heldMask: number): () => void {
  const ctx = ctxOf(enabled.current);
  if (!ctx) return () => {};
  arm(ctx);
  const live = [0, 1, 2].filter((i) => (heldMask & (1 << i)) === 0);
  if (live.length === 0) return () => {};
  const started = performance.now();
  const stopTimers = live.map((i) =>
    window.setTimeout(() => {
      if (!enabled.current) return;
      const c = ctxOf(true);
      if (c) clack(c);
    }, reelMs[i]!),
  );
  let timer = 0;
  let dead = false;
  const step = () => {
    if (dead || !enabled.current) return;
    const elapsed = performance.now() - started;
    const still = live.filter((i) => elapsed < reelMs[i]! - 30);
    if (still.length === 0) return;
    const longest = Math.max(...still.map((i) => reelMs[i]!));
    const remain = longest - elapsed;
    const base = still.length >= 3 ? 46 : still.length === 2 ? 68 : 92;
    const gap = remain < 360 ? base + (360 - remain) * 0.22 : base;
    const c = ctxOf(true);
    if (c && c.state === "running") tick(c, c.currentTime, 0.13 + still.length * 0.025);
    timer = window.setTimeout(step, gap);
  };
  timer = window.setTimeout(step, 30);
  return () => {
    dead = true;
    window.clearTimeout(timer);
    stopTimers.forEach((id) => window.clearTimeout(id));
  };
}

function blip(on: boolean, freq: number, dur: number) {
  const ctx = ctxOf(on);
  if (!ctx) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.7), t + dur);
  g.gain.setValueAtTime(0.12, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function chime(on: boolean, big: boolean) {
  const ctx = ctxOf(on);
  if (!ctx) return;
  const notes = big ? [523, 659, 784, 1046] : [392, 523, 659];
  notes.forEach((f, i) => {
    const t = ctx.currentTime + i * 0.09;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(big ? 0.18 : 0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 0.28 : 0.18));
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.32);
  });
}
