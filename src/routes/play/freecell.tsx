import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/bits";
import { useCardDrag } from "@/components/card-drag";
import { PlayingCard } from "@/components/playing-card";
import { OpenToAll, PauseNote, Shell, usePractice } from "@/components/shell";
import { cn } from "@/lib/cn";
import { dealFreeCell, freeCellStuck, freeCellWon, moveFreeCell, sendFreeHome, type FreeCellState, type PileCard } from "@/lib/solitaire";
import { useFloor } from "@/lib/store";
import { useGameRun } from "@/lib/floor-api";
import { unsaved } from "@/lib/guest";

export const Route = createFileRoute("/play/freecell")({ component: Page });

type From = { zone: "col"; col: number; index: number } | { zone: "cell"; cell: number } | null;
type To = { zone: "col"; col: number } | { zone: "cell" } | { zone: "found" };

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Eight columns · four cells</p>
      <h1 className="mt-1 font-wordmark text-4xl">FreeCell</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">Every card is face up. Build home by suit. Drag a run, or tap a card and then a cell, column, or home. A clear pays 80.</p>
      <PauseNote />
      <OpenToAll>
        <Game />
      </OpenToAll>
    </Shell>
  );
}

function Game() {
  useGameRun("FreeCell clear");
  const practice = usePractice();
  const [g, setG] = useState<FreeCellState>(() => dealFreeCell());
  const [from, setFrom] = useState<From>(null);
  const [paid, setPaid] = useState(false);
  const [moves, setMoves] = useState(0);
  const [note, setNote] = useState("Drag a card. Empty cells let you move a longer run.");
  const [past, setPast] = useState<FreeCellState[]>([]);
  const [cardH, setCardH] = useState(150);
  const boardRef = useRef<HTMLDivElement>(null);
  const gRef = useRef(g);
  const fromRef = useRef(from);
  gRef.current = g;
  fromRef.current = from;

  const api = useRef({
    canDrag: (el: HTMLElement) => !!el.dataset.from,
    stackFrom: (el: HTMLElement) => {
      if (el.dataset.from !== "col" || !el.parentElement) return [el];
      const all = [...el.parentElement.querySelectorAll<HTMLElement>(".drag-card")];
      const i = all.indexOf(el);
      return i < 0 ? [el] : all.slice(i);
    },
    onDrop: (el: HTMLElement, _x: number, _y: number, under: Element | null) => {
      const src = readFrom(el);
      const dest = readTo(under);
      if (src && dest) play(src, dest);
    },
    onTap: (el: HTMLElement, dbl: boolean) => {
      const src = readFrom(el);
      if (!src) return;
      if (dbl) {
        play(src, { zone: "found" });
        return;
      }
      const current = fromRef.current;
      if (current) {
        const dest = readTo(el);
        if (dest && !same(current, src)) {
          play(current, dest);
          return;
        }
        setFrom(null);
        return;
      }
      setFrom(src);
      setNote("Tap a free cell, a column, or home.");
    },
  });
  useCardDrag(api);

  useLayoutEffect(() => {
    const root = boardRef.current;
    if (!root) return;
    const measure = () => {
      const col = root.querySelector(".fc-col") as HTMLElement | null;
      const w = Math.max(32, col?.clientWidth || 40);
      setCardH(Math.round(w * 1.5));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);

  const won = freeCellWon(g);
  const stuck = useMemo(() => !won && freeCellStuck(g), [g, won]);
  const overRef = useRef(false);
  overRef.current = won || stuck;

  useEffect(() => {
    if (!won || paid) return;
    setPaid(true);
    if (practice) {
      unsaved("Cleared, but it earned no points.");
      return;
    }
    const res = useFloor.getState().movePoints("me", 80, "FreeCell clear", "earn");
    toast(res.ok ? "+80 FreeCell" : (res.note ?? "No points"));
  }, [won, paid, practice]);

  function play(src: NonNullable<From>, dest: To) {
    if (overRef.current) return;
    const next = moveFreeCell(gRef.current, src, dest);
    if (!next) {
      setNote("That does not play. A run builds down, one rank at a time, and the colors have to alternate.");
      return;
    }
    setPast((p) => [...p.slice(-39), gRef.current]);
    setG(next);
    setFrom(null);
    setMoves((n) => n + 1);
    setNote(freeCellWon(next) ? "Board clear." : "Build down. Aces start the home piles.");
  }

  const home = g.foundations.reduce((n, p) => n + p.length, 0);

  return (
    <div className="mt-4 flex flex-col">
      <div className="sol-controls">
        <Button
          onClick={() => {
            setG(dealFreeCell());
            setFrom(null);
            setPaid(false);
            setMoves(0);
            setPast([]);
            setNote("New deal.");
          }}
        >
          New deal
        </Button>
        <Button
          variant="ghost"
          disabled={past.length === 0}
          onClick={() => {
            const prev = past[past.length - 1];
            if (!prev) return;
            setPast((p) => p.slice(0, -1));
            setG(prev);
            setFrom(null);
            setMoves((n) => Math.max(0, n - 1));
          }}
        >
          Undo
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            const next = sendFreeHome(g);
            if (next === g) {
              setNote("Nothing is waiting to go home.");
              return;
            }
            setPast((p) => [...p.slice(-39), g]);
            setG(next);
            setFrom(null);
            setMoves((n) => n + 1);
          }}
        >
          Send home
        </Button>
        <span className="ml-auto text-xs text-mute">
          Moves <b className="text-volt">{moves}</b> · Home <b className="text-volt">{home}/52</b>
        </span>
      </div>
      <p className="order-1 mb-2 min-h-5 text-sm text-mute">{note}</p>
      <section className="fc-felt order-2">
        <div className="fc-board" ref={boardRef}>
          <div className="fc-top">
            {g.cells.map((c, i) => (
              <div key={i} className="fc-slot" data-to="cell" onClick={(e) => {
              if ((e.target as HTMLElement).closest(".drag-card")) return;
              if (from) play(from, { zone: "cell" });
            }}>
                {c ? (
                  <div className={cn("drag-card", from?.zone === "cell" && from.cell === i && "is-sel")} data-from="cell" data-cell={i} style={{ position: "absolute", inset: 0 }} data-to="cell">
                    <PlayingCard card={c} className="fill" selected={from?.zone === "cell" && from.cell === i} />
                  </div>
                ) : (
                  "+"
                )}
              </div>
            ))}
            <div />
            {g.foundations.map((pile, i) => {
              const top = pile[pile.length - 1];
              return (
                <div key={i} className="fc-slot" data-to="found" onClick={() => from && play(from, { zone: "found" })}>
                  {top ? <PlayingCard card={top} className="fill" /> : "A"}
                </div>
              );
            })}
          </div>
          <div className="fc-cols">
            {g.columns.map((pile, col) => {
              const step = Math.round(cardH * 0.24);
              const height = pile.length ? (pile.length - 1) * step + cardH : cardH;
              return (
                <div key={col} className="fc-col" style={{ height }} data-to="col" data-index={col} onClick={(e) => {
                if ((e.target as HTMLElement).closest(".drag-card, button")) return;
                if (from) play(from, { zone: "col", col });
              }}>
                  {pile.length === 0 ? (
                    <button type="button" className="fc-slot" style={{ height: cardH }} data-to="col" data-index={col} onClick={() => from && play(from, { zone: "col", col })}>
                      +
                    </button>
                  ) : null}
                  {pile.map((card, index) => (
                    <CardButton key={`${col}-${index}`} card={card} col={col} index={index} top={index * step} height={cardH} selected={from?.zone === "col" && from.col === col && from.index === index} />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </section>
      {won ? <p className="mt-3 font-wordmark text-2xl text-volt">Clear.</p> : null}
      {won || stuck ? (
        <div className="sol-end">
          <div className="sheet">
            <p className="text-xs font-semibold uppercase tracking-widest text-volt">{stuck ? "Board locked" : "FreeCell"}</p>
            <h2 className="mt-2 font-wordmark text-4xl uppercase">{stuck ? "No moves" : "Clear"}</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm text-mute">
              {stuck ? "No card can be built or sent home. This deal is over." : "Every suit is home."}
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
                    setFrom(null);
                    setMoves((n) => Math.max(0, n - 1));
                  }}
                >
                  Undo
                </Button>
              ) : null}
              <Button
                onClick={() => {
                  setG(dealFreeCell());
                  setFrom(null);
                  setPaid(false);
                  setMoves(0);
                  setPast([]);
                  setNote("New deal.");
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

function CardButton({
  card,
  col,
  index,
  top,
  height,
  selected,
}: {
  card: PileCard;
  col: number;
  index: number;
  top: number;
  height: number;
  selected: boolean;
}) {
  return (
    <div className={cn("fc-card drag-card", selected && "is-sel")} data-from="col" data-col={col} data-index={index} style={{ top, height, zIndex: index + 1 }}>
      <PlayingCard card={card} className="fill" selected={selected} />
    </div>
  );
}

function readFrom(el: HTMLElement): From {
  if (el.dataset.from === "cell") return { zone: "cell", cell: Number(el.dataset.cell) };
  if (el.dataset.from === "col") return { zone: "col", col: Number(el.dataset.col), index: Number(el.dataset.index) };
  return null;
}

function readTo(el: Element | null): To | null {
  const z = el?.closest("[data-to]");
  if (!z) return null;
  const to = z.getAttribute("data-to");
  if (to === "cell") return { zone: "cell" };
  if (to === "found") return { zone: "found" };
  if (to === "col") return { zone: "col", col: Number(z.getAttribute("data-index")) };
  return null;
}

function same(a: From, b: From): boolean {
  if (!a || !b || a.zone !== b.zone) return false;
  if (a.zone === "cell" && b.zone === "cell") return a.cell === b.cell;
  if (a.zone === "col" && b.zone === "col") return a.col === b.col && a.index === b.index;
  return false;
}
