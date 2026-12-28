// The rules of the table and where everything sits on the felt. The server decides every spin and
// every payout; this copy is for drawing the layout, naming a bet, lighting up the numbers it
// covers, and for the practice wheel that runs when the game is opened outside Rarible Droid.
export const EURO = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const YELLOW = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);   // yellow is this table's red
export const BET = 100;
export const colourOf = (n) => (n === 0 ? 'green' : YELLOW.has(n) ? 'yellow' : 'black');

export function covers(spot, n) {
  if (spot === 'n' + n) return true;
  if (spot === 'red' || spot === 'yellow') return YELLOW.has(n);
  if (spot === 'black') return n > 0 && !YELLOW.has(n);
  if (spot === 'odd') return n > 0 && n % 2 === 1;
  if (spot === 'even') return n > 0 && n % 2 === 0;
  if (spot === 'low') return n >= 1 && n <= 18;
  if (spot === 'high') return n >= 19 && n <= 36;
  if (spot === 'd1') return n >= 1 && n <= 12;
  if (spot === 'd2') return n >= 13 && n <= 24;
  if (spot === 'd3') return n >= 25 && n <= 36;
  if (spot === 'c1') return n > 0 && n % 3 === 1;
  if (spot === 'c2') return n > 0 && n % 3 === 2;
  if (spot === 'c3') return n > 0 && n % 3 === 0;
  if (spot === 'ff') return n >= 0 && n <= 3;
  if (spot === 'st-0-1') return n === 0 || n === 1 || n === 2;
  if (spot === 'st-0-2') return n === 0 || n === 2 || n === 3;
  const p = spot.split('-');
  if (p[0] === 'sp' && p.length === 3) return n === +p[1] || n === +p[2];
  if (p[0] === 'st' && p.length === 2) return n >= +p[1] && n <= +p[1] + 2;
  if (p[0] === 'cr') { const c = +p[1]; return n === c || n === c + 1 || n === c + 3 || n === c + 4; }
  if (p[0] === 'sx') return n >= +p[1] && n <= +p[1] + 5;
  return false;
}
// what a winning chip returns, the chip itself included (a straight-up number: 36 = 35 to 1)
export function mult(spot) {
  if (/^n\d+$/.test(spot)) return 36;
  if (spot.startsWith('sp-')) return 18;
  if (spot.startsWith('st-')) return 12;
  if (spot.startsWith('cr-') || spot === 'ff') return 9;
  if (spot.startsWith('sx-')) return 6;
  if (/^[dc][123]$/.test(spot)) return 3;
  return 2;
}
export function label(spot) {
  const p = spot.split('-');
  if (/^n\d+$/.test(spot)) return 'Straight up ' + spot.slice(1);
  if (p[0] === 'sp') return `Split ${p[1]} / ${p[2]}`;
  if (spot === 'st-0-1') return 'Trio 0 / 1 / 2';
  if (spot === 'st-0-2') return 'Trio 0 / 2 / 3';
  if (p[0] === 'st') return `Street ${p[1]} to ${+p[1] + 2}`;
  if (p[0] === 'cr') return `Corner ${p[1]} / ${+p[1] + 1} / ${+p[1] + 3} / ${+p[1] + 4}`;
  if (p[0] === 'sx') return `Six line ${p[1]} to ${+p[1] + 5}`;
  return { ff: 'First four 0 to 3', red: 'Yellow', yellow: 'Yellow', black: 'Black', odd: 'Odd', even: 'Even', low: '1 to 18', high: '19 to 36',
    d1: '1st dozen', d2: '2nd dozen', d3: '3rd dozen', c1: 'Column 1 to 34', c2: 'Column 2 to 35', c3: 'Column 3 to 36' }[spot] || spot;
}

// ---------- the layout, in metres on the felt (x along the table, z across it towards the long side) ----------
// Two printings of the same layout: the wide one for screens that look across the table, and one
// with deeper boxes for tall phone screens, which look down the table's length and have room across it.
const OUTSIDE = ['low', 'even', 'red', 'black', 'odd', 'high'];
function makeLayout(tall) {
  const L = tall ? { ZX: -0.44, GX: -0.33, CW: 0.117, Z0: -0.53, CH: 0.24, DH: 0.17, OH: 0.17, EW: 0.11 } : { ZX: -0.46, GX: -0.33, CW: 0.117, Z0: -0.3, CH: 0.122, DH: 0.105, OH: 0.105, EW: 0.13 };
  L.GXE = L.GX + 12 * L.CW; L.ZB = L.Z0 + 3 * L.CH; L.ZD = L.ZB + L.DH; L.ZO = L.ZD + L.OH; L.XE = L.GXE + L.EW;
  const cellOf = (n) => { const c = Math.floor((n - 1) / 3), r = 2 - ((n - 1) % 3); return { c, r, x: L.GX + (c + 0.5) * L.CW, z: L.Z0 + (r + 0.5) * L.CH }; };
  // Every spot a chip can stand on: where its centre is, and what kind of place it is
  // (cell = a whole box, v = on a line between columns, h = on a line between rows, dot = on a crossing).
  const s = {}, put = (id, x, z, kind, w = 0, h = 0) => { s[id] = { id, x, z, kind, w, h }; };
  put('n0', (L.ZX + L.GX) / 2, L.Z0 + 1.5 * L.CH, 'cell', L.GX - L.ZX, 3 * L.CH);
  for (let n = 1; n <= 36; n++) {
    const { c, r, x, z } = cellOf(n);
    put('n' + n, x, z, 'cell', L.CW, L.CH);
    if (n % 3 !== 0) put(`sp-${n}-${n + 1}`, x, L.Z0 + r * L.CH, 'h');
    if (n <= 33) put(`sp-${n}-${n + 3}`, L.GX + (c + 1) * L.CW, z, 'v');
    if (n % 3 !== 0 && n <= 32) put(`cr-${n}`, L.GX + (c + 1) * L.CW, L.Z0 + r * L.CH, 'dot');
    if (n % 3 === 1) { put(`st-${n}`, x, L.ZB, 'h'); if (n <= 31) put(`sx-${n}`, L.GX + (c + 1) * L.CW, L.ZB, 'dot'); }
  }
  for (const n of [1, 2, 3]) put(`sp-0-${n}`, L.GX, cellOf(n).z, 'v');
  put('st-0-1', L.GX, L.Z0 + 2 * L.CH, 'dot'); put('st-0-2', L.GX, L.Z0 + L.CH, 'dot'); put('ff', L.GX, L.ZB, 'dot');
  for (let i = 0; i < 3; i++) {
    put('c' + (3 - i), L.GXE + L.EW / 2, L.Z0 + (i + 0.5) * L.CH, 'cell', L.EW, L.CH);
    put('d' + (i + 1), L.GX + (i * 4 + 2) * L.CW, L.ZB + L.DH / 2, 'cell', 4 * L.CW, L.DH);
  }
  OUTSIDE.forEach((id, i) => put(id, L.GX + (i * 2 + 1) * L.CW, L.ZD + L.OH / 2, 'cell', 2 * L.CW, L.OH));
  // Which spot a point on the felt belongs to. Lines and crossings win over the boxes around them;
  // reach is how far from a line still counts (a finger gets more than a mouse pointer).
  const spotAt = (x, z, reach = 0.02) => {
    let best = null, bd = 1e9;
    for (const id in s) {
      const p = s[id]; if (p.kind === 'cell') continue;
      const dx = Math.abs(x - p.x), dz = Math.abs(z - p.z);
      let d = 1e9;
      if (p.kind === 'dot') { const r = Math.hypot(dx, dz); if (r < reach * 1.35) d = r * 0.7; }
      else if (p.kind === 'v') { if (dx < reach && dz < L.CH / 2 - reach) d = dx; }
      else if (dx < L.CW / 2 - reach && dz < reach) d = dz;
      if (d < bd) { bd = d; best = id; }
    }
    if (best) return best;
    for (const id in s) { const p = s[id]; if (p.kind === 'cell' && Math.abs(x - p.x) <= p.w / 2 && Math.abs(z - p.z) <= p.h / 2) return id; }
    return null;
  };
  return { tall, L, cellOf, SPOTS: s, spotAt };
}
export const WIDE = makeLayout(false), TALL = makeLayout(true);
export const SPOTS = WIDE.SPOTS;      // the same spots exist on both printings; this one is for checking a name
export const numbersOf = (spot) => { const out = []; for (let n = 0; n <= 36; n++) if (covers(spot, n)) out.push(n); return out; };

// ---------- the practice wheel: the same rules and the same answers as the server, with play chips ----------
export class PracticeWheel {
  constructor(now = () => performance.now() / 1000) {
    this.now = now; this.phase = 'betting'; this.deadline = now() + 20; this.number = 0; this.spin = 0; this.history = [];
    this.bets = {}; this.last = null; this.result = null; this.points = 5000; this.times = { betting: 20, spinning: 10, payout: 5 };
    this.droids = [{ name: 'Sprocket', bets: {} }, { name: 'Vega', bets: {} }]; this.next = null;
  }
  tick() {
    const t = this.now();
    if (this.phase === 'betting' && this.droids.some((d) => !Object.keys(d.bets).length) && this.deadline - t < 14 && Object.keys(this.bets).length) {
      const ids = Object.keys(SPOTS); for (const d of this.droids) for (let i = 0; i < 3; i++) d.bets[ids[Math.floor(Math.random() * ids.length)]] = BET;
    }
    if (t < this.deadline) return;
    if (this.phase === 'betting') {
      if (!Object.keys(this.bets).length) { this.deadline = t + this.times.betting; return; }
      this.number = this.next != null ? this.next : EURO[Math.floor(Math.random() * 37)]; this.next = null; this.spin++; this.phase = 'spinning'; this.deadline = t + this.times.spinning;
    } else if (this.phase === 'spinning') {
      let back = 0, won = 0; const staked = Object.keys(this.bets).length * BET;
      for (const s in this.bets) if (covers(s, this.number)) { back += BET; won += BET * (mult(s) - 1); }
      this.points += back + won; this.last = { ...this.bets }; this.bets = {}; for (const d of this.droids) d.bets = {};
      this.result = { spin: this.spin, number: this.number, staked, back, won, cut: 0 };
      this.history = [this.number, ...this.history].slice(0, 16); this.phase = 'payout'; this.deadline = t + this.times.payout;
    } else { this.phase = 'betting'; this.deadline = t + this.times.betting; if (this.points < BET) this.points = 5000; }   // out of play chips: a fresh stack
  }
  act(action, body = {}) {
    this.tick(); let error = '';
    const open = this.phase === 'betting';
    if (action === 'bet') {
      if (!open) error = 'Betting is closed.'; else if (!SPOTS[body.spot] || body.amount !== BET) error = 'Bad bet.';
      else if (this.bets[body.spot]) error = 'You already have a chip there.'; else if (this.points < BET) error = 'Not enough chips.';
      else { this.bets[body.spot] = BET; this.points -= BET; }
    } else if (action === 'unbet') { if (!open) error = 'Betting is closed.'; else if (this.bets[body.spot]) { delete this.bets[body.spot]; this.points += BET; } }
    else if (action === 'clear') { if (!open) error = 'Betting is closed.'; else { this.points += BET * Object.keys(this.bets).length; this.bets = {}; } }
    else if (action === 'repeat') {
      const again = Object.keys(this.last || {}).filter((s) => !this.bets[s]);
      if (!open) error = 'Betting is closed.'; else if (!this.last) error = 'No previous bet.'; else if (!again.length) error = 'Those chips are already down.';
      else if (this.points < BET * again.length) error = 'Not enough chips.'; else { for (const s of again) this.bets[s] = BET; this.points -= BET * again.length; }
    }
    const left = Math.max(0, this.deadline - this.now());
    const view = { ok: !error, phase: this.phase, left: Math.floor(left), ms: Math.round(left * 1000), of: this.times[this.phase] * 1000, bet: BET, number: open ? null : this.number, spin: this.spin,
      history: this.history, bets: { ...this.bets }, result: this.result, points: this.points, practice: true,
      players: [{ name: 'You', you: true, total: BET * Object.keys(this.bets).length, bets: { ...this.bets } }, ...this.droids.map((d) => ({ name: d.name, you: false, total: BET * Object.keys(d.bets).length, bets: { ...d.bets } }))] };
    if (error) view.error = error;
    return view;
  }
}
