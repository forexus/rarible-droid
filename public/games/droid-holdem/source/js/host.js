// The host's job: seat people, fill empty seats with droids, pace the hand, enforce the turn
// timer, and publish the table for everyone to draw. Only the host runs this.
import { Table, SEATS } from './poker.js';
import { botMove } from './bot.js';

export const TURN_MS = 25000;
const BOT_NAMES = ['Sprocket', 'Vega', 'Null', 'Pixel', 'Cobalt', 'Hex', 'Ratchet', 'Echo', 'Dynamo', 'Quark', 'Mint', 'Glitch'];
const COLORS = ['#fbf000', '#38e8ff', '#ff4d6d', '#7cff6b', '#b388ff', '#ff9f1c', '#ff6ad5', '#e8ecf4'];

export class Host {
  constructor(net, sealer, { bots = true, recover = null, fast = false } = {}) {
    this.net = net; this.sealer = sealer; this.bots = bots; this.k = fast ? 0.12 : 1;
    this.t = new Table();
    this.v = 0; this.nextAt = Date.now() + 1200 * this.k; this.pendAt = 0; this.turnKey = ''; this.deadline = 0; this.botAt = 0; this.lastPub = 0;
    this.mine = null; this.hid = Math.random().toString(36).slice(2, 8);
    if (recover) this.restore(recover);
    net.onHostMsg((d, from) => this.message(d, from));
    this.timer = setInterval(() => this.tick(), 120);
  }
  stop() { clearInterval(this.timer); }
  // a new host takes over a table mid-hand: the hand is cancelled and everyone gets their chips back
  restore(pub) {
    pub.seats.forEach((s, i) => { if (s) this.t.sit(i, { id: s.id, name: s.name, bot: s.bot, col: s.col, av: s.av, style: Math.random() }).stack = s.stack + (pub.street === 'done' ? 0 : s.put); });
    this.t.button = pub.button; this.t.hand = pub.hand; this.t.evN = (pub.ev.length ? pub.ev[pub.ev.length - 1].n : 0);
    if (pub.street !== 'done' && pub.street !== 'idle') this.t.emit('void');
    this.nextAt = Date.now() + 3000;
  }
  seatOf(id) { return this.t.seats.findIndex((p) => p && p.id === id && !p.gone); }
  between() { return this.t.street === 'idle' || this.t.street === 'done'; }
  seating() {
    const t = this.t, ids = this.net.ids();
    for (let i = 0; i < SEATS; i++) { const p = t.seats[i]; if (p && !p.bot && !p.gone && !ids.includes(p.id)) { t.leave(i); this.dirty = true; } }
    for (const id of ids) {
      if (this.seatOf(id) >= 0) { const p = t.seats[this.seatOf(id)], pr = this.net.getOf(id, 'p'); if (pr && pr.name && p.name !== pr.name) { p.name = pr.name; p.av = pr.av || ''; this.dirty = true; } continue; }
      const pr = this.net.getOf(id, 'p') || {};
      let i = t.seats.findIndex((p) => !p);
      if (i < 0 && this.between()) i = t.seats.findIndex((p) => p && p.bot);   // a member takes a droid's seat between hands
      if (i < 0) continue;
      const used = t.seats.filter(Boolean).map((p) => p.col);
      t.seats[i] = null;
      t.sit(i, { id, name: pr.name || 'Player', av: pr.av || '', bot: false, col: COLORS.find((c) => !used.includes(c)) || COLORS[i] });
      t.emit('sit', { s: i }); this.dirty = true;
    }
    if (this.bots && this.between()) {
      for (let i = 0; i < SEATS; i++) if (!t.seats[i]) {
        const usedN = t.seats.filter(Boolean).map((p) => p.name), used = t.seats.filter(Boolean).map((p) => p.col);
        const name = BOT_NAMES.filter((n) => !usedN.includes(n))[Math.floor(Math.random() * 4)] || 'Droid ' + i;
        t.sit(i, { id: 'bot' + i + '-' + Date.now().toString(36), name, bot: true, style: 0.2 + Math.random() * 0.7, col: COLORS.find((c) => !used.includes(c)) || COLORS[i] });
        this.dirty = true;
      }
    }
  }
  message(d, from) {
    const t = this.t, i = this.seatOf(from); if (i < 0 || !d) return;
    const p = t.seats[i];
    if (d.a === 'back') { p.sitOut = false; p.missed = 0; this.dirty = true; return; }
    if (d.a === 'out') { p.sitOut = true; this.dirty = true; return; }
    if (t.toAct !== i || d.h !== t.hand) return;
    if (['fold', 'check', 'call', 'raise'].includes(d.a) && t.act(i, d.a, Number(d.amt) || 0)) { p.missed = 0; this.afterAct(); }
  }
  afterAct() {
    this.dirty = true;
    if (this.t.pending) this.pendAt = Date.now() + (this.t.pending === 'fold' ? 900 : 1000) * this.k;
  }
  async deal() {
    const t = this.t; this.mine = null;
    const sealed = {};
    for (let i = 0; i < SEATS; i++) {
      const p = t.seats[i]; if (!p || p.bot || !p.inHand) continue;
      if (p.id === this.net.me()) { this.mine = { h: t.hand, cards: p.cards.slice() }; continue; }
      const pk = this.net.getOf(p.id, 'pk');
      if (pk) try { sealed[p.id] = await this.sealer.seal(pk, p.cards, t.hand); } catch (e) { /* that player sees their cards at showdown only */ }
    }
    this.net.setShared('hc', { h: t.hand, hk: this.sealer.pub, c: sealed });
  }
  tick() {
    const t = this.t, now = Date.now();
    if (!this.net.isHost()) return;
    this.seating();
    if (this.between()) {
      if (now >= this.nextAt) {
        if (t.startHand()) { this.deal(); this.dirty = true; this.dealUntil = now + (t.inHandSeats().length * 2 * 110 + 900) * this.k; if (t.pending) this.pendAt = this.dealUntil + 600 * this.k; }
        else { this.nextAt = now + 1000; if (t.street !== 'idle' || this.dirty) this.dirty = true; }
      }
    } else if (t.pending) {
      if (now >= this.pendAt) {
        const what = t.advance(); this.dirty = true;
        if (what === 'showdown') this.nextAt = now + (6500 + 1800 * (t.result.pots.length - 1)) * this.k;
        else if (what === 'fold') this.nextAt = now + 3200 * this.k;
        else { this.dealUntil = now + (what === 'flop' ? 1500 : 1000) * this.k; if (t.pending) this.pendAt = now + 2200 * this.k; }
      }
    } else if (t.toAct >= 0) {
      const key = t.hand + ':' + t.street + ':' + t.toAct + ':' + t.evN;
      if (key !== this.turnKey) {
        this.turnKey = key; const start = Math.max(now, this.dealUntil || 0);
        this.deadline = start + TURN_MS; this.botAt = start + (700 + Math.random() * 1700) * this.k; this.dirty = true;
      }
      const p = t.seats[t.toAct];
      if (p.bot) { if (now >= this.botAt) { const m = botMove(t, t.toAct, p.style); if (!t.act(t.toAct, m.type, m.amount)) t.act(t.toAct, t.legal().check ? 'check' : 'fold'); this.afterAct(); } }
      else if (now >= this.deadline + 600) {   // out of time: check when free, otherwise fold; twice in a row and the seat sits out
        p.missed = (p.missed || 0) + 1; if (p.missed >= 2) p.sitOut = true;
        t.act(t.toAct, t.legal().check ? 'check' : 'fold'); this.afterAct();
      }
    }
    if (this.dirty || now - this.lastPub > 2000) { this.dirty = false; this.lastPub = now; this.net.setShared('t', this.pub()); }
  }
  pub() {
    const t = this.t, now = Date.now(), L = t.toAct >= 0 ? t.legal() : null;
    return {
      v: ++this.v, hid: this.hid, hand: t.hand, street: t.street, button: t.button, sb: t.sb, bb: t.bb, board: t.board.slice(),
      pot: t.seats.reduce((s, p) => s + (p ? p.put - p.bet : 0), 0), toAct: t.toAct, left: t.toAct >= 0 ? Math.max(0, this.deadline - now) : 0, turnMs: TURN_MS,
      curBet: t.curBet, L, bots: this.bots,
      seats: t.seats.map((p) => p && !p.gone ? { id: p.id, name: p.name, bot: !!p.bot, col: p.col, av: p.av || '', stack: p.stack, bet: p.bet, put: p.put, folded: p.folded, allin: p.allin, inHand: p.inHand, out: !!p.sitOut, last: p.last, cards: p.show && p.cards ? p.cards.slice() : null } : null),
      ev: t.events.slice(-14), result: t.result,
    };
  }
}
