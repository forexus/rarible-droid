import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/bits";
import { useCardDrag } from "@/components/card-drag";
import { PlayingCard } from "@/components/playing-card";
import { OpenToAll, PauseNote, Shell, usePractice } from "@/components/shell";
import { SUIT_LABEL } from "@/lib/cards";
import { cn } from "@/lib/cn";
import {
  applyKlondike,
  dealKlondike,
  drawStock,
  klondikeStuck,
  klondikeWon,
  sendHome,
  type Klondike,
  type PileCard,
  type Sel,
} from "@/lib/solitaire";
import { useFloor } from "@/lib/store";
import { useGameRun } from "@/lib/floor-api";
import { unsaved } from "@/lib/guest";

export const Route = createFileRoute("/play/klondike")({ component: Page });

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Klondike · drag a run</p>
      <h1 className="mt-1 font-wordmark text-4xl">Solitaire</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">Build ace to king. Runs go down in alternating colors. Drag cards, or tap then tap a column. Double-click sends a card home. A clear pays 60.</p>
      <PauseNote />
      <OpenToAll>
        <Game />
      </OpenToAll>
    </Shell>
  );
}

function tops(pile: PileCard[], h: number) {
  const top: number[] = [];
  let y = 0;
  pile.forEach((card, i) => {
    top.push(y);
    if (i < pile.length - 1) y += card.up ? Math.round(h * 0.28) : Math.max(16, Math.round(h * 0.16));
  });
  return { top, height: Math.max(h, (pile.length ? y : 0) + h) };
}

function Game() {
  useGameRun("Klondike clear");
  const practice = usePractice();
  const [g, setG] = useState<Klondike>(() => dealKlondike(1));
  const [sel, setSel] = useState<Sel>(null);
  const [paid, setPaid] = useState(false);
  const [moves, setMoves] = useState(0);
  const [note, setNote] = useState("Drag a face-up run onto a column or a foundation.");
  const [past, setPast] = useState<Klondike[]>([]);
  const [cardH, setCardH] = useState(180);
  const boardRef = useRef<HTMLDivElement>(null);
  const gRef = useRef(g);
  const selRef = useRef(sel);
  gRef.current = g;
  selRef.current = sel;
  const api = useRef({
    canDrag: (el: HTMLElement) => el.dataset.from != null && !el.dataset.locked,
    stackFrom: (el: HTMLElement) => {
      if (el.dataset.from !== "tab" || !el.parentElement) return [el];
      const all = [...el.parentElement.querySelectorAll<HTMLElement>(".drag-card")];
      const i = all.indexOf(el);
      return i < 0 ? [el] : all.slice(i);
    },
    onDrop: (el: HTMLElement, _x: number, _y: number, under: Element | null) => {
      const from = readSel(el);
      const dest = zoneOf(under);
      if (!from || !dest) return;
      play(from, dest);
    },
    onTap: (el: HTMLElement, dbl: boolean) => {
      const from = readSel(el);
      if (!from) return;
      if (dbl) {
        play(from, { zone: "found" });
        return;
      }
      const current = selRef.current;
      if (current) {
        const dest = zoneOf(el);
        if (dest && !sameSel(current, from)) {
          play(current, dest);
          return;
        }
        setSel(null);
        return;
      }
      setSel(from);
      setNote("Tap a column or foundation.");
    },
  });
  useCardDrag(api);

  useLayoutEffect(() => {
    const root = boardRef.current;
    if (!root) return;
    const measure = () => {
      const col = root.querySelector(".salon-col") as HTMLElement | null;
      const colW = Math.max(36, col?.clientWidth || 48);
      setCardH(Math.round(colW * 1.5));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);

  const won = klondikeWon(g);
  const stuck = useMemo(() => !won && klondikeStuck(g), [g, won]);
  const overRef = useRef(false);
  overRef.current = won || stuck;

  useEffect(() => {
    if (!won || paid) return;
    setPaid(true);
    if (practice) {
      unsaved("Cleared, but it earned no points.");
      return;
    }
    const res = useFloor.getState().movePoints("me", 60, "Klondike clear", "earn");
    toast(res.ok ? "+60 Klondike" : (res.note ?? "No points"));
  }, [won, paid, practice]);

  function commit(next: Klondike | null, quiet = false) {
    if (overRef.current) return false;
    if (!next || next === gRef.current) {
      if (!quiet) setNote("That does not play.");
      return false;
    }
    setPast((p) => [...p.slice(-39), gRef.current]);
    setG(next);
    setSel(null);
    setMoves((n) => n + 1);
    setNote(klondikeWon(next) ? "Deck clear." : "Drag a run, or double-click a card to send it home.");
    return true;
  }

  function play(from: Sel, dest: { zone: "found" } | { zone: "tab"; col: number }) {
    commit(applyKlondike(gRef.current, from, dest));
  }

  function deal(draw: 1 | 3) {
    setG(dealKlondike(draw));
    setSel(null);
    setPaid(false);
    setMoves(0);
    setPast([]);
    setNote(draw === 3 ? "Draw 3. Build the four suits." : "Draw 1. Build the four suits.");
  }

  const home = g.foundations.reduce((n, p) => n + p.length, 0);
  const wasteShow = g.waste.slice(-g.draw);

  return (
    <div className="mt-4 flex flex-col">
      <div className="sol-controls">
        <Button
          onClick={() => {
            if (moves > 0 && !klondikeWon(g) && !window.confirm("Deal a new game? This one will be abandoned.")) return;
            deal(g.draw);
          }}
        >
          New game
        </Button>
        <div className="inline-flex overflow-hidden rounded-lg border border-line">
          {([1, 3] as const).map((n) => (
            <button
              key={n}
              type="button"
              className={cn("min-h-11 px-3 text-sm font-semibold", g.draw === n ? "bg-volt text-ink" : "text-mute")}
              onClick={() => {
                if (g.draw === n) return;
                if (moves > 0 && !window.confirm(`Start a new draw ${n} game?`)) return;
                deal(n);
              }}
            >
              Draw {n}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          onClick={() => {
            const prev = past[past.length - 1];
            if (!prev) return;
            setPast((p) => p.slice(0, -1));
            setG(prev);
            setSel(null);
            setMoves((n) => Math.max(0, n - 1));
          }}
          disabled={past.length === 0}
        >
          Undo
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            const from = hint(g);
            if (!from) {
              setNote("No hint. Try the stock.");
              return;
            }
            setSel(from.sel);
            setNote(from.text);
          }}
        >
          Hint
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            const next = sendHome(g);
            if (next === g) {
              setNote("Nothing is waiting to go home.");
              return;
            }
            commit(next);
          }}
        >
          Send home
        </Button>
        <span className="ml-auto text-xs text-mute">
          Home <b className="text-volt">{home}/52</b> · Moves <b className="text-volt">{moves}</b>
        </span>
      </div>
      <p className="order-1 mb-2 min-h-5 text-sm text-mute">{note}</p>
      <div className="salon-felt order-2">
        <div className="salon-board" ref={boardRef}>
          <div className="salon-top">
            <button type="button" className="salon-slot" onClick={() => commit(drawStock(g), true) || setNote(g.stock.length || g.waste.length ? "Stock turned." : "Stock is empty.")}>
              {g.stock.length ? (
                <>
                  <PlayingCard down className="fill" />
                  <span className="stock-count">{g.stock.length}</span>
                </>
              ) : (
                <span style={{ fontSize: 16 }}>{g.waste.length ? "Turn" : ""}</span>
              )}
            </button>
            <div className="salon-waste">
              {wasteShow.map((card, i) => {
                const real = g.waste.length - wasteShow.length + i;
                const playable = real === g.waste.length - 1;
                return (
                  <div
                    key={`${card.r}-${card.s}-${real}`}
                    className={cn("salon-card drag-card", playable && sel?.zone === "waste" && "is-sel")}
                    style={{ left: i * 28, zIndex: i + 1, position: "absolute" }}
                    data-from={playable ? "waste" : undefined}
                  >
                    <PlayingCard card={card} className="fill" selected={playable && sel?.zone === "waste"} />
                  </div>
                );
              })}
            </div>
            <div />
            <div className="salon-founds contents">
              {g.foundations.map((pile, suit) => {
                const top = pile[pile.length - 1];
                return (
                  <div
                    key={suit}
                    className="found-pile salon-slot"
                    style={{ position: "relative", color: suit === 1 || suit === 2 ? "#c4161c" : "#f4ead8" }}
                    data-zone="found"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (sel) play(sel, { zone: "found" });
                    }}
                  >
                    {top ? (
                      <div className={cn("drag-card", sel?.zone === "found" && sel.suit === suit && "is-sel")} data-from="found" data-suit={suit} style={{ position: "absolute", inset: 0 }}>
                        <PlayingCard card={top} className="fill" selected={sel?.zone === "found" && sel.suit === suit} />
                      </div>
                    ) : (
                      SUIT_LABEL[suit]
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="salon-cols">
            {g.tableau.map((pile, col) => {
              const lay = tops(pile, cardH);
              return (
                <div key={col} className="salon-col" data-zone="tab" data-col={col} style={{ height: lay.height }} onClick={(e) => {
                if ((e.target as HTMLElement).closest(".drag-card, button")) return;
                if (sel) play(sel, { zone: "tab", col });
              }}>
                  {pile.length === 0 ? (
                    <button type="button" className="salon-slot" style={{ height: cardH }} data-zone="tab" data-col={col} onClick={() => sel && play(sel, { zone: "tab", col })}>
                      K
                    </button>
                  ) : null}
                  {pile.map((card, index) => (
                    <div
                      key={`${col}-${index}-${card.r}-${card.s}`}
                      className={cn("salon-card", card.up && "drag-card", sel?.zone === "tab" && sel.col === col && index >= sel.index && "is-sel")}
                      data-from={card.up ? "tab" : undefined}
                      data-col={col}
                      data-index={index}
                      data-zone="tab"
                      style={{ top: lay.top[index], height: cardH, zIndex: index + 1 }}
                    >
                      <PlayingCard card={card} down={!card.up} className="fill" />
                      {index === 0 && pile.some((c) => !c.up) ? <span className="buried">{pile.filter((c) => !c.up).length}</span> : null}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {won ? <p className="order-4 mt-3 font-wordmark text-2xl text-volt">Patience.</p> : null}
      {won || stuck ? (
        <div className="sol-end order-4">
          <div className="sheet">
            <p className="text-xs font-semibold uppercase tracking-widest text-volt">{stuck ? "No moves left" : "Deck clear"}</p>
            <h2 className="mt-2 font-wordmark text-4xl uppercase">{stuck ? "Deal over" : "Patience"}</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm text-mute">
              {stuck
                ? "Nothing left builds, and turning the stock does not open a card. This deal is over."
                : "All four suits are home, ace to king."}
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
                    setSel(null);
                    setMoves((n) => Math.max(0, n - 1));
                  }}
                >
                  Undo
                </Button>
              ) : null}
              <Button onClick={() => deal(g.draw)}>Deal again</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function readSel(el: HTMLElement): Sel {
  const from = el.dataset.from;
  if (from === "waste") return { zone: "waste" };
  if (from === "tab") return { zone: "tab", col: Number(el.dataset.col), index: Number(el.dataset.index) };
  if (from === "found") return { zone: "found", suit: Number(el.dataset.suit) };
  return null;
}

function zoneOf(el: Element | null): { zone: "found" } | { zone: "tab"; col: number } | null {
  const z = el?.closest("[data-zone]");
  if (!z) return null;
  const zone = z.getAttribute("data-zone");
  if (zone === "found") return { zone: "found" };
  if (zone === "tab") return { zone: "tab", col: Number(z.getAttribute("data-col")) };
  return null;
}

function sameSel(a: Sel, b: Sel): boolean {
  if (!a || !b) return false;
  if (a.zone !== b.zone) return false;
  if (a.zone === "tab" && b.zone === "tab") return a.col === b.col && a.index === b.index;
  if (a.zone === "found" && b.zone === "found") return a.suit === b.suit;
  return a.zone === "waste";
}

function hint(g: Klondike): { sel: Sel; text: string } | null {
  if (g.waste.length && applyKlondike(g, { zone: "waste" }, { zone: "found" })) return { sel: { zone: "waste" }, text: "The waste card can go home." };
  for (let col = 0; col < 7; col++) {
    if (g.waste.length && applyKlondike(g, { zone: "waste" }, { zone: "tab", col })) return { sel: { zone: "waste" }, text: `Play the waste onto column ${col + 1}.` };
  }
  for (let col = 0; col < 7; col++) {
    const pile = g.tableau[col]!;
    for (let index = 0; index < pile.length; index++) {
      if (!pile[index]!.up) continue;
      const sel: Sel = { zone: "tab", col, index };
      if (index === pile.length - 1 && applyKlondike(g, sel, { zone: "found" })) return { sel, text: `Column ${col + 1} can send a card home.` };
      for (let to = 0; to < 7; to++) {
        if (to !== col && applyKlondike(g, sel, { zone: "tab", col: to })) return { sel, text: `Move column ${col + 1} onto column ${to + 1}.` };
      }
    }
  }
  if (g.stock.length || g.waste.length) return null;
  return null;
}
