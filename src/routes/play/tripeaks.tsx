import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/bits";
import { PlayingCard } from "@/components/playing-card";
import { OpenToAll, PauseNote, Shell, usePractice } from "@/components/shell";
import { cn } from "@/lib/cn";
import { dealTri, triAdjacent, triFree, triPositions, triStuck, type TriState } from "@/lib/solitaire";
import { useFloor } from "@/lib/store";
import { useGameRun } from "@/lib/floor-api";
import { unsaved } from "@/lib/guest";

export const Route = createFileRoute("/play/tripeaks")({ component: Page });

const POS = triPositions();

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Three peaks</p>
      <h1 className="mt-1 font-wordmark text-4xl">TriPeaks Solitaire</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">Clear a free card one rank off the waste. Aces wrap to kings. A clear pays 50.</p>
      <PauseNote />
      <OpenToAll>
        <Game />
      </OpenToAll>
    </Shell>
  );
}

function Game() {
  useGameRun("TriPeaks clear");
  const practice = usePractice();
  const [g, setG] = useState<TriState>(() => dealTri());
  const [paid, setPaid] = useState(false);
  const [past, setPast] = useState<TriState[]>([]);
  const [note, setNote] = useState("A free card is one rank higher or lower than the waste.");
  const boardRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 86, h: 122, sx: 80, sy: 46, boardH: 280 });

  useLayoutEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const measure = () => {
      const width = Math.max(280, el.clientWidth || 320);
      const cardW = Math.max(34, Math.min(78, Math.floor(width / 10.2)));
      const cardH = Math.round(cardW * 1.5);
      const stepX = (width - cardW) / 9;
      const stepY = Math.round(cardH * 0.38);
      setBox({ w: cardW, h: cardH, sx: stepX, sy: stepY, boardH: stepY * 3 + cardH + 12 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const done = g.removed.every(Boolean);
  const stuck = useMemo(() => triStuck(g), [g]);
  const overRef = useRef(false);
  overRef.current = done || stuck;

  useEffect(() => {
    if (!done || paid) return;
    setPaid(true);
    if (practice) {
      unsaved("Cleared, but it earned no points.");
      return;
    }
    const res = useFloor.getState().movePoints("me", 50, "TriPeaks clear", "earn");
    toast(res.ok ? "+50 TriPeaks" : (res.note ?? "No points"));
  }, [done, paid, practice]);

  function draw() {
    if (overRef.current) return;
    if (g.stock.length === 0) {
      setNote("The stock is empty.");
      return;
    }
    setPast((p) => [...p.slice(-39), g]);
    const stock = g.stock.slice();
    const waste = stock.pop() ?? null;
    setG({ ...g, stock, waste, streak: 0 });
    setNote("Streak reset.");
  }

  function take(i: number) {
    if (overRef.current) return;
    const card = g.tableau[i];
    if (!card || !triFree(g.removed, i) || !g.waste || !triAdjacent(card.r, g.waste.r)) {
      setNote("That card is not free, or it is not one rank off the waste.");
      return;
    }
    setPast((p) => [...p.slice(-39), g]);
    const removed = g.removed.slice();
    removed[i] = true;
    const streak = g.streak + 1;
    const next = { ...g, removed, waste: card, cleared: g.cleared + 1, streak, score: g.score + 15 * streak };
    setG(next);
    setNote(streak > 1 ? `Streak ${streak}.` : "Nice.");
  }

  const left = g.removed.filter((r) => !r).length;

  return (
    <div className="mt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button
          onClick={() => {
            setG(dealTri());
            setPaid(false);
            setPast([]);
            setNote("New peaks.");
          }}
        >
          Deal
        </Button>
        <Button
          variant="ghost"
          disabled={!past.length}
          onClick={() => {
            const prev = past[past.length - 1];
            if (!prev) return;
            setPast((p) => p.slice(0, -1));
            setG(prev);
          }}
        >
          Undo
        </Button>
        <span className="ml-auto text-xs text-mute">
          Score <b className="text-volt">{g.score}</b> · Streak <b className="text-volt">{g.streak}</b> · Left <b className="text-volt">{left}</b>
        </span>
      </div>
      <div className="tp-felt">
        <div className="tp-peaks" ref={boardRef} style={{ height: box.boardH, minHeight: box.boardH }}>
          {POS.map((p, i) =>
            g.removed[i] ? null : (
              <button
                key={i}
                type="button"
                className={cn("tp-card", triFree(g.removed, i) && "free")}
                style={{ left: p.x * box.sx, top: p.y * box.sy, width: box.w, height: box.h, zIndex: 10 + p.y }}
                onClick={() => take(i)}
              >
                <PlayingCard card={g.tableau[i]} down={!triFree(g.removed, i)} className="fill" />
              </button>
            ),
          )}
        </div>
        <div className="tp-hands">
          <button type="button" className={cn("tp-stock", g.stock.length === 0 && "empty")} onClick={draw} aria-label="Turn stock">
            {g.stock.length > 0 ? <PlayingCard down className="fill" /> : null}
            <span className="stock-count">{g.stock.length}</span>
          </button>
          <div className="tp-waste">{g.waste ? <PlayingCard card={g.waste} className="fill" /> : null}</div>
        </div>
      </div>
      <p className="mt-2 min-h-5 text-sm text-mute">{note}</p>
      {done ? <p className="mt-2 font-wordmark text-2xl text-volt">Peaks clear.</p> : null}
      {done || stuck ? (
        <div className="sol-end">
          <div className="sheet">
            <p className="text-xs font-semibold uppercase tracking-widest text-volt">{stuck ? "No moves left" : "Three peaks"}</p>
            <h2 className="mt-2 font-wordmark text-4xl uppercase">{stuck ? "Deal over" : "Clear"}</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm text-mute">
              {stuck ? "The stock is empty and no free card is one rank off the waste." : "Every peak is down."}
            </p>
            <div className="mt-4 flex justify-center gap-2">
              {stuck && past.length > 0 ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    const prev = past[past.length - 1];
                    if (!prev) return;
                    setPast((p) => p.slice(0, -1));
                    setG(prev);
                  }}
                >
                  Undo
                </Button>
              ) : null}
              <Button
                onClick={() => {
                  setG(dealTri());
                  setPaid(false);
                  setPast([]);
                  setNote("New peaks.");
                }}
              >
                Deal again
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
