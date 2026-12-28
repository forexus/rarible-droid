// The practice table: the same rules as the server's table (deploy/bot/blackjack21.py), dealt in
// the page for guests who have not verified. Play chips only; nothing here is ever saved or paid.
// A card is a number 0..51: rank = c >> 2 (0 = Two ... 12 = Ace), suit = c & 3.
const SEATS = 5, MIN = 10, MAX = 500, STEP = 10, DECKS = 6, CUT = 78, MAX_HANDS = 4, BUY = 10000;
const TURN = 20, BET_TIME = 15, INSURE_TIME = 10, YOU = 2;
const DROIDS = [[1, 'Sprocket', '#38e8ff'], [3, 'Vega', '#ff9f1c']];

export const cardValue = (c) => { const r = c >> 2; return r === 12 ? 11 : r >= 8 ? 10 : r + 2; };
export function total(cards) {
  let value = 0, aces = 0;
  for (const c of cards) { value += cardValue(c); if (c >> 2 === 12) aces++; }
  while (value > 21 && aces) { value -= 10; aces--; }
  return [value, aces > 0];
}
const natural = (cards) => cards.length === 2 && total(cards)[0] === 21;
const newShoe = (rnd) => {
  const shoe = Array.from({ length: DECKS * 52 }, (_, i) => i % 52);
  for (let i = shoe.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [shoe[i], shoe[j]] = [shoe[j], shoe[i]]; }
  return shoe;
};
const newHand = (bet) => ({ cards: [], bet, state: 'play', split: false, aces: false, result: '', pay: 0 });
const newSeat = (name, bot, col) => ({ name, bot, col, stack: BUY, wager: 0, ready: false, hands: [], inRound: false, ins: 0, asked: null, net: 0, last: '' });

export class PracticeTable {
  constructor(now = () => performance.now() / 1000, rnd = Math.random) {
    this.now = now; this.rnd = rnd; this.shoe = []; this.round = 0; this.events = []; this.evN = 0; this.until = 0; this.botAt = 0;
    this.seats = new Array(SEATS).fill(null);
    this.seats[YOU] = newSeat('You', false, '#fbf000');
    for (const [i, name, col] of DROIDS) this.seats[i] = newSeat(name, true, col);
    this.openBets(now());
  }
  emit(t, data = {}) { this.events.push({ n: ++this.evN, t, ...data }); if (this.events.length > 30) this.events.shift(); }
  draw() { if (!this.shoe.length) this.shoe = newShoe(this.rnd); return this.shoe.pop(); }
  playing() { return this.seats.flatMap((s, i) => (s && s.inRound ? [[i, s]] : [])); }

  openBets(now) {
    this.phase = 'bet'; this.dealer = []; this.hide = true; this.turn = null; this.result = null; this.deadline = now + BET_TIME;
    for (const s of this.seats) if (s) {
      if (s.bot) s.stack = BUY;
      Object.assign(s, { hands: [], wager: 0, ready: false, inRound: false, ins: 0, asked: null, last: '' });
    }
    this.emit('bets');
  }
  startRound(now) {
    for (const s of this.seats) if (s && s.bot) { s.wager = [20, 50, 50, 100][Math.floor(this.rnd() * 4)]; s.ready = true; }
    if (this.shoe.length < CUT) { this.shoe = newShoe(this.rnd); this.emit('shuffle'); }
    this.round++; this.dealer = []; this.hide = true; this.result = null;
    const ids = [];
    this.seats.forEach((s, i) => { if (!s) return; ids.push(i); s.stack -= s.wager; Object.assign(s, { hands: [newHand(s.wager)], inRound: true, ins: 0, asked: null, net: 0, last: '' }); });
    for (let k = 0; k < 2; k++) { for (const i of ids) this.seats[i].hands[0].cards.push(this.draw()); this.dealer.push(this.draw()); }
    for (const i of ids) { const h = this.seats[i].hands[0]; if (natural(h.cards)) h.state = 'bj'; }
    this.phase = 'deal'; this.turn = null; this.until = now + 0.28 * (2 * ids.length + 2) + 0.7;
    this.emit('deal', { seats: ids });
  }
  peek(now) { this.phase = 'peek'; this.until = now + 1.1; this.emit('peek'); }
  advance(now) {
    this.phase = 'play';
    for (const [i, s] of this.playing()) for (let h = 0; h < s.hands.length; h++) if (s.hands[h].state === 'play') { this.setTurn(now, i, h); return; }
    this.turn = null; this.phase = 'dealer'; this.hide = false;
    this.draws = this.playing().some(([, s]) => s.hands.some((h) => h.state === 'stand' || h.state === 'double'));
    this.until = Math.max(now, this.until) + 1;
    this.emit('reveal', { c: this.dealer[1] });
  }
  setTurn(now, i, h) { this.turn = [i, h]; const at = Math.max(now, this.until); this.deadline = at + TURN; this.botAt = at + 0.6 + this.rnd() * 0.7; }
  legal() {
    if (this.phase !== 'play' || !this.turn) return null;
    const s = this.seats[this.turn[0]], hand = s.hands[this.turn[1]], two = hand.cards.length === 2, can = s.stack >= hand.bet;
    return { hit: true, stand: true, double: two && can,
      split: two && cardValue(hand.cards[0]) === cardValue(hand.cards[1]) && s.hands.length < MAX_HANDS && can && !hand.aces,
      surrender: two && s.hands.length === 1 && !hand.split };
  }
  move(i, kind) {
    const now = this.now(), s = this.seats[i], h = this.turn[1], hand = s.hands[h], rules = this.legal();
    if (!rules[kind]) return 'You cannot do that with this hand.';
    s.last = kind;
    if (kind === 'hit') {
      const c = this.draw(); hand.cards.push(c); this.emit('hit', { s: i, h, c });
      const [v] = total(hand.cards);
      if (v > 21) { hand.state = 'bust'; this.emit('bust', { s: i, h }); } else if (v === 21) hand.state = 'stand';
    } else if (kind === 'stand') { hand.state = 'stand'; this.emit('stand', { s: i, h }); }
    else if (kind === 'double') {
      s.stack -= hand.bet; hand.bet *= 2;
      const c = this.draw(); hand.cards.push(c); hand.state = total(hand.cards)[0] > 21 ? 'bust' : 'double';
      this.emit('double', { s: i, h, c }); if (hand.state === 'bust') this.emit('bust', { s: i, h });
    } else if (kind === 'split') {
      s.stack -= hand.bet;
      const other = newHand(hand.bet); other.cards = [hand.cards.pop()];
      const aces = hand.cards[0] >> 2 === 12;
      for (const part of [hand, other]) { part.split = true; part.aces = aces; part.cards.push(this.draw()); if (aces || total(part.cards)[0] === 21) part.state = 'stand'; }
      s.hands.splice(h + 1, 0, other); this.emit('split', { s: i, h });
    } else { hand.state = 'surrender'; this.emit('surrender', { s: i, h }); }
    this.until = now + 0.5;
    if (hand.state === 'play') this.setTurn(now, i, h); else this.advance(now);
    return '';
  }
  botMove(i) {
    const hand = this.seats[i].hands[this.turn[1]], rules = this.legal(), [v, soft] = total(hand.cards), up = cardValue(this.dealer[0]), rank = hand.cards[0] >> 2;
    if (rules.split && (rank === 12 || rank === 6)) return 'split';   // aces and eights
    if (rules.double && !soft && (v === 10 || v === 11) && up < 10) return 'double';
    if (soft) return v <= 17 || (v === 18 && up >= 9) ? 'hit' : 'stand';
    return v <= 11 || (v <= 16 && up >= 7) ? 'hit' : 'stand';
  }
  settle(now) {
    this.hide = false;
    const [house] = total(this.dealer), bj = natural(this.dealer), rows = [];
    let most = 1;
    for (const [i, s] of this.playing()) {
      let staked = s.ins, back = bj ? s.ins * 3 : 0;
      for (const hand of s.hands) {
        staked += hand.bet;
        const [v] = total(hand.cards), end = (r, pay) => { hand.result = r; hand.pay = pay; };
        if (hand.state === 'surrender') end('surrender', Math.floor(hand.bet / 2));
        else if (hand.state === 'bust') end('lose', 0);
        else if (bj) { if (hand.state === 'bj') end('push', hand.bet); else end('lose', 0); }
        else if (hand.state === 'bj') end('bj', hand.bet + Math.floor((hand.bet * 3) / 2));
        else if (house > 21 || v > house) end('win', hand.bet * 2);
        else if (v === house) end('push', hand.bet);
        else end('lose', 0);
        back += hand.pay;
      }
      s.stack += back; s.net = back - staked; most = Math.max(most, s.hands.length);
      rows.push({ s: i, net: s.net, hands: s.hands.map((h) => ({ r: h.result, pay: h.pay })), ins: s.ins });
    }
    this.result = { dealer: house, bj, bust: house > 21, seats: rows };
    this.phase = 'done'; this.turn = null; this.emit('result', { r: this.result });
    this.until = now + 4.6 + 0.5 * (most - 1);
  }
  tick() {
    const now = this.now(), me = this.seats[YOU];
    if (this.phase === 'bet') { if (me.ready) this.startRound(now); else if (now >= this.deadline) this.deadline = now + BET_TIME; }
    else if (this.phase === 'deal' && now >= this.until) {
      const up = this.dealer[0];
      if (up >> 2 === 12) {
        this.phase = 'insure'; this.deadline = now + INSURE_TIME;
        for (const [, s] of this.playing()) if (s.bot || s.stack < Math.floor(s.hands[0].bet / 2)) s.asked = false;
        this.emit('insurance');
      } else if (cardValue(up) === 10) this.peek(now); else this.advance(now);
    } else if (this.phase === 'insure') { if (me.asked !== null || now >= this.deadline) { if (me.asked === null) me.asked = false; this.peek(now); } }
    else if (this.phase === 'peek' && now >= this.until) {
      if (natural(this.dealer)) { this.emit('reveal', { c: this.dealer[1] }); this.settle(now); } else this.advance(now);
    } else if (this.phase === 'play') {
      const i = this.turn[0];
      if (this.seats[i].bot) { if (now >= this.botAt) this.move(i, this.botMove(i)); }
      else if (now >= this.deadline + 0.6) while (this.phase === 'play' && this.turn && this.turn[0] === i) this.move(i, 'stand');
    } else if (this.phase === 'dealer' && now >= this.until) {
      if (this.draws && total(this.dealer)[0] < 17) { const c = this.draw(); this.dealer.push(c); this.emit('dcard', { c }); this.until = now + 0.85; } else this.settle(now);
    } else if (this.phase === 'done' && now >= this.until) {
      if (me.stack < MIN) { me.stack = BUY; this.emit('rebuy', { s: YOU }); }
      this.openBets(now);
    }
  }
  act(action, body = {}) {
    this.tick();
    const me = this.seats[YOU]; let error = '';
    if (action === 'bet') {
      const a = body.amount;
      if (this.phase !== 'bet' || me.ready) error = 'Bets are closed. Wait for the next round.';
      else if (!Number.isInteger(a) || a % STEP || a < MIN || a > MAX) error = `Bets are ${MIN} to ${MAX}, in steps of ${STEP}.`;
      else if (a > me.stack) error = 'You do not have the chips for that bet.';
      else { me.wager = a; me.ready = true; this.emit('bet', { s: YOU, a }); }
    } else if (action === 'insure') {
      const cost = me.hands.length ? Math.floor(me.hands[0].bet / 2) : 0;
      if (this.phase !== 'insure' || me.asked !== null) error = 'Insurance is not on offer right now.';
      else { me.asked = body.yes === true; if (me.asked) { me.stack -= cost; me.ins = cost; this.emit('insure', { s: YOU, a: cost }); } }
    } else if (['hit', 'stand', 'double', 'split', 'surrender'].includes(action)) {
      error = this.phase === 'play' && this.turn && this.turn[0] === YOU ? this.move(YOU, action) : 'It is not your turn.';
    }
    const view = this.view();
    if (error) { view.ok = false; view.error = error; }
    return view;
  }
  view() {
    const now = this.now(), me = this.seats[YOU], shown = this.hide && this.dealer.length === 2 ? [this.dealer[0], -1] : [...this.dealer];
    const timed = this.phase === 'play' || this.phase === 'bet' || this.phase === 'insure';
    return {
      ok: true, practice: true, game: 'blackjack', mode: 'solo', code: '', round: this.round, phase: this.phase, min: MIN, max: MAX, step: STEP, buy: BUY,
      dealer: shown, dealerTotal: total(shown.filter((c) => c >= 0))[0], turn: this.phase === 'play' && this.turn ? [...this.turn] : null,
      left: timed ? Math.round(Math.max(0, this.deadline - now) * 1000) : 0, turnMs: (this.phase === 'play' ? TURN : this.phase === 'insure' ? INSURE_TIME : BET_TIME) * 1000,
      L: this.turn && this.turn[0] === YOU ? this.legal() : null, ask: this.phase === 'insure' && me.asked === null,
      seats: this.seats.map((s, i) => (s ? { id: 's' + i, name: s.name, bot: s.bot, col: s.col, av: '', stack: s.stack, wager: this.phase === 'bet' ? s.wager : 0, ready: s.ready, inRound: s.inRound, out: false, last: s.last, ins: s.ins,
        net: this.phase === 'done' && s.inRound ? s.net : 0,
        hands: s.hands.map((h) => { const [v, soft] = total(h.cards); return { cards: [...h.cards], bet: h.bet, state: h.state, total: v, soft: soft && v <= 21, result: h.result, pay: h.pay }; }) } : null)),
      ev: this.events.slice(-16), result: this.phase === 'done' ? this.result : null, you: YOU, droids: true,
    };
  }
}
