import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, evaluate, parseCard, shuffledDeck, SEATS } from '../js/poker.js';
const H = (s) => s.split(' ').map(parseCard);
const ev = (s) => evaluate(H(s));
// a deck that deals the given cards in order (hole cards round-robin from the small blind, then burn+board)
const stacked = (order) => () => { const rest = shuffledDeck().filter((c) => !order.includes(c)); return [...rest, ...order.slice().reverse()]; };

test('hand ranking order and names', () => {
  const ladder = ['As Ks Qs Js Ts 2d 3c', '9h 8h 7h 6h 5h Ad Ac', 'Kd Kc Kh Ks 2d 3c 4s', 'Qd Qc Qh 2s 2d 3c 4s', 'Ah 9h 7h 4h 2h Kd Kc', '9d 8c 7h 6s 5d Ac Ad', '7d 7c 7h As Kd 3c 4s', 'Jd Jc 4h 4s Ad 3c 2s', 'Td Tc Ah Ks 2d 3c 4s', 'Ad Kc Jh 9s 7d 3c 2s'];
  const scores = ladder.map((s) => ev(s).score);
  for (let i = 1; i < scores.length; i++) assert.ok(scores[i - 1] > scores[i], ladder[i]);
  assert.equal(ev(ladder[0]).name, 'Royal Flush');
  assert.equal(ev(ladder[3]).name, 'Full House, Queens full of Twos');
});
test('wheel is the lowest straight; ace plays high or low', () => {
  assert.equal(ev('As 2d 3c 4h 5s Kd Qc').name, 'Straight, Five high');
  assert.ok(ev('2d 3c 4h 5s 6d Kd Qc').score > ev('As 2d 3c 4h 5s Kd Qc').score);
  assert.equal(ev('As 2s 3s 4s 5s Kd Qc').cat, 8);
  assert.equal(ev('Qs Ks As 2d 3c 9h 8h').cat, 0);   // no wrap-around straight
});
test('kickers and ties', () => {
  assert.ok(ev('As Ad Kc 7h 5s 3d 2c').score > ev('Ah Ac Qc 7h 5s 3d 2c').score);
  assert.equal(ev('As Kd 9c 8h 7s 6d 5c').score, ev('2s 3d 9c 8h 7s 6d 5c').score);   // board plays
  assert.equal(ev('Ah Ad Ac Ks Kd Kc 2s').name, 'Full House, Aces full of Kings');
  assert.ok(ev('Ks Kd 7c 7h 5s 5d Ac').score > ev('Ks Kd 7c 7h 5s 5d Qc').score);    // third pair is not used; kicker is
  assert.equal(ev('2s 2d 2c 2h As Ad Ac').best.length, 5);
});
function table(n, opts = {}) { const t = new Table(opts); for (let i = 0; i < n; i++) t.sit(i, { id: 'p' + i }); return t; }

test('blinds, first to act, big blind option', () => {
  const t = table(4); t.startHand();
  assert.equal(t.button, 0); assert.equal(t.sbSeat, 1); assert.equal(t.bbSeat, 2); assert.equal(t.toAct, 3);
  assert.ok(t.act(3, 'call')); assert.ok(t.act(0, 'call')); assert.ok(t.act(1, 'call'));
  assert.equal(t.toAct, 2); assert.equal(t.legal().check, true); assert.equal(t.legal().raise, true);
  assert.ok(t.act(2, 'check')); assert.equal(t.pending, 'street');
  assert.equal(t.advance(), 'flop'); assert.equal(t.board.length, 3); assert.equal(t.toAct, 1);   // first live seat left of the button
});
test('heads-up: button is small blind, acts first before the flop and last after', () => {
  const t = table(2); t.startHand();
  assert.equal(t.sbSeat, t.button); assert.equal(t.toAct, t.button);
  t.act(t.button, 'call'); t.act(t.bbSeat, 'check'); t.advance();
  assert.equal(t.toAct, t.bbSeat);
});
test('minimum raise, and a short all-in does not reopen the betting', () => {
  const t = table(3); t.seats[2].stack = 450; t.startHand();   // button 0, sb 1, bb 2 (short)
  assert.equal(t.legal().minTo, 200);
  assert.equal(t.act(0, 'raise', 150), false);
  assert.ok(t.act(0, 'raise', 300));               // raise of 200
  assert.equal(t.legal(1).minTo, 500);
  assert.ok(t.act(1, 'call'));
  assert.ok(t.act(2, 'raise', 450));               // all-in, only 150 more: not a full raise
  assert.equal(t.toAct, 0);
  assert.equal(t.legal().raise, false); assert.equal(t.legal().call, 150);
  assert.ok(t.act(0, 'call')); assert.ok(t.act(1, 'call')); assert.equal(t.pending, 'street');
});
test('side pots: short stack wins the main pot only', () => {
  // seat0 button; hole cards dealt from sb(1): 1,2,0 then again
  const order = H('Kd 2c As Kc 3d Ah').concat(H('9s'), H('Qs 7h 4d'), H('9c'), H('8s'), H('9d'), H('5c'));
  const t = table(3, { deck: stacked(order) });
  t.seats[0].stack = 1000; t.seats[1].stack = 5000; t.seats[2].stack = 5000;   // seat0 gets As Ah
  t.startHand();
  assert.deepEqual(t.seats[0].cards.map((c) => c >> 2), [12, 12]);
  t.act(0, 'raise', 1000); t.act(1, 'raise', 3000); t.act(2, 'call');
  t.advance(); t.act(1, 'check'); t.act(2, 'check'); t.advance(); t.act(1, 'check'); t.act(2, 'check'); t.advance(); t.act(1, 'check'); t.act(2, 'check');
  assert.equal(t.advance(), 'showdown');
  assert.equal(t.result.pots.length, 2);
  assert.equal(t.result.pots[0].amt, 3000); assert.deepEqual(t.result.pots[0].wins, [{ s: 0, a: 3000 }]);
  assert.equal(t.result.pots[1].amt, 4000); assert.deepEqual(t.result.pots[1].wins, [{ s: 1, a: 4000 }]);   // kings beat 3-2
  assert.equal(t.seats[0].stack, 3000);
});
test('split pot gives the odd chip to the first winner left of the button', () => {
  const order = H('As 2c Ad Kc 3d Kh').concat(H('9s'), H('Qs Jh Td'), H('9c'), H('7s'), H('9d'), H('5c'));   // seats 1 and 0 both make broadway
  const t = table(3, { deck: stacked(order), sb: 25, bb: 50 });
  t.startHand();   // button 0, sb 1 (As Kc), bb 2 (2c 3d), seat 0 (Ad Kh)
  t.act(0, 'raise', 150); t.act(1, 'call'); t.act(2, 'call');
  t.advance(); t.act(1, 'check'); t.act(2, 'raise', 75); t.act(0, 'call'); t.act(1, 'call');
  t.advance(); t.act(1, 'check'); t.act(2, 'fold'); t.act(0, 'check');
  t.advance(); t.act(1, 'check'); t.act(0, 'check'); t.advance();
  assert.equal(t.result.pots[0].amt, 675);
  assert.deepEqual(t.result.pots[0].wins, [{ s: 1, a: 338 }, { s: 0, a: 337 }]);
});
test('uncalled bet is returned; everyone folding ends the hand without a showdown', () => {
  const t = table(3); t.startHand();
  t.act(0, 'raise', 1000); t.act(1, 'fold'); t.act(2, 'fold');
  assert.equal(t.pending, 'fold'); assert.equal(t.advance(), 'fold');
  assert.equal(t.result.showdown, false); assert.equal(t.seats[0].stack, 10150);
});
test('all-in before the river runs the board out with hands shown', () => {
  const t = table(2); t.startHand();
  const b = t.button, o = t.bbSeat;
  t.act(b, 'raise', 10000); t.act(o, 'call');
  assert.equal(t.advance(), 'flop'); assert.equal(t.toAct, -1); assert.ok(t.seats[b].show && t.seats[o].show);
  assert.equal(t.advance(), 'turn'); assert.equal(t.advance(), 'river'); assert.equal(t.advance(), 'showdown');
  assert.equal(t.seats[0].stack + t.seats[1].stack, 20000);
});
test('10,000 random hands: chips are conserved and every hand finishes', () => {
  const t = table(SEATS); let rnd = 12345; const r = () => (rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const total = () => t.seats.reduce((s, p) => s + (p ? p.stack + p.put : 0), 0);
  let expected = total();
  for (let h = 0; h < 10000; h++) {
    for (const p of t.seats) if (p.stack <= 0) expected += t.buyIn;   // rebuys add chips
    assert.ok(t.startHand());
    let steps = 0;
    while (t.street !== 'done') {
      assert.ok(++steps < 400, 'hand did not finish');
      if (t.toAct >= 0) {
        const L = t.legal(), x = r(); let ok;
        if (L.raise && x < 0.25) ok = t.act(t.toAct, 'raise', x < 0.05 ? L.maxTo : Math.min(L.maxTo, L.minTo + Math.floor(r() * 600)));
        else if (L.check) ok = t.act(t.toAct, 'check');
        else ok = t.act(t.toAct, x < 0.7 ? 'call' : 'fold');
        assert.ok(ok);
      } else assert.ok(t.advance());
      assert.equal(t.seats.reduce((s, p) => s + p.stack + (t.street === 'done' ? 0 : p.put), 0), expected);
      for (const p of t.seats) assert.ok(p.stack >= 0 && p.bet >= 0);
    }
    assert.equal(t.result.pots.reduce((s, p) => s + p.wins.reduce((a, w) => a + w.a, 0), 0), t.seats.reduce((s, p) => s + p.put, 0));
  }
});
