import { randomInt } from "node:crypto";

type Card = [number, number];
type Seat = Record<string, unknown>;
type View = Record<string, unknown>;

const BB = 10;
const SB = 5;
const BUY = 100;
const BOT_NAMES = ["Volt", "Droid"];
const BOT_SEATS = [1, 4, 2, 6, 0, 3, 5, 7];
const EURO = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const YELLOW = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

type Ledger = { id: number; pid: string; delta: number; reason: string; kind: string };

type World = {
  ledger: Ledger[];
  seq: number;
  rev: number;
  epoch: number;
  last: number;
  poker: Poker;
  blackjack: Blackjack;
  wheel: Roulette;
  rush: Rush;
};

const world: World = ((globalThis as { __rdTables6?: World }).__rdTables6 ??= {
  ledger: [],
  seq: 1,
  rev: 0,
  epoch: 0,
  last: 0,
  poker: undefined as unknown as Poker,
  blackjack: undefined as unknown as Blackjack,
  wheel: undefined as unknown as Roulette,
  rush: undefined as unknown as Rush,
});

function pay(pid: string, delta: number, reason: string, kind: string) {
  if (!pid || pid.startsWith("bot:") || delta === 0) return;
  world.seq += 1;
  world.ledger.push({ id: world.seq, pid, delta, reason, kind });
}

function deck(): Card[] {
  const cards: Card[] = [];
  for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) cards.push([r, s]);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const swap = cards[i]!;
    cards[i] = cards[j]!;
    cards[j] = swap;
  }
  return cards;
}

function ace(r: number) {
  return r === 1 ? 14 : r;
}

function pack(cat: number, ks: number[]) {
  let score = cat;
  for (let i = 0; i < 5; i++) score = score * 15 + (ks[i] ?? 0);
  return score;
}

function score5(cards: Card[]) {
  const ranks = cards.map((c) => ace(c[0])).sort((a, b) => b - a);
  const flush = new Set(cards.map((c) => c[1])).size === 1;
  const uniq: number[] = [];
  for (const rank of ranks) if (!uniq.includes(rank)) uniq.push(rank);
  let straight = 0;
  if (uniq.length === 5) {
    if (uniq[0]! - uniq[4]! === 4) straight = uniq[0]!;
    if (uniq.join() === "14,5,4,3,2") straight = 5;
  }
  const counts = new Map<number, number>();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const g0 = groups[0]!;
  const g1 = groups[1];
  if (flush && straight) return pack(8, [straight]);
  if (g0[1] === 4) return pack(7, [g0[0], g1?.[0] ?? 0]);
  if (g0[1] === 3 && g1 && g1[1] === 2) return pack(6, [g0[0], g1[0]]);
  if (flush) return pack(5, ranks);
  if (straight) return pack(4, [straight]);
  if (g0[1] === 3) return pack(3, [g0[0], ...groups.filter((g) => g[1] === 1).map((g) => g[0])]);
  if (g0[1] === 2 && g1 && g1[1] === 2) {
    const kick = groups.find((g) => g[1] === 1)?.[0] ?? 0;
    return pack(2, [Math.max(g0[0], g1[0]), Math.min(g0[0], g1[0]), kick]);
  }
  if (g0[1] === 2) return pack(1, [g0[0], ...groups.filter((g) => g[1] === 1).map((g) => g[0])]);
  return pack(0, ranks);
}

function best(cards: Card[]) {
  if (cards.length < 5) return 0;
  let top = -1;
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const score = score5([cards[a]!, cards[b]!, cards[c]!, cards[d]!, cards[e]!]);
            if (score > top) top = score;
          }
  return top;
}

function face(card: Card) {
  return { r: card[0], s: card[1] };
}

function blank(pid: string, name: string, bot: boolean): Seat {
  return { pid, name: name.slice(0, 24) || "Player", bot, stack: bot ? BUY : 0, invested: 0, hole: [] as Card[], folded: false, allIn: false, streetBet: 0, totalIn: 0, acted: false, seen: Date.now() / 1000, leave: false };
}

class Poker {
  seats: (Seat | null)[] = Array.from({ length: 8 }, () => null);
  deck: Card[] = [];
  board: Card[] = [];
  dealer = 0;
  turn = 0;
  street = "idle";
  current = 0;
  minRaise = BB;
  message = "Sit a seat. The same table is open for everyone.";
  deadline = 0;
  pause = 0;

  humans() {
    return this.seats.filter((s): s is Seat => !!s && !s.bot);
  }
  bots() {
    return this.seats.flatMap((s, i) => (s?.bot ? [i] : []));
  }
  find(pid: string) {
    return this.seats.findIndex((s) => s?.pid === pid);
  }
  balanceBots() {
    if (!this.humans().length && (this.street === "idle" || this.street === "over")) {
      this.seats = Array.from({ length: 8 }, () => null);
      this.board = [];
      this.street = "idle";
      this.deadline = 0;
      this.pause = 0;
      this.message = "Seat open.";
      return;
    }
    if (this.street !== "idle" && this.street !== "over") return;
    const want = this.humans().length >= 3 ? 0 : 2;
    while (this.bots().length > want) this.seats[this.bots().at(-1)!] = null;
    if (this.seats.every(Boolean) && this.bots().length) for (const i of this.bots()) this.seats[i] = null;
    while (this.bots().length < want) {
      const seat = BOT_SEATS.find((i) => !this.seats[i]);
      if (seat === undefined) break;
      this.seats[seat] = blank(`bot:${seat}`, BOT_NAMES[this.bots().length % 2]!, true);
    }
    for (const seat of this.seats) if (seat?.bot && Number(seat.stack) < BB) seat.stack = BUY;
  }
  touch(pid: string, points?: number) {
    const seat = this.seats[this.find(pid)];
    if (!seat) return;
    seat.seen = Date.now() / 1000;
    if (!seat.gone) seat.leave = false;
    if (points !== undefined) seat.points = points;
  }
  presence(pid: string, here: boolean) {
    const seat = this.seats[this.find(pid)];
    if (!seat || seat.bot) return;
    seat.gone = !here;
    seat.leave = !here;
    seat.seen = Date.now() / 1000;
    if (!here && (this.street === "idle" || this.street === "over")) this.leave(pid);
  }
  sit(pid: string, name: string, index: number, points: number) {
    if (this.find(pid) >= 0) return null;
    if (this.street !== "idle" && this.street !== "over" && !this.humans().length) this.reset(Date.now() / 1000);
    if (points < BUY) return "Need 100 points to sit.";
    if (index < 0 || index > 7 || this.seats[index]) return "That seat is taken.";
    pay(pid, -BUY, "Poker buy-in", "spend");
    const seat = blank(pid, name, false);
    seat.stack = BUY;
    seat.invested = BUY;
    const waiting = this.street !== "idle" && this.street !== "over";
    if (waiting) seat.folded = true;
    this.seats[index] = seat;
    this.message = waiting ? `${seat.name} joins the next hand.` : `${seat.name} sat down.`;
    if (!waiting) {
      this.balanceBots();
      this.arm();
    }
    return null;
  }
  cash(seat: Seat) {
    if (seat.bot) return;
    const refund = Math.min(Number(seat.stack), Number(seat.invested));
    const profit = Number(seat.stack) - Number(seat.invested);
    seat.stack = 0;
    seat.invested = 0;
    if (refund) pay(String(seat.pid), refund, "Poker stake back", "refund");
    if (profit > 0) pay(String(seat.pid), profit, "Poker win", "earn");
  }
  leave(pid: string) {
    const i = this.find(pid);
    const seat = i >= 0 ? this.seats[i] : null;
    if (!seat || seat.bot) return null;
    const live = this.street !== "idle" && this.street !== "over";
    if (live && !seat.folded && !seat.allIn) {
      seat.folded = true;
      seat.acted = true;
      if (this.turn === i) this.advance();
    }
    const j = this.find(pid);
    if (j >= 0 && this.seats[j]) {
      this.cash(this.seats[j]!);
      this.seats[j] = null;
    }
    if (!this.humans().length) {
      this.seats = Array.from({ length: 8 }, () => null);
      this.board = [];
      this.deck = [];
      this.street = "idle";
      this.current = 0;
      this.turn = 0;
      this.deadline = 0;
      this.pause = 0;
      this.message = "Seat open.";
      return null;
    }
    this.balanceBots();
    this.arm();
    return null;
  }
  rebuy(pid: string) {
    const seat = this.seats[this.find(pid)];
    if (!seat || Number(seat.stack) > 0 || (this.street !== "idle" && this.street !== "over")) return "Rebuy between hands, and only at zero.";
    pay(pid, -BUY, "Poker rebuy", "spend");
    seat.stack = Number(seat.stack) + BUY;
    seat.invested = Number(seat.invested) + BUY;
    this.arm();
    return null;
  }
  arm() {
    const stacks = this.seats.filter((s) => s && Number(s.stack) > 0);
    if ((this.street === "idle" || this.street === "over") && stacks.length >= 2 && this.humans().length) this.deadline = Date.now() / 1000 + (this.street === "over" ? 6 : 5);
    else if (this.street !== "idle" && this.street !== "over") {
      const seat = this.seats[this.turn];
      this.deadline = Date.now() / 1000 + (seat?.bot ? 0.8 : 15);
    } else this.deadline = 0;
  }
  post(seat: Seat | null | undefined, amount: number) {
    if (!seat) return;
    const paid = Math.min(Number(seat.stack), Math.max(0, amount));
    seat.stack = Number(seat.stack) - paid;
    seat.streetBet = Number(seat.streetBet) + paid;
    seat.totalIn = Number(seat.totalIn) + paid;
    if (seat.stack === 0) seat.allIn = true;
  }
  actor(start: number) {
    for (let k = 1; k <= 8; k++) {
      const i = (start + k) % 8;
      const seat = this.seats[i];
      if (seat && !seat.folded && !seat.allIn) return i;
    }
    return -1;
  }
  deal() {
    for (const seat of [...this.seats]) {
      if (seat && !seat.bot && (seat.leave || seat.gone)) this.leave(String(seat.pid));
    }
    const stacks = this.seats.filter((s) => s && Number(s.stack) > 0);
    if (stacks.length < 2 || !this.humans().length) {
      this.street = "idle";
      this.deadline = 0;
      return;
    }
    this.deck = deck();
    this.board = [];
    for (const seat of this.seats) {
      if (!seat) continue;
      seat.hole = [];
      seat.folded = Number(seat.stack) <= 0;
      seat.allIn = false;
      seat.streetBet = 0;
      seat.totalIn = 0;
      seat.acted = false;
    }
    let d = this.dealer;
    for (let n = 0; n < 8; n++) {
      d = (d + 1) % 8;
      if (this.seats[d] && Number(this.seats[d]!.stack) > 0) break;
    }
    this.dealer = d;
    const nxt = (start: number) => {
      for (let k = 1; k <= 8; k++) {
        const i = (start + k) % 8;
        const seat = this.seats[i];
        if (seat && Number(seat.stack) > 0 && !seat.folded) return i;
      }
      return -1;
    };
    const sb = nxt(d);
    const bb = nxt(sb);
    if (sb < 0 || bb < 0) return;
    this.post(this.seats[sb], SB);
    this.post(this.seats[bb], BB);
    this.current = Number(this.seats[bb]!.streetBet);
    this.minRaise = BB;
    for (let round = 0; round < 2; round++) {
      for (let k = 1; k <= 8; k++) {
        const seat = this.seats[(d + k) % 8];
        if (seat && !seat.folded) (seat.hole as Card[]).push(this.deck.pop()!);
      }
    }
    this.street = "preflop";
    this.turn = this.actor(bb);
    if (this.turn < 0) this.turn = bb;
    this.message = "Preflop";
    this.arm();
  }
  alive() {
    return this.seats.filter((s): s is Seat => !!s && !s.folded);
  }
  bettingDone() {
    const open = this.seats.filter((s): s is Seat => !!s && !s.folded && !s.allIn);
    return !open.length || open.every((s) => s.acted && s.streetBet === this.current);
  }
  award() {
    const contrib = this.seats.filter((s): s is Seat => !!s && Number(s.totalIn) > 0);
    const levels = [...new Set(contrib.map((s) => Number(s.totalIn)))].sort((a, b) => a - b);
    let prev = 0;
    for (const level of levels) {
      const layer = level - prev;
      const inLayer = contrib.filter((s) => Number(s.totalIn) >= level);
      const amount = layer * inLayer.length;
      const contenders = inLayer.filter((s) => !s.folded);
      if (contenders.length === 1) contenders[0]!.stack = Number(contenders[0]!.stack) + amount;
      else if (contenders.length > 1) {
        const scored = contenders.map((s) => ({ score: best([...(s.hole as Card[]), ...this.board]), seat: s }));
        const high = Math.max(...scored.map((row) => row.score));
        const winners = scored.filter((row) => row.score === high).map((row) => row.seat);
        let rem = amount % winners.length;
        const share = Math.floor(amount / winners.length);
        for (const winner of winners) {
          winner.stack = Number(winner.stack) + share + (rem > 0 ? 1 : 0);
          if (rem) rem -= 1;
        }
      }
      prev = level;
    }
    const left = this.alive();
    this.street = "over";
    this.message = left.length === 1 ? `${left[0]!.name} takes the pot.` : "Split pot.";
    for (const seat of [...this.seats]) {
      if (seat && !seat.bot && (seat.leave || seat.gone)) this.leave(String(seat.pid));
    }
    this.balanceBots();
    this.arm();
  }
  runout() {
    while (this.board.length < 5 && this.deck.length) this.board.push(this.deck.pop()!);
    this.award();
  }
  advance() {
    if (this.alive().length <= 1) return this.award();
    if (!this.bettingDone()) {
      const nxt = this.actor(this.turn);
      if (nxt < 0) return this.runout();
      this.turn = nxt;
      this.arm();
      return;
    }
    for (const seat of this.seats) {
      if (!seat) continue;
      seat.streetBet = 0;
      seat.acted = false;
    }
    this.current = 0;
    this.minRaise = BB;
    if (this.street === "preflop") {
      this.board.push(this.deck.pop()!, this.deck.pop()!, this.deck.pop()!);
      this.street = "flop";
    } else if (this.street === "flop") {
      this.board.push(this.deck.pop()!);
      this.street = "turn";
    } else if (this.street === "turn") {
      this.board.push(this.deck.pop()!);
      this.street = "river";
    } else return this.award();
    const first = this.actor(this.dealer);
    if (first < 0) return this.runout();
    this.turn = first;
    this.message = this.street[0]!.toUpperCase() + this.street.slice(1);
    this.arm();
  }
  act(pid: string, kind: string) {
    if (this.street === "idle" || this.street === "over") return null;
    const seat = this.seats[this.turn];
    if (!seat || seat.pid !== pid || seat.folded || seat.allIn) return "Not your turn.";
    if (kind === "fold") {
      seat.folded = true;
      seat.acted = true;
      this.message = `${seat.name} folds.`;
    } else if (kind === "call") {
      const need = this.current - Number(seat.streetBet);
      this.post(seat, need);
      seat.acted = true;
      this.message = need > 0 ? `${seat.name} calls.` : `${seat.name} checks.`;
    } else if (kind === "raise") {
      const target = this.current + this.minRaise;
      this.post(seat, target - Number(seat.streetBet));
      if (Number(seat.streetBet) > this.current) {
        this.minRaise = Math.max(BB, Number(seat.streetBet) - this.current);
        this.current = Number(seat.streetBet);
        for (const other of this.seats) if (other && other !== seat && !other.folded && !other.allIn) other.acted = false;
      }
      seat.acted = true;
      this.message = `${seat.name} raises.`;
    } else return "Unknown action.";
    this.advance();
    return null;
  }
  auto() {
    const seat = this.seats[this.turn];
    if (!seat) return;
    if (seat.bot) {
      const hole = seat.hole as Card[];
      const pair = hole.length === 2 && hole[0]![0] === hole[1]![0];
      const high = Math.max(...hole.map((c) => ace(c[0])), 0);
      const strong = pair || high >= 13;
      const toCall = this.current - Number(seat.streetBet);
      let kind = "call";
      if (toCall <= 0) kind = strong && randomInt(3) === 0 ? "raise" : "call";
      else if (!strong && toCall > 30) kind = "fold";
      else if (strong && toCall <= 20 && randomInt(2) === 0) kind = "raise";
      this.act(String(seat.pid), kind);
      return;
    }
    const toCall = this.current - Number(seat.streetBet);
    this.act(String(seat.pid), toCall > 0 ? "fold" : "call");
  }
  reset(now: number) {
    for (const seat of this.seats) {
      if (!seat || seat.bot) continue;
      seat.stack = Number(seat.stack) + Number(seat.totalIn);
      seat.invested = Math.max(Number(seat.invested), Number(seat.stack));
      this.cash(seat);
    }
    this.seats = Array.from({ length: 8 }, () => null);
    this.board = [];
    this.deck = [];
    this.street = "idle";
    this.current = 0;
    this.turn = 0;
    this.deadline = 0;
    this.pause = 0;
    this.message = "Table reset. Sit down for a new hand.";
    this.balanceBots();
    void now;
  }
  tick(now: number) {
    for (const seat of [...this.humans()]) {
      const quiet = now - Number(seat.seen);
      if (this.street === "idle" || this.street === "over") {
        if (seat.leave || seat.gone || quiet > 12) this.leave(String(seat.pid));
      } else if (seat.gone || quiet > 12) seat.leave = true;
    }
    if (this.street === "idle" || this.street === "over") {
      if (!this.deadline || now < this.deadline) return;
      this.deadline = 0;
      this.deal();
      this.pause = now + 0.45;
      return;
    }
    const seat = this.seats[this.turn];
    if (!seat || seat.folded || seat.allIn) {
      this.advance();
      this.pause = now + 0.35;
      return;
    }
    if (seat.bot || String(seat.pid).startsWith("bot:")) {
      if (!this.pause || this.pause - now > 1) this.pause = now + 0.4;
      if (now < this.pause) return;
      this.auto();
      this.pause = now + 0.4;
      return;
    }
    if (!this.deadline) this.deadline = now + 15;
    if (now < this.deadline) return;
    this.deadline = 0;
    this.auto();
    this.pause = now + 0.35;
  }
  view(pid: string): View {
    this.touch(pid);
    const reveal = this.street === "over";
    const actor = this.seats[this.turn];
    const live = this.street !== "idle" && this.street !== "over";
    const now = Date.now() / 1000;
    const left = live && actor?.bot ? Math.max(0, Math.ceil(this.pause - now)) : this.deadline ? Math.max(0, Math.ceil(this.deadline - now)) : null;
    const message = live && actor?.pid === pid ? "Your turn." : this.message;
    return {
      ok: true,
      seats: this.seats.map((seat) => {
        if (!seat) return null;
        const show = reveal || seat.pid === pid;
        const hole = seat.hole as Card[];
        return { name: seat.name, you: seat.pid === pid, bot: seat.bot, stack: seat.stack, hole: show ? hole.map(face) : [], holeCount: hole.length, folded: seat.folded, allIn: seat.allIn, streetBet: seat.streetBet, totalIn: seat.totalIn, acted: seat.acted };
      }),
      board: this.board.map(face),
      dealer: this.dealer,
      turn: this.turn,
      street: this.street,
      currentBet: this.current,
      minRaise: this.minRaise,
      message,
      left,
    };
  }
}

function bjScore(cards: Card[]) {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    if (card[0] === 1) {
      aces += 1;
      total += 11;
    } else total += Math.min(10, card[0]);
  }
  while (total > 21 && aces) {
    total -= 10;
    aces -= 1;
  }
  return total;
}
function natural(cards: Card[]) {
  return cards.length === 2 && bjScore(cards) === 21;
}

class Blackjack {
  seats: (Seat | null)[] = Array.from({ length: 8 }, () => null);
  dealer: Card[] = [];
  shoe: Card[] = [...deck(), ...deck(), ...deck(), ...deck()];
  phase = "wait";
  turn = -1;
  hide = true;
  message = "Sit a seat. Everyone at this table sees the same hand.";
  deadline = 0;
  humans() {
    return this.seats.filter((s): s is Seat => !!s && !s.bot);
  }
  bots() {
    return this.seats.flatMap((s, i) => (s?.bot ? [i] : []));
  }
  find(pid: string) {
    return this.seats.findIndex((s) => s?.pid === pid);
  }
  balanceBots() {
    if (this.phase === "play") return;
    if (!this.humans().length) {
      this.seats = Array.from({ length: 8 }, () => null);
      this.dealer = [];
      this.hide = true;
      this.turn = -1;
      this.phase = "wait";
      this.deadline = 0;
      this.message = "Seat open.";
      return;
    }
    const want = this.humans().length >= 3 ? 0 : 2;
    while (this.bots().length > want) this.seats[this.bots().at(-1)!] = null;
    if (this.seats.every(Boolean) && this.bots().length) for (const i of this.bots()) this.seats[i] = null;
    while (this.bots().length < want) {
      const seat = BOT_SEATS.find((i) => !this.seats[i]);
      if (seat === undefined) break;
      this.seats[seat] = { pid: `bot:${seat}`, name: BOT_NAMES[this.bots().length % 2], bot: true, bet: 0, cards: [], done: false, result: "", chip: 10, seen: Date.now() / 1000 };
    }
    if (!this.humans().length) {
      this.phase = "wait";
      this.deadline = 0;
    }
  }
  touch(pid: string, points?: number) {
    const seat = this.seats[this.find(pid)];
    if (!seat) return;
    seat.seen = Date.now() / 1000;
    if (!seat.gone) seat.leave = false;
    if (points !== undefined) seat.points = points;
  }
  presence(pid: string, here: boolean) {
    const seat = this.seats[this.find(pid)];
    if (!seat || seat.bot) return;
    seat.gone = !here;
    seat.leave = !here;
    seat.seen = Date.now() / 1000;
    if (!here && this.phase !== "play" && this.phase !== "done") this.leave(pid);
  }
  sit(pid: string, name: string, index: number) {
    if (this.find(pid) >= 0) return null;
    if (this.phase === "play" && !this.humans().length) this.abort();
    if (index < 0 || index > 7 || this.seats[index]) return "That seat is taken.";
    this.seats[index] = { pid, name: name.slice(0, 24) || "Player", bot: false, bet: 0, cards: [], done: false, result: "", chip: 10, seen: Date.now() / 1000, points: 0 };
    if (this.phase !== "play") {
      this.phase = "bet";
      this.message = "Pick a chip. The clock deals for the whole table.";
      this.deadline = Date.now() / 1000 + 8;
      this.balanceBots();
    } else this.message = `${name.slice(0, 24) || "Player"} joins the next hand.`;
    return null;
  }
  abort() {
    this.phase = this.humans().length ? "bet" : "wait";
    this.dealer = [];
    this.hide = true;
    this.turn = -1;
    this.deadline = this.humans().length ? Date.now() / 1000 + 8 : 0;
    this.message = "Table cleared.";
    for (const seat of this.seats) {
      if (!seat) continue;
      seat.cards = [];
      seat.bet = 0;
      seat.done = false;
      seat.result = "";
    }
    this.balanceBots();
  }
  leave(pid: string) {
    const i = this.find(pid);
    const seat = i >= 0 ? this.seats[i] : null;
    if (!seat || seat.bot) return null;
    if (this.phase === "play" && Number(seat.bet) > 0 && !seat.result) {
      pay(String(seat.pid), Number(seat.bet), "Blackjack leave", "refund");
    }
    const wasTurn = this.turn === i;
    this.seats[i] = null;
    if (!this.humans().length) {
      this.seats = Array.from({ length: 8 }, () => null);
      this.dealer = [];
      this.hide = true;
      this.phase = "wait";
      this.turn = -1;
      this.deadline = 0;
      this.message = "Seat open.";
      this.balanceBots();
      return null;
    }
    if (this.phase === "play" && wasTurn) this.advance();
    else if (this.phase !== "play") this.balanceBots();
    return null;
  }
  chip(pid: string, amount: number) {
    const seat = this.seats[this.find(pid)];
    if (!seat || ![10, 25, 50, 100].includes(amount)) return "Sit down first.";
    if (this.phase === "play") return null;
    seat.chip = amount;
    seat.seen = Date.now() / 1000;
    return null;
  }
  draw() {
    if (this.shoe.length < 20) this.shoe.push(...deck(), ...deck(), ...deck(), ...deck());
    return this.shoe.pop()!;
  }
  deal() {
    for (const seat of [...this.seats]) {
      if (seat && !seat.bot && (seat.leave || seat.gone)) this.leave(String(seat.pid));
    }
    if (!this.humans().length) return;
    this.dealer = [];
    for (const seat of this.seats) {
      if (!seat) continue;
      seat.cards = [];
      seat.done = false;
      seat.result = "";
      seat.bet = 0;
      if (seat.bot) {
        seat.bet = 10;
        continue;
      }
      const amount = Number(seat.chip);
      if (Number(seat.points) < amount) continue;
      pay(String(seat.pid), -amount, "Blackjack bet", "spend");
      seat.bet = amount;
    }
    if (!this.seats.some((s) => s && !s.bot && Number(s.bet) > 0)) {
      this.message = "Nobody had the points for that chip.";
      this.deadline = Date.now() / 1000 + 8;
      return;
    }
    for (let n = 0; n < 2; n++) {
      for (const seat of this.seats) if (seat && Number(seat.bet) > 0) (seat.cards as Card[]).push(this.draw());
      this.dealer.push(this.draw());
    }
    this.hide = true;
    this.phase = "play";
    for (const seat of this.seats) if (seat && natural(seat.cards as Card[])) seat.done = true;
    if ((this.dealer[0]![0] === 1 || this.dealer[0]![0] >= 10) && natural(this.dealer)) return this.finish();
    this.turn = this.next(-1);
    if (this.turn < 0) return this.finish();
    const seat = this.seats[this.turn];
    this.message = seat && !seat.bot ? "Your hand." : `${seat?.name} to act.`;
    this.deadline = Date.now() / 1000 + (seat?.bot ? 0.4 : 15);
  }
  next(start: number) {
    for (let k = 1; k <= 8; k++) {
      const i = (start + k) % 8;
      const seat = this.seats[i];
      if (seat && (seat.cards as Card[]).length && !seat.done) return i;
    }
    return -1;
  }
  outcome(cards: Card[]) {
    const pv = bjScore(cards);
    const dv = bjScore(this.dealer);
    if (pv > 21) return "Bust";
    if (natural(cards) && natural(this.dealer)) return "Push";
    if (natural(cards)) return "Blackjack";
    if (dv > 21 || pv > dv) return "Win";
    if (pv === dv) return "Push";
    return "Lose";
  }
  finish() {
    const live = this.seats.some((s) => s && (s.cards as Card[]).length && bjScore(s.cards as Card[]) <= 21 && !natural(s.cards as Card[]));
    if (live && !natural(this.dealer)) while (bjScore(this.dealer) < 17) this.dealer.push(this.draw());
    this.hide = false;
    for (const seat of this.seats) {
      if (!seat || !(seat.cards as Card[]).length) continue;
      seat.done = true;
      seat.result = this.outcome(seat.cards as Card[]);
      if (seat.bot || Number(seat.bet) <= 0) continue;
      let back = 0;
      let win = 0;
      if (seat.result === "Blackjack") {
        back = Number(seat.bet);
        win = Math.floor((Number(seat.bet) * 3) / 2);
      } else if (seat.result === "Win") back = win = Number(seat.bet);
      else if (seat.result === "Push") back = Number(seat.bet);
      if (back) pay(String(seat.pid), back, "Blackjack stake", "refund");
      if (win) pay(String(seat.pid), win, "Blackjack win", "earn");
    }
    const you = this.humans().find((s) => (s.cards as Card[]).length);
    this.phase = "done";
    this.turn = -1;
    this.message = you ? `${you.result}.` : "Round over.";
    this.deadline = Date.now() / 1000 + 4;
  }
  hit(pid: string) {
    const seat = this.seats[this.turn];
    if (this.phase !== "play" || !seat || seat.pid !== pid) return "Not your turn.";
    (seat.cards as Card[]).push(this.draw());
    if (bjScore(seat.cards as Card[]) >= 21) {
      seat.done = true;
      if (bjScore(seat.cards as Card[]) > 21) seat.result = "Bust";
      this.advance();
    } else {
      this.message = seat.bot ? `${seat.name} hits.` : "Your hand.";
      this.deadline = Date.now() / 1000 + (seat.bot ? 1 : 15);
    }
    return null;
  }
  stand(pid: string) {
    const seat = this.seats[this.turn];
    if (this.phase !== "play" || !seat || seat.pid !== pid) return "Not your turn.";
    seat.done = true;
    this.advance();
    return null;
  }
  double(pid: string) {
    const seat = this.seats[this.turn];
    if (this.phase !== "play" || !seat || seat.pid !== pid || (seat.cards as Card[]).length !== 2) return "Doubling is only on your first two cards.";
    if (Number(seat.points) < Number(seat.bet)) return "Not enough to double.";
    pay(pid, -Number(seat.bet), "Blackjack double", "spend");
    seat.bet = Number(seat.bet) * 2;
    (seat.cards as Card[]).push(this.draw());
    seat.done = true;
    this.advance();
    return null;
  }
  advance() {
    const nxt = this.next(this.turn);
    if (nxt < 0) return this.finish();
    this.turn = nxt;
    const seat = this.seats[nxt];
    this.message = seat && !seat.bot ? "Your hand." : `${seat?.name} to act.`;
    this.deadline = Date.now() / 1000 + (seat?.bot ? 0.4 : 15);
  }
  bot() {
    const seat = this.seats[this.turn];
    if (!seat?.bot) return;
    if (bjScore(seat.cards as Card[]) < 17) this.hit(String(seat.pid));
    else this.stand(String(seat.pid));
  }
  tick(now: number) {
    for (const seat of [...this.humans()]) {
      const quiet = now - Number(seat.seen);
      if (this.phase === "play" || this.phase === "done") {
        if (seat.gone || quiet > 12) seat.leave = true;
      } else if (seat.leave || seat.gone || quiet > 12) this.leave(String(seat.pid));
    }
    if (this.phase === "wait") return;
    if (this.phase !== "play") {
      if (!this.deadline) {
        this.deadline = now + (this.phase === "done" ? 4 : 6);
        return;
      }
      if (now < this.deadline) return;
      this.deadline = 0;
      if (this.phase === "bet") this.deal();
      else if (this.phase === "done") {
        for (const seat of [...this.humans()]) {
          if (seat.leave || seat.gone) this.leave(String(seat.pid));
        }
        if (!this.humans().length) {
          this.abort();
          return;
        }
        this.phase = "bet";
        this.dealer = [];
        this.hide = true;
        this.message = "Next hand. The clock deals.";
        for (const seat of this.seats) {
          if (!seat) continue;
          seat.cards = [];
          seat.result = "";
          seat.bet = 0;
          seat.done = false;
        }
        this.balanceBots();
        this.deadline = this.humans().length ? now + 5 : 0;
      }
      return;
    }
    const seat = this.seats[this.turn];
    if (!seat || !(seat.cards as Card[]).length || seat.done) {
      this.advance();
      return;
    }
    if (seat.bot || String(seat.pid).startsWith("bot:")) {
      if (!this.deadline || this.deadline - now > 1) this.deadline = now + 0.4;
      if (this.deadline && now < this.deadline) return;
      this.bot();
      return;
    }
    if (!this.deadline) this.deadline = now + 15;
    if (now < this.deadline) return;
    this.deadline = 0;
    this.stand(String(seat.pid));
  }
  view(pid: string): View {
    this.touch(pid);
    const you = this.seats.find((s) => s?.pid === pid);
    const actor = this.seats[this.turn];
    const message = this.phase === "play" && actor ? (actor.pid === pid ? "Your turn." : `${actor.name} to act.`) : this.message;
    return {
      ok: true,
      seats: this.seats.map((seat) => (seat ? { name: seat.name, you: seat.pid === pid, bot: seat.bot, bet: seat.bet, chip: seat.chip, cards: (seat.cards as Card[]).map(face), done: seat.done, result: seat.result } : null)),
      dealer: this.dealer.map((card, i) => (this.hide && i === 1 ? null : face(card))),
      phase: this.phase,
      turn: this.turn,
      hide: this.hide,
      message,
      chip: you?.chip ?? 10,
      left: this.deadline ? Math.max(0, Math.floor(this.deadline - Date.now() / 1000)) : null,
    };
  }
}

function covers(spot: string, n: number) {
  if (spot === `n${n}`) return true;
  if (spot === "red" || spot === "yellow") return YELLOW.has(n);
  if (spot === "black") return n > 0 && !YELLOW.has(n);
  if (spot === "odd") return n > 0 && n % 2 === 1;
  if (spot === "even") return n > 0 && n % 2 === 0;
  if (spot === "low") return n >= 1 && n <= 18;
  if (spot === "high") return n >= 19 && n <= 36;
  if (spot === "d1") return n >= 1 && n <= 12;
  if (spot === "d2") return n >= 13 && n <= 24;
  if (spot === "d3") return n >= 25 && n <= 36;
  if (spot === "c1") return n > 0 && n % 3 === 1;
  if (spot === "c2") return n > 0 && n % 3 === 2;
  if (spot === "c3") return n > 0 && n % 3 === 0;
  if (spot === "ff") return n >= 0 && n <= 3;
  if (spot === "st-0-1") return n === 0 || n === 1 || n === 2;
  if (spot === "st-0-2") return n === 0 || n === 2 || n === 3;
  if (spot.startsWith("sp-")) {
    const parts = spot.split("-");
    return parts.length === 3 && (n === Number(parts[1]) || n === Number(parts[2]));
  }
  if (spot.startsWith("st-") && spot.split("-").length === 2) {
    const a = Number(spot.split("-")[1]);
    return n === a || n === a + 1 || n === a + 2;
  }
  if (spot.startsWith("cr-")) {
    const c = Number(spot.split("-")[1]);
    return n === c || n === c + 1 || n === c + 3 || n === c + 4;
  }
  if (spot.startsWith("sx-")) {
    const s = Number(spot.split("-")[1]);
    return n >= s && n <= s + 5;
  }
  return false;
}
function mult(spot: string) {
  if (spot.startsWith("n")) return 36;
  if (spot.startsWith("sp-")) return 18;
  if (spot.startsWith("st-")) return 12;
  if (spot.startsWith("cr-") || spot === "ff") return 9;
  if (spot.startsWith("sx-")) return 6;
  if (["d1", "d2", "d3", "c1", "c2", "c3"].includes(spot)) return 3;
  return 2;
}

class Roulette {
  players = new Map<string, Seat>();
  phase = "betting";
  deadline = Date.now() / 1000 + 15;
  number = 0;
  spin = 0;
  history: number[] = [];
  note = "One wheel. Bets from every player land on the same spin.";
  player(pid: string, name: string) {
    let row = this.players.get(pid);
    if (!row) {
      row = { name: name.slice(0, 24) || "Player", chip: 10, bets: {} as Record<string, number>, seen: Date.now() / 1000, last: {} as Record<string, number> };
      this.players.set(pid, row);
    }
    row.seen = Date.now() / 1000;
    row.name = name.slice(0, 24) || row.name;
    return row;
  }
  place(pid: string, name: string, spot: string, amount: number, points: number) {
    if (this.phase !== "betting") return "Betting is closed.";
    if (![10, 25, 50, 100].includes(amount) || !spot || spot.length > 16) return "Bad bet.";
    if (points < amount) return "Not enough points.";
    pay(pid, -amount, "Roulette stake", "spend");
    const row = this.player(pid, name);
    const bets = row.bets as Record<string, number>;
    bets[spot] = (bets[spot] ?? 0) + amount;
    row.chip = amount;
    const now = Date.now() / 1000;
    if (this.deadline - now < 8) this.deadline = now + 12;
    this.note = `${row.name} bet.`;
    return null;
  }
  clear(pid: string, name: string) {
    if (this.phase !== "betting") return "Betting is closed.";
    const row = this.player(pid, name);
    const bets = row.bets as Record<string, number>;
    const total = Object.values(bets).reduce((n, v) => n + v, 0);
    row.bets = {};
    if (total) pay(pid, total, "Roulette stake", "refund");
    return null;
  }
  repeat(pid: string, name: string) {
    if (this.phase !== "betting") return "Betting is closed.";
    const row = this.player(pid, name);
    const prev = (row.last as Record<string, number>) ?? {};
    const total = Object.values(prev).reduce((n, v) => n + v, 0);
    if (total < 1) return "No previous bet.";
    pay(pid, -total, "Roulette stake", "spend");
    const bets = row.bets as Record<string, number>;
    for (const [spot, amount] of Object.entries(prev)) bets[spot] = (bets[spot] ?? 0) + amount;
    return null;
  }
  chip(pid: string, name: string, amount: number) {
    if ([10, 25, 50, 100].includes(amount)) this.player(pid, name).chip = amount;
  }
  spinWheel() {
    this.number = EURO[randomInt(EURO.length)]!;
    this.spin += 1;
    this.phase = "spinning";
    this.note = "No more bets.";
    this.deadline = Date.now() / 1000 + 4;
  }
  payout() {
    for (const [pid, row] of this.players) {
      let back = 0;
      let win = 0;
      for (const [spot, amount] of Object.entries(row.bets as Record<string, number>)) {
        if (amount && covers(spot, this.number)) {
          back += amount;
          win += amount * (mult(spot) - 1);
        }
      }
      row.last = { ...(row.bets as Record<string, number>) };
      row.bets = {};
      if (back) pay(pid, back, "Roulette stake", "refund");
      if (win) pay(pid, win, "Roulette win", "earn");
    }
    this.history = [this.number, ...this.history].slice(0, 16);
    this.phase = "payout";
    this.note = `${this.number}.`;
    this.deadline = Date.now() / 1000 + 1.5;
  }
  close() {
    if (this.phase !== "betting") return null;
    if (![...this.players.values()].some((row) => Object.keys(row.bets as object).length)) return "Place a bet first.";
    this.spinWheel();
    return null;
  }
  away(pid: string) {
    const row = this.players.get(pid);
    if (!row) return;
    if (this.phase === "betting") {
      const bets = (row.bets as Record<string, number>) ?? {};
      const total = Object.values(bets).reduce((n, v) => n + v, 0);
      row.bets = {};
      if (total) pay(pid, total, "Roulette leave", "refund");
      this.players.delete(pid);
      return;
    }
    row.leave = true;
  }
  here(pid: string, name: string) {
    const row = this.players.get(pid);
    if (!row) {
      this.player(pid, name);
      return;
    }
    row.leave = false;
    row.seen = Date.now() / 1000;
  }
  dropAway() {
    for (const [pid, row] of [...this.players]) {
      if (!row.leave) continue;
      const bets = (row.bets as Record<string, number>) ?? {};
      const total = Object.values(bets).reduce((n, v) => n + Number(v), 0);
      if (total && this.phase === "betting") {
        row.bets = {};
        pay(pid, total, "Roulette leave", "refund");
      }
      if (!total || this.phase === "betting") this.players.delete(pid);
    }
  }
  tick(now: number) {
    for (const [pid, row] of [...this.players]) {
      if (row.leave) continue;
      if (now - Number(row.seen) > 12) {
        if (this.phase === "betting") this.away(pid);
        else row.leave = true;
      }
    }
    if (this.phase !== "betting" && !(this.deadline > now) && now - Number(this.deadline) > 8) {
      this.phase = "betting";
      this.dropAway();
      this.deadline = now + 20;
      this.note = "Betting open.";
      return;
    }
    if (this.phase === "betting") {
      const live = [...this.players.values()].some((row) => Object.keys(row.bets as object).length);
      if (!live) {
        if (!(this.deadline > now) || this.deadline - now < 5) this.deadline = now + 20;
        return;
      }
      if (now < this.deadline) return;
      this.spinWheel();
      return;
    }
    if (now < this.deadline) return;
    if (this.phase === "spinning") this.payout();
    else {
      this.phase = "betting";
      this.dropAway();
      this.deadline = now + 20;
      this.note = "Betting open.";
    }
  }
  view(pid: string, name: string): View {
    const you = this.players.get(pid);
    if (you) you.seen = Date.now() / 1000;
    return {
      ok: true,
      phase: this.phase,
      left: Math.max(0, Math.floor(this.deadline - Date.now() / 1000)),
      number: this.phase === "betting" ? null : this.number,
      spin: this.spin,
      history: this.history,
      note: this.note,
      bets: you ? { ...(you.bets as Record<string, number>) } : {},
      chip: you?.chip ?? 10,
      players: [...this.players.entries()].map(([key, row]) => ({
        name: row.name,
        you: key === pid,
        total: Object.values(row.bets as Record<string, number>).reduce((n, v) => n + v, 0),
        bets: Object.fromEntries(Object.entries(row.bets as Record<string, number>).filter(([, amount]) => amount > 0)),
      })),
    };
  }
}

class Rush {
  players = new Map<string, Seat>();
  drops: { x: number; y: number; kind: string; vy: number }[] = [];
  ends = Date.now() / 1000 + 40;
  spawn = 0;
  seq = 0;
  player(pid: string, name: string) {
    let row = this.players.get(pid);
    if (!row) {
      row = { name: name.slice(0, 24) || "Player", x: 180, score: 0, seen: Date.now() / 1000, settled: false };
      this.players.set(pid, row);
    }
    row.seen = Date.now() / 1000;
    row.name = name.slice(0, 24) || row.name;
    return row;
  }
  move(pid: string, name: string, x: number) {
    this.player(pid, name).x = Math.max(28, Math.min(332, x));
  }
  settle(row: Seat, pid: string) {
    if (row.settled) return;
    row.settled = true;
    const delta = Number(row.score);
    if (delta > 0) pay(pid, delta, "Floor Rush", "earn");
    else if (delta < 0) pay(pid, delta, "Floor Rush", "spend");
  }
  tick(now: number, dt: number) {
    if (now >= this.ends) {
      for (const [pid, row] of this.players) this.settle(row, pid);
      this.drops = [];
      this.ends = now + 40;
      this.spawn = 0;
      for (const row of this.players.values()) {
        row.score = 0;
        row.settled = false;
      }
    }
    for (const [pid, row] of [...this.players]) {
      if (now - Number(row.seen) > 8) {
        this.settle(row, pid);
        this.players.delete(pid);
      }
    }
    this.spawn -= dt;
    if (this.players.size && this.spawn <= 0) {
      this.spawn = 0.45;
      const roll = randomInt(100);
      const kind = roll > 86 ? "rare" : roll > 62 ? "rug" : "mint";
      this.drops.push({ x: 20 + randomInt(300), y: -10, kind, vy: 90 + randomInt(80) });
    }
    for (const drop of this.drops) drop.y += drop.vy * dt;
    const kept = [];
    for (const drop of this.drops) {
      let hit = false;
      if (drop.y > 424) {
        for (const row of this.players.values()) {
          if (Math.abs(drop.x - Number(row.x)) < 28) {
            row.score = Number(row.score) + (drop.kind === "rare" ? 15 : drop.kind === "rug" ? -8 : 5);
            hit = true;
            break;
          }
        }
      }
      if (!hit && drop.y <= 480) kept.push(drop);
    }
    this.drops = kept;
    this.seq += 1;
  }
  view(pid: string): View {
    const you = this.players.get(pid);
    return {
      ok: true,
      left: Math.max(0, Math.floor(this.ends - Date.now() / 1000)),
      seq: this.seq,
      you: you?.x ?? 180,
      score: you?.score ?? 0,
      drops: this.drops.map((d) => ({ x: d.x, y: d.y, kind: d.kind })),
      players: [...this.players.entries()].map(([key, row]) => ({ name: row.name, x: row.x, score: row.score, you: key === pid })),
    };
  }
}

if (!world.poker) {
  world.poker = new Poker();
  world.blackjack = new Blackjack();
  world.wheel = new Roulette();
  world.rush = new Rush();
  world.poker.balanceBots();
  world.blackjack.balanceBots();
}

function tickGame(game: string) {
  const now = Date.now() / 1000;
  if (game === "poker") world.poker.tick(now);
  else if (game === "blackjack") world.blackjack.tick(now);
  else if (game === "roulette") world.wheel.tick(now);
  else if (game === "rush") {
    const dt = world.last ? Math.min(0.25, Math.max(0.02, now - world.last)) : 0.05;
    world.last = now;
    world.rush.tick(now, dt);
  }
}

function ack(pid: string, ids: unknown) {
  if (!Array.isArray(ids)) return;
  const keep = new Set(ids.map((n) => Number(n)).filter((n) => Number.isFinite(n)));
  world.ledger = world.ledger.filter((row) => !(row.pid === pid && keep.has(row.id)));
}

function withLedger(view: View, pid: string) {
  view.ledger = world.ledger.filter((row) => row.pid === pid);
  return view;
}

let booted = false;

function ensureBoot() {
  if (booted) return;
  booted = true;
  if (!world.epoch) world.epoch = 1;
}

export function playTableState(body: Record<string, unknown>): View {
  ensureBoot();
  try {
    return playLoaded(body);
  } catch (err) {
    const message = err instanceof Error ? err.message : "The table stalled.";
    return { ok: false, error: message.slice(0, 160) };
  }
}

function playLoaded(body: Record<string, unknown>): View {
  const game = String(body.game || "");
  const pid = String(body.discord_id || "");
  const label = String(body.username || "Player").replace(/\s+/g, " ").trim().slice(0, 24) || "Player";
  const action = String(body.action || "state");
  const points = Number(body.points) || 0;
  ack(pid, body.ack);
  if (!pid) return { ok: false, error: "Open your /verify link again." };
  let note: string | null = null;
  if (game === "poker") {
    world.poker.touch(pid, points);
    if (action === "sit") note = world.poker.sit(pid, label, Number(body.seat) || 0, points);
    else if (action === "leave") note = world.poker.leave(pid);
    else if (action === "away") world.poker.presence(pid, false);
    else if (action === "here") world.poker.presence(pid, true);
    else if (action === "void") {
      const i = world.poker.find(pid);
      if (i >= 0) world.poker.seats[i] = null;
      world.ledger = world.ledger.filter((row) => row.pid !== pid);
      world.poker.balanceBots();
    } else if (action === "rebuy") note = world.poker.rebuy(pid);
    else if (action === "fold" || action === "call" || action === "raise") note = world.poker.act(pid, action);
    world.poker.touch(pid, points);
  } else if (game === "blackjack") {
    world.blackjack.touch(pid, points);
    if (action === "sit") note = world.blackjack.sit(pid, label, Number(body.seat) || 0);
    else if (action === "leave") note = world.blackjack.leave(pid);
    else if (action === "away") world.blackjack.presence(pid, false);
    else if (action === "here") world.blackjack.presence(pid, true);
    else if (action === "chip") note = world.blackjack.chip(pid, Number(body.amount) || 0);
    else if (action === "hit") note = world.blackjack.hit(pid);
    else if (action === "stand") note = world.blackjack.stand(pid);
    else if (action === "double") note = world.blackjack.double(pid);
    world.blackjack.touch(pid, points);
  } else if (game === "roulette") {
    if (action === "bet") note = world.wheel.place(pid, label, String(body.spot || ""), Number(body.amount) || 0, points);
    else if (action === "spin") note = world.wheel.close();
    else if (action === "clear") note = world.wheel.clear(pid, label);
    else if (action === "repeat") note = world.wheel.repeat(pid, label);
    else if (action === "chip") world.wheel.chip(pid, label, Number(body.amount) || 0);
    else if (action === "away") world.wheel.away(pid);
    else if (action === "here") world.wheel.here(pid, label);
    else world.wheel.player(pid, label);
  } else if (game === "rush") {
    if (action === "move") world.rush.move(pid, label, Number(body.x) || 180);
    else world.rush.player(pid, label);
  } else return { ok: false, error: "Unknown table." };
  tickGame(game);
  const view =
    game === "poker"
      ? world.poker.view(pid)
      : game === "blackjack"
        ? world.blackjack.view(pid)
        : game === "roulette"
          ? world.wheel.view(pid, label)
          : world.rush.view(pid);
  const withNote = withLedger(view, pid);
  if (note) {
    withNote.ok = false;
    withNote.error = note;
  }
  world.rev += 1;
  withNote.rev = world.rev;
  withNote.epoch = world.epoch;
  return withNote;
}
