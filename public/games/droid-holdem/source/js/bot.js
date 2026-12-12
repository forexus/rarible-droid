// The house droids. They estimate how often their hand wins (by dealing out random endings),
// compare that with the price of calling, and mix in a little unpredictability.
import { evaluate } from './poker.js';

export function equity(hole, board, opponents, iters = 140) {
  const used = new Set([...hole, ...board]);
  const rest = []; for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
  let win = 0;
  for (let n = 0; n < iters; n++) {
    for (let i = 0; i < 2 * opponents + 5 - board.length; i++) { const j = i + Math.floor(Math.random() * (rest.length - i)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    let k = 2 * opponents;
    const full = board.concat(rest.slice(k, k + 5 - board.length));
    const mine = evaluate(hole.concat(full)).score;
    let best = 0, ties = 1;
    for (let o = 0; o < opponents; o++) { const s = evaluate([rest[o * 2], rest[o * 2 + 1], ...full]).score; if (s > best) best = s; }
    if (mine > best) win += 1; else if (mine === best) win += 1 / (ties + 1);
  }
  return win / iters;
}

/** A move for the seat to act: { type, amount }. `style` 0..1 is how loose and pushy this droid is. */
export function botMove(t, i, style = 0.5) {
  const L = t.legal(i), p = t.seats[i];
  const opp = Math.min(3, t.live().length - 1);
  const eq = equity(p.cards, t.board, Math.max(1, opp));
  const pot = t.pot(), price = L.call / Math.max(1, pot + L.call);
  const r = Math.random();
  const raiseTo = (frac) => { const to = Math.round((t.curBet + Math.max(t.lastRaise, pot * frac)) / t.bb) * t.bb; return Math.max(L.minTo, Math.min(L.maxTo, to)); };
  const strong = eq > 0.62 + 0.06 * opp - 0.1 * style, good = eq > 0.42 + 0.05 * opp - 0.08 * style;
  if (L.check) {
    if (L.raise && (strong ? r < 0.8 : good ? r < 0.3 : r < 0.07 * (0.5 + style))) return { type: 'raise', amount: raiseTo(strong ? 0.75 : 0.5) };
    return { type: 'check' };
  }
  if (L.raise && strong && r < 0.55) return { type: 'raise', amount: eq > 0.85 && r < 0.12 ? L.maxTo : raiseTo(0.8) };
  // calling a big part of the stack needs a real hand
  const commit = L.call / Math.max(1, p.stack + L.call);
  if (eq > price + 0.04 + commit * 0.18 - 0.05 * style || (strong && eq > price)) return { type: 'call' };
  if (L.raise && r < 0.03 * style && commit < 0.15) return { type: 'raise', amount: raiseTo(0.7) };   // the occasional bluff
  return { type: 'fold' };
}
