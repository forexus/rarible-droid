// No-Limit Texas Hold'em: cards, hand ranking and the table rules. No drawing, no network: this
// file is what the automated rule tests run against.
//
// A card is a number 0..51: rank = c >> 2 (0 = Two ... 12 = Ace), suit = c & 3.
export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';
export const SEATS = 8;
const RANK_NAME = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];
const plural = (r) => (r === 4 ? 'Sixes' : RANK_NAME[r] + 's');
export const cardName = (c) => RANKS[c >> 2] + SUITS[c & 3];
export const parseCard = (s) => RANKS.indexOf(s[0]) * 4 + SUITS.indexOf(s[1]);

function randomInt(n) {   // unbiased 0..n-1
  const c = globalThis.crypto;
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / n) * n;
  for (;;) { c.getRandomValues(buf); if (buf[0] < limit) return buf[0] % n; }
}
export function shuffledDeck() {
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}

// highest card of the best straight in a rank bitmask (bit r = rank r present), or -1. The wheel (A-5) tops at 3.
function straightTop(mask) {
  for (let top = 12; top >= 4; top--) if (((mask >> (top - 4)) & 31) === 31) return top;
  if ((mask & 0x100f) === 0x100f) return 3;
  return -1;
}

/** Best five-card hand from 5 to 7 cards: { score (higher wins, equal ties), cat, name, best: the five cards }. */
export function evaluate(cards) {
  const count = new Array(13).fill(0), bySuit = [[], [], [], []];
  let mask = 0;
  for (const c of cards) { count[c >> 2]++; bySuit[c & 3].push(c); mask |= 1 << (c >> 2); }
  const pick = (rank, n, suit) => cards.filter((c) => (c >> 2) === rank && (suit === undefined || (c & 3) === suit)).slice(0, n);
  const straightCards = (top, suit) => { const out = []; for (let i = 0; i < 5; i++) { const r = top - i < 0 ? 12 : top - i; out.push(pick(r, 1, suit)[0]); } return out; };
  const pack = (cat, ks) => { let s = cat; for (let i = 0; i < 5; i++) s = s * 13 + (ks[i] ?? 0); return s; };
  const flush = bySuit.findIndex((s) => s.length >= 5);
  if (flush >= 0) {
    let fm = 0; for (const c of bySuit[flush]) fm |= 1 << (c >> 2);
    const top = straightTop(fm);
    if (top >= 0) return { score: pack(8, [top]), cat: 8, name: top === 12 ? 'Royal Flush' : `Straight Flush, ${RANK_NAME[top]} high`, best: straightCards(top, flush) };
  }
  const groups = [];   // [count, rank] sorted by count then rank
  for (let r = 12; r >= 0; r--) if (count[r]) groups.push([count[r], r]);
  groups.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const kickers = (skip, n) => { const out = []; for (let r = 12; r >= 0 && out.length < n; r--) if (count[r] && !skip.includes(r)) out.push(r); return out; };
  if (groups[0][0] === 4) {
    const q = groups[0][1], k = kickers([q], 1);
    return { score: pack(7, [q, ...k]), cat: 7, name: `Four of a Kind, ${plural(q)}`, best: [...pick(q, 4), ...pick(k[0], 1)] };
  }
  if (groups[0][0] === 3 && groups[1] && groups[1][0] >= 2) {
    const t = groups[0][1], p = groups[1][1];
    return { score: pack(6, [t, p]), cat: 6, name: `Full House, ${plural(t)} full of ${plural(p)}`, best: [...pick(t, 3), ...pick(p, 2)] };
  }
  if (flush >= 0) {
    const fs = bySuit[flush].slice().sort((a, b) => b - a).slice(0, 5);
    return { score: pack(5, fs.map((c) => c >> 2)), cat: 5, name: `Flush, ${RANK_NAME[fs[0] >> 2]} high`, best: fs };
  }
  const st = straightTop(mask);
  if (st >= 0) return { score: pack(4, [st]), cat: 4, name: `Straight, ${RANK_NAME[st]} high`, best: straightCards(st) };
  if (groups[0][0] === 3) {
    const t = groups[0][1], k = kickers([t], 2);
    return { score: pack(3, [t, ...k]), cat: 3, name: `Three of a Kind, ${plural(t)}`, best: [...pick(t, 3), ...k.flatMap((r) => pick(r, 1))] };
  }
  if (groups[0][0] === 2 && groups[1] && groups[1][0] === 2) {
    const a = groups[0][1], b = groups[1][1], k = kickers([a, b], 1);
    return { score: pack(2, [a, b, ...k]), cat: 2, name: `Two Pair, ${plural(a)} and ${plural(b)}`, best: [...pick(a, 2), ...pick(b, 2), ...k.flatMap((r) => pick(r, 1))] };
  }
  if (groups[0][0] === 2) {
    const p = groups[0][1], k = kickers([p], 3);
    return { score: pack(1, [p, ...k]), cat: 1, name: `Pair of ${plural(p)}`, best: [...pick(p, 2), ...k.flatMap((r) => pick(r, 1))] };
  }
  const k = kickers([], 5);
  return { score: pack(0, k), cat: 0, name: `${RANK_NAME[k[0]]} high`, best: k.flatMap((r) => pick(r, 1)) };
}

/**
 * One table. The host owns it. Betting is driven by act(); everything that takes time on screen
 * (dealing the next street, the showdown) waits in `pending` until the host calls advance().
 */
export class Table {
  constructor({ sb = 50, bb = 100, buyIn = 10000, deck = shuffledDeck } = {}) {
    this.sb = sb; this.bb = bb; this.buyIn = buyIn; this.newDeck = deck;
    this.seats = new Array(SEATS).fill(null);
    this.button = -1; this.hand = 0;
    this.street = 'idle';      // idle | pre | flop | turn | river | done
    this.board = []; this.deck = [];
    this.toAct = -1; this.curBet = 0; this.lastRaise = bb;
    this.pending = null;       // null | 'street' | 'showdown' | 'fold'
    this.result = null; this.events = []; this.evN = 0; this.revealed = false;
  }
  emit(t, data = {}) { this.events.push({ n: ++this.evN, t, ...data }); if (this.events.length > 24) this.events.shift(); }
  sit(i, who) { this.seats[i] = { stack: this.buyIn, bet: 0, put: 0, cards: null, folded: false, allin: false, inHand: false, acted: false, last: '', show: false, ...who }; return this.seats[i]; }
  leave(i) {
    const p = this.seats[i]; if (!p) return;
    if (p.inHand && !p.folded && this.street !== 'idle' && this.street !== 'done') {
      // a player who walks away mid-hand folds; their chips stay in the pot
      if (this.toAct === i) { this.act(i, 'fold'); } else { p.folded = true; p.last = 'fold'; this.emit('fold', { s: i }); this.afterFoldOutOfTurn(); }
      this.seats[i].gone = true;
    } else this.seats[i] = null;
  }
  afterFoldOutOfTurn() { if (this.live().length <= 1 && !this.pending) { this.toAct = -1; this.pending = 'fold'; } }
  inHandSeats() { return this.seats.map((p, i) => (p && p.inHand ? i : -1)).filter((i) => i >= 0); }
  live() { return this.inHandSeats().filter((i) => !this.seats[i].folded); }
  canAct(i) { const p = this.seats[i]; return !!p && p.inHand && !p.folded && !p.allin; }
  nextSeat(from, ok) { for (let k = 1; k <= SEATS; k++) { const i = (from + k) % SEATS; if (ok(i)) return i; } return -1; }
  pot() { return this.seats.reduce((s, p) => s + (p ? p.put : 0), 0); }

  /** Starts a hand if at least two players have chips. Returns false otherwise. */
  startHand() {
    for (let i = 0; i < SEATS; i++) if (this.seats[i] && this.seats[i].gone) this.seats[i] = null;
    for (const p of this.seats) if (p) { if (p.stack <= 0) { p.stack = this.buyIn; this.emit('rebuy', { s: this.seats.indexOf(p) }); } Object.assign(p, { bet: 0, put: 0, cards: null, folded: false, allin: false, acted: false, last: '', show: false, inHand: !p.sitOut }); }
    const players = this.inHandSeats();
    if (players.length < 2) { for (const p of this.seats) if (p) p.inHand = false; this.street = 'idle'; return false; }
    this.hand++; this.board = []; this.result = null; this.revealed = false; this.pending = null;
    this.deck = this.newDeck();
    const inH = (i) => this.seats[i] && this.seats[i].inHand;
    this.button = this.nextSeat(this.button, inH);
    // heads-up: the button posts the small blind and acts first before the flop
    const sbSeat = players.length === 2 ? this.button : this.nextSeat(this.button, inH);
    const bbSeat = this.nextSeat(sbSeat, inH);
    this.sbSeat = sbSeat; this.bbSeat = bbSeat;
    for (let r = 0; r < 2; r++) for (let k = 0, i = sbSeat; k < players.length; k++, i = this.nextSeat(i, inH)) { const p = this.seats[i]; (p.cards = p.cards || []).push(this.deck.pop()); }
    this.street = 'pre';
    this.emit('deal', { b: this.button });
    this.post(sbSeat, this.sb, 'sb'); this.post(bbSeat, this.bb, 'bb');
    this.curBet = this.bb; this.lastRaise = this.bb;
    this.toAct = this.nextSeat(bbSeat, (i) => this.canAct(i));
    if (this.toAct < 0 || this.roundDone()) { this.toAct = -1; this.pending = 'street'; }
    return true;
  }
  post(i, amt, kind) {
    const p = this.seats[i]; const a = Math.min(amt, p.stack);
    p.stack -= a; p.bet += a; p.put += a; if (p.stack === 0) p.allin = true;
    p.last = kind; this.emit('blind', { s: i, a, k: kind });
  }
  roundDone() { return this.inHandSeats().every((i) => { const p = this.seats[i]; return p.folded || p.allin || (p.acted && p.bet === this.curBet); }); }
  nextActor(from) { return this.nextSeat(from, (i) => this.canAct(i) && (!this.seats[i].acted || this.seats[i].bet < this.curBet)) >= 0; }

  /** What the player to act may do: { check, call (chips to add), raise, minTo, maxTo } (minTo/maxTo are total bets this street). */
  legal(i = this.toAct) {
    const p = this.seats[i]; if (!p || i !== this.toAct) return null;
    const owe = this.curBet - p.bet, maxTo = p.bet + p.stack;
    // a raise is closed to a player who already acted and now only faces an all-in smaller than a full raise
    const others = this.live().some((j) => j !== i && !this.seats[j].allin);
    const raise = !p.acted && maxTo > this.curBet && others;
    return { check: owe <= 0, call: Math.min(Math.max(owe, 0), p.stack), raise, minTo: Math.min(maxTo, this.curBet + this.lastRaise), maxTo };
  }
  /** type: fold | check | call | raise (amount = total bet this street; "bet" is a raise from zero). Returns true when accepted. */
  act(i, type, amount = 0) {
    const L = this.legal(i); if (!L) return false;
    const p = this.seats[i];
    if (type === 'check') { if (!L.check) return false; p.last = 'check'; this.emit('check', { s: i }); }
    else if (type === 'fold') { p.folded = true; p.last = 'fold'; this.emit('fold', { s: i }); }
    else if (type === 'call') {
      if (L.check) return false;
      p.stack -= L.call; p.bet += L.call; p.put += L.call; if (p.stack === 0) p.allin = true;
      p.last = p.allin ? 'allin' : 'call'; this.emit('call', { s: i, a: L.call, allin: p.allin });
    } else if (type === 'raise') {
      amount = Math.floor(amount);
      if (!L.raise || !(amount >= L.minTo && amount <= L.maxTo)) return false;
      const add = amount - p.bet, by = amount - this.curBet, opening = this.curBet === 0;
      p.stack -= add; p.bet = amount; p.put += add; if (p.stack === 0) p.allin = true;
      if (by >= this.lastRaise) { this.lastRaise = by; for (const j of this.inHandSeats()) if (j !== i) this.seats[j].acted = false; }   // a full raise reopens the betting
      this.curBet = amount;
      p.last = p.allin ? 'allin' : opening ? 'bet' : 'raise'; this.emit(opening ? 'bet' : 'raise', { s: i, a: amount, allin: p.allin });
    } else return false;
    p.acted = true;
    if (this.live().length <= 1) { this.toAct = -1; this.pending = 'fold'; return true; }
    const nxt = this.nextSeat(i, (j) => this.canAct(j) && (!this.seats[j].acted || this.seats[j].bet < this.curBet));
    if (nxt >= 0) this.toAct = nxt;
    else { this.toAct = -1; this.pending = this.street === 'river' ? 'showdown' : 'street'; }
    return true;
  }
  // end of a betting round: an unmatched part of the biggest bet goes back to its owner
  collect() {
    const ids = this.inHandSeats();
    const bets = ids.map((i) => this.seats[i].bet).sort((a, b) => b - a);
    const top = ids.find((j) => this.seats[j].bet === bets[0]);
    if (bets.length > 1 && bets[0] > bets[1] && !this.seats[top].folded) {   // a player who bet and then left gets nothing back
      const i = top, p = this.seats[i], back = bets[0] - bets[1];
      p.bet -= back; p.put -= back; p.stack += back; if (p.stack > 0) p.allin = false;
      this.emit('back', { s: i, a: back });
    }
    if (ids.some((i) => this.seats[i].bet > 0)) this.emit('collect');
    for (const i of ids) { const p = this.seats[i]; p.bet = 0; p.acted = false; if (!p.folded && !p.allin) p.last = ''; }
    this.curBet = 0; this.lastRaise = this.bb;
  }
  /** Carries out whatever is pending. Returns what happened: 'fold' | 'flop' | 'turn' | 'river' | 'showdown'. */
  advance() {
    const what = this.pending; if (!what) return null;
    this.pending = null;
    this.collect();
    if (what === 'fold' || this.live().length <= 1) { this.finish(false); return 'fold'; }
    if (what === 'showdown' || this.street === 'river') { this.finish(true); return 'showdown'; }
    const next = { pre: 'flop', flop: 'turn', turn: 'river' }[this.street];
    this.deck.pop();   // burn
    const n = next === 'flop' ? 3 : 1;
    for (let k = 0; k < n; k++) this.board.push(this.deck.pop());
    this.street = next; this.emit('street', { st: next });
    const actors = this.live().filter((i) => !this.seats[i].allin);
    if (actors.length >= 2) this.toAct = this.nextSeat(this.button, (i) => this.canAct(i));
    else { this.toAct = -1; this.pending = next === 'river' ? 'showdown' : 'street'; if (!this.revealed) { this.revealed = true; for (const i of this.live()) this.seats[i].show = true; this.emit('reveal'); } }
    return next;
  }
  /** Side pots from what everyone put in: [{ amt, seats: [eligible] }], main pot first. */
  pots() {
    const ids = this.inHandSeats().filter((i) => this.seats[i].put > 0);
    const levels = [...new Set(ids.filter((i) => !this.seats[i].folded).map((i) => this.seats[i].put))].sort((a, b) => a - b);
    const out = []; let prev = 0;
    for (const lv of levels) {
      const amt = ids.reduce((s, i) => s + Math.min(this.seats[i].put, lv) - Math.min(this.seats[i].put, prev), 0);
      const seats = ids.filter((i) => !this.seats[i].folded && this.seats[i].put >= lv);
      const last = out[out.length - 1];
      if (last && last.seats.join() === seats.join()) last.amt += amt; else if (amt > 0) out.push({ amt, seats });
      prev = lv;
    }
    // chips put in above the highest live level by players who folded belong to the last pot
    const extra = ids.reduce((s, i) => s + Math.max(0, this.seats[i].put - prev), 0);
    if (extra && out.length) out[out.length - 1].amt += extra;
    else if (extra) out.push({ amt: extra, seats: this.live() });   // everyone who paid has folded or left
    return out;
  }
  finish(showdown) {
    const live = this.live(), res = { pots: [], showdown };
    const hands = {};
    if (showdown) for (const i of live) { hands[i] = evaluate([...this.seats[i].cards, ...this.board]); this.seats[i].show = true; }
    for (const pot of this.pots()) {
      let winners;
      if (!showdown) winners = live.slice(0, 1);
      else { const best = Math.max(...pot.seats.map((i) => hands[i].score)); winners = pot.seats.filter((i) => hands[i].score === best); }
      // split evenly; odd chips go one at a time starting with the first winner left of the button
      const order = []; for (let k = 1; k <= SEATS; k++) { const i = (this.button + k) % SEATS; if (winners.includes(i)) order.push(i); }
      const share = Math.floor(pot.amt / order.length); let odd = pot.amt - share * order.length;
      const wins = order.map((i) => { const a = share + (odd-- > 0 ? 1 : 0); this.seats[i].stack += a; return { s: i, a }; });
      res.pots.push({ amt: pot.amt, wins, name: showdown ? hands[order[0]].name : '', best: showdown ? hands[order[0]].best : [] });
    }
    if (showdown) res.hands = Object.fromEntries(live.map((i) => [i, hands[i].name]));
    this.result = res; this.street = 'done'; this.toAct = -1;
    for (const p of this.seats) if (p) { p.bet = 0; }
    this.emit('win', { r: res });
  }
}
