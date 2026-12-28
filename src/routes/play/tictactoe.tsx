import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/bits";
import { PlayingCard } from "@/components/playing-card";
import { OpenToAll, PauseNote, Shell, usePractice } from "@/components/shell";
import { formatPts, freshDeck, shuffle } from "@/lib/cards";
import { cn } from "@/lib/cn";
import { score5 } from "@/lib/poker";
import { useMe } from "@/lib/store";
import { playHouse } from "@/lib/floor-api";
import type { Card } from "@/lib/types";

export const Route = createFileRoute("/play/tictactoe")({ component: Page });

const STAKES = [10, 25, 50, 100] as const;
const REVEAL = [1, 5, 7, 3, 2, 8, 6, 0, 4];
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
const LINE_NAME = ["top row", "middle row", "bottom row", "left column", "center column", "right column", "diagonal", "diagonal"];

type Phase = "idle" | "you" | "reply" | "done";
type Seat = { name: string; hole: [Card, Card]; folded: boolean; put: number };
type Made = { score: number; name: string; line: number };
type Table = {
  cells: Card[];
  open: number;
  seats: [Seat, Seat, Seat];
  pot: number;
  street: number;
  phase: Phase;
  stake: number;
  note: string;
  winLine: number | null;
  hands: Array<Made | null>;
  payout: number;
};

function up(open: number, cell: number) {
  return REVEAL.indexOf(cell) < open;
}

function bestLine(hole: [Card, Card], cells: Card[], open: number): Made | null {
  let best: Made | null = null;
  LINES.forEach((line, i) => {
    if (line.some((cell) => !up(open, cell))) return;
    const scored = score5([hole[0], hole[1], cells[line[0]!]!, cells[line[1]!]!, cells[line[2]!]!]);
    if (!best || scored.score > best.score) best = { ...scored, line: i };
  });
  return best;
}

function holeStrength(hole: [Card, Card]) {
  const rank = (card: Card) => (card.r === 1 ? 14 : card.r);
  const a = rank(hole[0]);
  const b = rank(hole[1]);
  if (a === b) return 200 + a;
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return hi * 2 + lo / 10 + (hole[0].s === hole[1].s ? 18 : 0) + (hi - lo <= 2 ? 8 : 0);
}

function botChoice(hole: [Card, Card], cells: Card[], open: number, facing: boolean): "fold" | "call" | "bet" | "check" {
  const made = bestLine(hole, cells, open);
  if (made) {
    const weak = made.name === "High card";
    if (facing) return weak ? "fold" : "call";
    return weak ? "check" : "bet";
  }
  const strength = holeStrength(hole);
  if (facing) return strength >= 24 ? "call" : "fold";
  return strength >= 36 ? "bet" : "check";
}

function liveCount(seats: Seat[]) {
  return seats.filter((seat) => !seat.folded).length;
}

function showHands(table: Table, open = table.open) {
  return table.seats.map((seat) => (seat.folded ? null : bestLine(seat.hole, table.cells, open)));
}

function finishFolded(table: Table): Table {
  const hands = showHands({ ...table, open: 9 }, 9);
  const yours = hands[0];
  return {
    ...table,
    open: 9,
    phase: "done",
    hands,
    winLine: yours?.line ?? null,
    note: "The table folded. The pot is yours.",
    payout: table.pot,
  };
}

function showdown(table: Table): Table {
  const hands = showHands({ ...table, open: 9 }, 9);
  let best = -1;
  for (const hand of hands) if (hand && hand.score > best) best = hand.score;
  const winners = hands.flatMap((hand, index) => (hand && hand.score === best ? [index] : []));
  const youWin = winners.includes(0);
  const share = youWin ? Math.floor(table.pot / winners.length) + (table.pot % winners.length) : 0;
  const lead = hands[youWin ? 0 : winners[0]!]!;
  const who = winners.map((index) => table.seats[index]!.name).join(" and ");
  const note = youWin
    ? winners.length === 1
      ? `You win with ${lead.name} on the ${LINE_NAME[lead.line]}.`
      : `Split. ${lead.name} on the ${LINE_NAME[lead.line]}.`
    : `${who} wins with ${lead.name} on the ${LINE_NAME[lead.line]}.`;
  return { ...table, open: 9, phase: "done", hands, winLine: lead.line, note, payout: share };
}

function afterStreet(table: Table): Table {
  if (table.seats[0]?.folded) return { ...table, phase: "done", note: "You folded.", payout: 0 };
  if (liveCount(table.seats) === 1) return finishFolded(table);
  if (table.street >= 3) return showdown(table);
  const street = table.street + 1;
  const open = table.open + 3;
  const note = street === 1 ? "Three cards up. Check or bet." : street === 2 ? "Six cards. The right column is live." : "Center card is up. Last action.";
  return { ...table, street, open, phase: "you", note, payout: 0 };
}

function applyBet(table: Table): Table {
  const seats = table.seats.map((seat) => ({ ...seat })) as [Seat, Seat, Seat];
  seats[0].put += table.stake;
  let pot = table.pot + table.stake;
  for (let i = 1; i < 3; i++) {
    const seat = seats[i]!;
    if (seat.folded) continue;
    if (botChoice(seat.hole, table.cells, table.open, true) === "fold") seat.folded = true;
    else {
      seat.put += table.stake;
      pot += table.stake;
    }
  }
  return afterStreet({ ...table, seats, pot });
}

function applyCheck(table: Table): Table {
  const seats = table.seats.map((seat) => ({ ...seat })) as [Seat, Seat, Seat];
  let pot = table.pot;
  let bettor = -1;
  for (const i of [1, 2]) {
    const seat = seats[i]!;
    if (seat.folded) continue;
    const facing = bettor >= 0;
    const choice = botChoice(seat.hole, table.cells, table.open, facing);
    if (choice === "fold") seat.folded = true;
    else if (choice === "bet") {
      bettor = i;
      seat.put += table.stake;
      pot += table.stake;
    } else if (facing && choice === "call") {
      seat.put += table.stake;
      pot += table.stake;
    }
  }
  if (bettor === 2 && !seats[1]!.folded) {
    const choice = botChoice(seats[1]!.hole, table.cells, table.open, true);
    if (choice === "fold") seats[1]!.folded = true;
    else {
      seats[1]!.put += table.stake;
      pot += table.stake;
    }
  }
  if (bettor >= 0) return { ...table, seats, pot, phase: "reply", note: `${seats[bettor]!.name} bets ${formatPts(table.stake)}. Call or fold.` };
  return afterStreet({ ...table, seats, pot });
}

function applyCall(table: Table): Table {
  const seats = table.seats.map((seat) => ({ ...seat })) as [Seat, Seat, Seat];
  seats[0].put += table.stake;
  return afterStreet({ ...table, seats, pot: table.pot + table.stake });
}

function applyFold(table: Table): Table {
  const seats = table.seats.map((seat) => ({ ...seat })) as [Seat, Seat, Seat];
  seats[0].folded = true;
  return { ...table, seats, phase: "done", note: "You folded.", payout: 0 };
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">Solo · two hole cards</p>
      <h1 className="mt-1 font-wordmark text-4xl">Tic Tac Toe</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">Poker on a 3×3 board. Your two cards plus any full row, column, or diagonal. The best hand takes the pot.</p>
      <PauseNote />
      <OpenToAll>
        <Game />
      </OpenToAll>
    </Shell>
  );
}

function Game() {
  const practice = usePractice();
  const me = useMe();
  const [stake, setStake] = useState<(typeof STAKES)[number]>(25);
  const [table, setTable] = useState<Table | null>(null);
  const lock = useRef(false);

  // With real points the bot deals, keeps the cards you may not see, charges and pays.
  // Hidden cards arrive as null and are only read once they are face up.
  useEffect(() => {
    if (practice) return;
    let on = true;
    void playHouse("/v1/games/table", { action: "state" }).then((res) => {
      if (on && res.ok && res.body.table) setTable(res.body.table as Table);
    });
    return () => {
      on = false;
    };
  }, [practice]);

  async function serverMove(input: Record<string, unknown>) {
    if (lock.current) return;
    lock.current = true;
    const res = await playHouse("/v1/games/table", input);
    if (res.body.table) setTable(res.body.table as Table);
    if (!res.ok) toast(res.error);
    lock.current = false;
  }

  function commit(next: Table) {
    setTable(next);
    lock.current = false;
  }

  function deal() {
    if (lock.current) return;
    if (!practice) {
      void serverMove({ action: "deal", stake });
      return;
    }
    lock.current = true;
    const deck = shuffle(freshDeck());
    const cells = deck.slice(6, 15) as Card[];
    commit({
      cells,
      open: 0,
      seats: [
        { name: "You", hole: [deck[0]!, deck[1]!], folded: false, put: stake },
        { name: "Rook", hole: [deck[2]!, deck[3]!], folded: false, put: stake },
        { name: "Vale", hole: [deck[4]!, deck[5]!], folded: false, put: stake },
      ],
      pot: stake * 3,
      street: 0,
      phase: "you",
      stake,
      note: "Two hole cards. Check, or bet the ante.",
      winLine: null,
      hands: [null, null, null],
      payout: 0,
    });
  }

  function act(kind: "check" | "bet" | "call" | "fold") {
    if (!table || lock.current) return;
    if ((kind === "check" || kind === "bet") && table.phase !== "you") return;
    if ((kind === "call" || kind === "fold") && table.phase === "idle") return;
    if (kind === "fold" && table.phase === "done") return;
    if (!practice) {
      void serverMove({ action: kind });
      return;
    }
    lock.current = true;
    const next = kind === "bet" ? applyBet(table) : kind === "check" ? applyCheck(table) : kind === "call" ? applyCall(table) : applyFold(table);
    commit(next);
  }

  const yours = table && !table.seats[0].folded ? bestLine(table.seats[0].hole, table.cells, table.open) : null;
  const playing = table && table.phase !== "done";
  const afford = practice || (me?.points ?? 0) >= stake;
  const open = table?.open ?? 0;
  const streets = [
    { label: "Hole", on: Boolean(table) },
    { label: "Three", on: open >= 3 },
    { label: "Six", on: open >= 6 },
    { label: "Center", on: open >= 9 },
  ];

  return (
    <div className="ttt">
      <div className="ttt-felt">
        <div className="ttt-rail">
          {streets.map((street) => (
            <span key={street.label} className={cn(street.on && "on")}>{street.label}</span>
          ))}
          <b>Pot {formatPts(table?.pot ?? 0)}</b>
        </div>
        <div className="ttt-opps">
          <SeatView seat={table?.seats[1]} hand={table?.hands[1]} show={table?.phase === "done"} />
          <SeatView seat={table?.seats[2]} hand={table?.hands[2]} show={table?.phase === "done"} align="end" />
        </div>
        <div className="ttt-board" aria-label="Community board">
          {(table?.cells ?? Array.from({ length: 9 }, () => null)).map((card, index) => {
            const face = table ? up(table.open, index) : false;
            const win = table?.phase === "done" && table.winLine !== null && LINES[table.winLine]!.includes(index);
            const mine = Boolean(yours && table?.phase !== "done" && LINES[yours.line]!.includes(index));
            return (
              <div key={index} className={cn("ttt-cell", win && "is-win", mine && "is-mine")}>
                {!face ? <span className="ttt-ord">{REVEAL.indexOf(index) + 1}</span> : null}
                <PlayingCard card={card} down={!face} className="fill" />
              </div>
            );
          })}
        </div>
        <div className="ttt-hero">
          <p>You</p>
          <div className="ttt-you">
            <PlayingCard card={table?.seats[0].hole[0]} down={!table} className="lg" />
            <PlayingCard card={table?.seats[0].hole[1]} down={!table} className="lg" />
          </div>
        </div>
      </div>
      <div className="ttt-actions">
        {!playing ? (
          <>
            {STAKES.map((n) => (
              <button key={n} type="button" className={cn("chip-btn", stake === n && "on")} onClick={() => setStake(n)}>
                {n}
              </button>
            ))}
            <Button onClick={deal} disabled={!afford}>
              {table ? "Play again" : "Play"}
            </Button>
          </>
        ) : table.phase === "you" ? (
          <>
            <Button onClick={() => act("check")}>Check</Button>
            <Button onClick={() => act("bet")} disabled={!practice && (me?.points ?? 0) < table.stake}>
              Bet {formatPts(table.stake)}
            </Button>
            <Button variant="ghost" onClick={() => act("fold")}>
              Fold
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => act("call")} disabled={!practice && (me?.points ?? 0) < table.stake}>
              Call {formatPts(table.stake)}
            </Button>
            <Button variant="ghost" onClick={() => act("fold")}>
              Fold
            </Button>
          </>
        )}
      </div>
      <p className="ttt-note">{table?.note ?? "Ante, then the grid opens three cards at a time. The center card is last."}</p>
      {yours && table?.phase !== "done" ? <p className="ttt-line">Best line so far · {yours.name} · {LINE_NAME[yours.line]}</p> : null}
      {table?.phase === "done" && table.hands[0] ? <p className="ttt-line dim">Your best · {table.hands[0].name} · {LINE_NAME[table.hands[0].line]}</p> : null}
      <p className="ttt-foot">Rook and Vale ante with you. One bet each street. Rows, columns, and both diagonals. Nines play as nines.</p>
    </div>
  );
}

function SeatView({ seat, hand, show, align }: { seat?: Seat; hand?: Made | null; show?: boolean; align?: "end" }) {
  return (
    <div className={cn("ttt-seat", align === "end" && "is-end", seat?.folded && "is-out")}>
      <p>{seat?.name ?? "Waiting"}</p>
      <div>
        <PlayingCard card={seat?.hole[0]} down={!show || !seat} className="seat" />
        <PlayingCard card={seat?.hole[1]} down={!show || !seat} className="seat" />
      </div>
      <em>{seat?.folded ? "Folded" : show && hand ? hand.name : seat ? "In" : "—"}</em>
    </div>
  );
}
