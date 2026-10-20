import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar, Button } from "@/components/bits";
import { PitTable } from "@/components/pit-table";
import { PlayingCard } from "@/components/playing-card";
import { NeedLink, PauseNote, Shell, usePractice } from "@/components/shell";
import { formatPts } from "@/lib/cards";
import { Flag } from "@/lib/flags";
import { freshDeck, shuffle } from "@/lib/cards";
import { bestHand } from "@/lib/poker";
import type { Card } from "@/lib/types";
import { roomSync, useTableClock, useTablePresence } from "@/lib/floor-api";
import { useMe } from "@/lib/store";

export const Route = createFileRoute("/play/poker")({ component: Page });

const BB = 10;
const SB = 5;
const BUY = 100;
const BOTS = ["Volt", "Droid"];
const BOT_SEATS = [1, 4, 2, 6, 0, 3, 5, 7];

type Seat = {
  name: string;
  you: boolean;
  bot: boolean;
  stack: number;
  hole: Card[];
  holeCount?: number;
  folded: boolean;
  allIn: boolean;
  streetBet: number;
  totalIn: number;
  acted: boolean;
  avatar?: string;
  country?: string;
};

type Street = "idle" | "preflop" | "flop" | "turn" | "river" | "over";

type Table = {
  seats: (Seat | null)[];
  deck: Card[];
  board: Card[];
  dealer: number;
  turn: number;
  street: Street;
  currentBet: number;
  minRaise: number;
  message: string;
  invested: number;
};

function emptyTable(): Table {
  return {
    seats: Array.from({ length: 8 }, () => null),
    deck: [],
    board: [],
    dealer: 0,
    turn: 0,
    street: "idle",
    currentBet: 0,
    minRaise: BB,
    message: "Sit a seat. Hands deal on their own.",
    invested: 0,
  };
}

function blankSeat(name: string, you: boolean, bot: boolean, avatar = "", country = ""): Seat {
  return { name, you, bot, stack: BUY, hole: [], folded: false, allIn: false, streetBet: 0, totalIn: 0, acted: false, avatar, country };
}

function clone(t: Table): Table {
  return {
    ...t,
    seats: t.seats.map((s) => (s ? { ...s, hole: s.hole.slice() } : null)),
    deck: t.deck.slice(),
    board: t.board.slice(),
  };
}

function youOf(t: Table): Seat | null {
  return t.seats.find((s) => s?.you) ?? null;
}

function withBots(t: Table): Table {
  if (t.street !== "idle" && t.street !== "over") return t;
  const n = clone(t);
  let changed = false;
  const bots = () => n.seats.map((s, i) => (s?.bot ? i : -1)).filter((i) => i >= 0);
  const empty = () => n.seats.map((s, i) => (s ? -1 : i)).filter((i) => i >= 0);
  const humans = () => n.seats.filter((s) => s && !s.bot).length;
  while (bots().length > 2) {
    n.seats[bots().at(-1)!] = null;
    changed = true;
  }
  if (empty().length === 0 && bots().length > 0) {
    for (const i of bots()) n.seats[i] = null;
    changed = true;
  }
  for (const s of n.seats) {
    if (s?.bot && s.stack < BB) {
      s.stack = BUY;
      changed = true;
    }
  }
  if (humans() === 0) {
    while (bots().length < 2) {
      const i = BOT_SEATS.find((seat) => !n.seats[seat]);
      if (i === undefined) break;
      n.seats[i] = blankSeat(BOTS[bots().length] ?? "House", false, true);
      changed = true;
    }
  }
  return changed ? n : t;
}

function nextOccupied(seats: (Seat | null)[], from: number): number {
  for (let k = 1; k <= 8; k++) {
    const i = (from + k) % 8;
    const s = seats[i];
    if (s && s.stack > 0 && !s.folded) return i;
  }
  return -1;
}

function nextToAct(seats: (Seat | null)[], from: number): number {
  for (let k = 1; k <= 8; k++) {
    const i = (from + k) % 8;
    const s = seats[i];
    if (s && !s.folded && !s.allIn) return i;
  }
  return -1;
}

function post(seat: Seat, amount: number) {
  const pay = Math.min(seat.stack, Math.max(0, amount));
  seat.stack -= pay;
  seat.streetBet += pay;
  seat.totalIn += pay;
  if (seat.stack === 0) seat.allIn = true;
}

function stillIn(t: Table): Seat[] {
  return t.seats.filter((s): s is Seat => !!s && !s.folded);
}

function bettingDone(t: Table): boolean {
  const open = t.seats.filter((s): s is Seat => !!s && !s.folded && !s.allIn);
  if (open.length === 0) return true;
  return open.every((s) => s.acted && s.streetBet === t.currentBet);
}

function handName(s: Seat, board: Card[]): string {
  const cards = [...s.hole, ...board];
  if (cards.length < 5 || s.folded) return "";
  return bestHand(cards).name;
}

function runOut(t: Table): Table {
  while (t.board.length < 5 && t.deck.length) t.board.push(t.deck.pop()!);
  return award(t);
}

function award(t: Table): Table {
  const contrib = t.seats.filter((s): s is Seat => !!s && s.totalIn > 0);
  const levels = [...new Set(contrib.map((s) => s.totalIn))].sort((a, b) => a - b);
  let prev = 0;
  for (const level of levels) {
    const layer = level - prev;
    const inLayer = contrib.filter((s) => s.totalIn >= level);
    const amount = layer * inLayer.length;
    const contenders = inLayer.filter((s) => !s.folded);
    if (contenders.length === 1) contenders[0]!.stack += amount;
    else if (contenders.length > 1) {
      let best = -1;
      let winners: Seat[] = [];
      for (const c of contenders) {
        const sc = bestHand([...c.hole, ...t.board]).score;
        if (sc > best) {
          best = sc;
          winners = [c];
        } else if (sc === best) winners.push(c);
      }
      let share = Math.floor(amount / winners.length);
      let rem = amount - share * winners.length;
      for (const w of winners) {
        w.stack += share;
        if (rem > 0) {
          w.stack += 1;
          rem -= 1;
        }
      }
    }
    prev = level;
  }
  const winner = stillIn(t);
  t.street = "over";
  if (winner.length === 1) {
    const name = handName(winner[0]!, t.board);
    t.message = name ? `${winner[0]!.name} wins · ${name}` : `${winner[0]!.name} takes the pot.`;
  } else t.message = "Split pot.";
  return t;
}

function advance(t: Table): Table {
  if (stillIn(t).length <= 1) return award(t);
  if (!bettingDone(t)) {
    const nxt = nextToAct(t.seats, t.turn);
    if (nxt < 0) return t.board.length < 5 ? runOut(t) : award(t);
    t.turn = nxt;
    return t;
  }
  for (const s of t.seats) {
    if (!s) continue;
    s.streetBet = 0;
    s.acted = false;
  }
  t.currentBet = 0;
  t.minRaise = BB;
  if (t.street === "preflop") {
    t.board.push(t.deck.pop()!, t.deck.pop()!, t.deck.pop()!);
    t.street = "flop";
  } else if (t.street === "flop") {
    t.board.push(t.deck.pop()!);
    t.street = "turn";
  } else if (t.street === "turn") {
    t.board.push(t.deck.pop()!);
    t.street = "river";
  } else return award(t);
  const first = nextToAct(t.seats, t.dealer);
  if (first < 0) return t.board.length < 5 ? runOut(t) : award(t);
  t.turn = first;
  t.message = t.street[0]!.toUpperCase() + t.street.slice(1);
  return t;
}

function act(t: Table, kind: "fold" | "call" | "raise"): Table {
  const n = clone(t);
  const seat = n.seats[n.turn];
  if (!seat || seat.folded || seat.allIn || n.street === "idle" || n.street === "over") return n;
  if (kind === "fold") {
    seat.folded = true;
    seat.acted = true;
  } else if (kind === "call") {
    post(seat, n.currentBet - seat.streetBet);
    seat.acted = true;
  } else {
    const target = n.currentBet + n.minRaise;
    post(seat, target - seat.streetBet);
    if (seat.streetBet > n.currentBet) {
      n.minRaise = Math.max(BB, seat.streetBet - n.currentBet);
      n.currentBet = seat.streetBet;
      for (const s of n.seats) {
        if (s && s !== seat && !s.folded && !s.allIn) s.acted = false;
      }
    }
    seat.acted = true;
  }
  return advance(n);
}

function ready(t: Table): boolean {
  const live = t.seats.filter((s) => s && s.stack > 0);
  return live.length >= 2 && live.some((s) => s!.you);
}

function deal(t: Table): Table {
  const n = clone(t);
  if (!ready(n)) {
    n.message = youOf(n) ? "Need two stacks." : "Sit a seat.";
    n.street = "idle";
    return n;
  }
  n.deck = shuffle(freshDeck());
  n.board = [];
  for (const s of n.seats) {
    if (!s) continue;
    s.hole = [];
    s.folded = s.stack <= 0;
    s.allIn = false;
    s.streetBet = 0;
    s.totalIn = 0;
    s.acted = false;
  }
  let d = n.dealer;
  for (let k = 0; k < 8; k++) {
    d = (d + 1) % 8;
    if (n.seats[d] && n.seats[d]!.stack > 0) break;
  }
  n.dealer = d;
  const sbI = nextOccupied(n.seats, d);
  const bbI = nextOccupied(n.seats, sbI);
  if (sbI < 0 || bbI < 0) return n;
  post(n.seats[sbI]!, SB);
  post(n.seats[bbI]!, BB);
  n.currentBet = n.seats[bbI]!.streetBet;
  n.minRaise = BB;
  for (let round = 0; round < 2; round++) {
    for (let k = 1; k <= 8; k++) {
      const i = (d + k) % 8;
      const s = n.seats[i];
      if (s && !s.folded) s.hole.push(n.deck.pop()!);
    }
  }
  n.street = "preflop";
  n.turn = nextToAct(n.seats, bbI);
  if (n.turn < 0) n.turn = bbI;
  n.message = "Preflop";
  return n;
}

function aiMove(t: Table): "fold" | "call" | "raise" {
  const seat = t.seats[t.turn];
  if (!seat) return "call";
  const name = seat.hole.length === 2 && t.board.length >= 3 ? bestHand([...seat.hole, ...t.board]).name : "";
  const pair = seat.hole.length === 2 && seat.hole[0]!.r === seat.hole[1]!.r;
  const high = Math.max(...seat.hole.map((c) => (c.r === 1 ? 14 : c.r)), 0);
  let strong = pair || high >= 13;
  if (name) strong = name !== "High card" && name !== "Pair" ? true : name === "Pair" || high >= 12;
  const toCall = t.currentBet - seat.streetBet;
  if (toCall <= 0) return strong ? "raise" : "call";
  if (!strong && toCall > BB) return "fold";
  if (strong && toCall <= BB * 2) return "raise";
  return "call";
}

function Page() {
  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-widest text-volt">No-limit hold'em · one table</p>
      <h1 className="mt-1 font-wordmark text-4xl">Poker</h1>
      <p className="mt-1 max-w-xl text-sm text-mute">One shared table. Eight seats. Blinds 5 / 10. Buy-in 100. Sit down and the other players see you. 15 seconds to act.</p>
      <PauseNote />
      <NeedLink>
        <Room />
      </NeedLink>
    </Shell>
  );
}

function Room() {
  const me = useMe();
  useTablePresence("poker");
  const { left, adopt } = useTableClock();
  const [table, setTable] = useState<Table>(() => emptyTable());
  const [note, setNote] = useState("");
  const snap = useRef(table);
  snap.current = table;

  const apply = (view: Record<string, unknown>) => {
    if (view.stale) return;
    if (view.error) setNote(String(view.error));
    else setNote("");
    if (!Array.isArray(view.seats)) return;
    setTable({
      seats: view.seats as Table["seats"],
      deck: [],
      board: Array.isArray(view.board) ? (view.board as Card[]) : [],
      dealer: Number(view.dealer) || 0,
      turn: Number(view.turn) || 0,
      street: (view.street as Table["street"]) || "idle",
      currentBet: Number(view.currentBet) || 0,
      minRaise: Number(view.minRaise) || BB,
      message: String(view.message || ""),
      invested: 0,
    });
    adopt(`${view.street}:${view.turn}`, typeof view.left === "number" ? view.left : null);
  };

  async function sync(action = "state", extra: Record<string, unknown> = {}) {
    const before = snap.current;
    if (action === "sit") {
      const seat = Number(extra.seat) || 0;
      setTable((prev) => {
        if (prev.seats.some((s) => s?.you)) return prev;
        const seats = prev.seats.slice();
        seats[seat] = blankSeat(me?.name || "You", true, false, me?.avatarUrl || "", me?.country || "");
        return { ...prev, seats, message: "Sitting…" };
      });
    } else if (action === "fold") {
      setTable((prev) => ({ ...prev, seats: prev.seats.map((s) => (s?.you ? { ...s, folded: true } : s)), message: "Folded." }));
    } else if (action === "leave") {
      setTable((prev) => ({ ...prev, seats: prev.seats.map((s) => (s?.you ? null : s)), message: "Left the table." }));
    }
    const view = await roomSync({ game: "poker", action, ...extra });
    if (view.stale) return;
    if (view.error && !Array.isArray(view.seats)) {
      setTable(before);
      setNote(String(view.error));
      return;
    }
    apply(view);
  }

  useEffect(() => {
    void sync();
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void sync();
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  const inHand = table.street !== "idle" && table.street !== "over";
  const actor = table.seats[table.turn];
  const you = youOf(table);
  const youTurn = !!(inHand && actor?.you);
  const canDeal = !inHand && table.seats.filter((s) => s && s.stack > 0).length >= 2 && !!you;
  const pot = table.seats.reduce((n, s) => n + (s?.totalIn ?? 0), 0);
  const toCall = actor ? Math.max(0, table.currentBet - actor.streetBet) : 0;
  const raiseTo = table.currentBet + table.minRaise;

  return (
    <div className="mt-4">
      <PitTable
        center={
          <>
            <div className={`pit-clock ${left !== null && left <= 5 ? "hot" : ""}`}>
              <span>{inHand ? "Act" : canDeal ? "Deals in" : "Waiting"}</span>
              <b>{left === null ? "—" : left}</b>
              <p className="pit-phase">{table.street === "idle" ? "Lobby" : table.street}</p>
            </div>
            <div className="pit-cards">
              {table.board.map((c, i) => (
                <PlayingCard key={i} card={c} className="md" />
              ))}
            </div>
            <p className="pit-pot">Pot {formatPts(pot)}</p>
            {table.street === "over" ? (
              <div className="pit-banner">
                <strong>{table.message}</strong>
              </div>
            ) : null}
          </>
        }
        seats={table.seats.map((s, i) => ({
          className: !s ? "is-empty" : [s.you ? "is-you" : "", inHand && table.turn === i ? "is-turn" : ""].filter(Boolean).join(" "),
          children: s ? (
            <>
              <div className="who">
                {s.bot ? null : <Avatar seed={s.name} url={s.avatar} className="seat-face" />}
                <div className="who-name">
                  <b>
                    {i === table.dealer && inHand ? <i className="dealer-pip">D</i> : null}
                    {s.name}
                    {s.you ? " · you" : ""}
                  </b>
                  {!s.bot && s.country ? <Flag code={s.country} /> : null}
                </div>
                <span>{formatPts(s.stack)}</span>
              </div>
              <p className="meta">
                {s.bot ? "House bot" : "Player"}
                {s.streetBet > 0 ? ` · bet ${formatPts(s.streetBet)}` : ""}
                {s.folded ? " · fold" : ""}
              </p>
              <div className="hand">
                {(s.hole.length ? s.hole : Array.from({ length: s.holeCount || 0 }, () => null)).map((c, k) => (
                  <PlayingCard key={k} card={c} down={!c} className="seat" />
                ))}
              </div>
              {table.street === "over" && !s.folded && s.hole.length === 2 ? (
                <p className="meta">{handName(s, table.board)}</p>
              ) : null}
            </>
          ) : (
            <button type="button" className="sit-ring" onClick={() => void sync("sit", { seat: i })} disabled={!!you}>
              SIT
            </button>
          ),
        }))}
      />
      <p className="mt-3 text-sm">{note || table.message}</p>
      <div className="pit-actions">
        <Button variant="ghost" onClick={() => void sync("fold")} disabled={!youTurn}>
          Fold
        </Button>
        <Button variant="ghost" onClick={() => void sync("call")} disabled={!youTurn || toCall > 0}>
          Check
        </Button>
        <Button onClick={() => void sync("call")} disabled={!youTurn || toCall === 0}>
          Call {toCall > 0 ? formatPts(toCall) : ""}
        </Button>
        <Button variant="ghost" onClick={() => void sync("raise")} disabled={!youTurn}>
          Raise {youTurn ? formatPts(raiseTo) : ""}
        </Button>
        <Button variant="ghost" onClick={() => void sync("rebuy")} disabled={!you || you.stack > 0 || inHand}>
          Rebuy
        </Button>
        <Button variant="ghost" onClick={() => void sync("leave")} disabled={!you}>
          Stand up
        </Button>
      </div>
      <p className="mt-2 text-xs text-mute">Shared table. Buy-in and cash-out hit the account. Balance {formatPts(me?.points ?? 0)}.</p>
    </div>
  );
}
