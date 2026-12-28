// The punches. Times in seconds; hand 0 = lead, 1 = rear. Turn is how far the lead side points at the opponent, in degrees (the guard is 38 at the hips, 32 at the chest).
// load / hit: [hip turn, chest turn, lean forward, lean to the lead side, drop (cm), shift forward (cm), rear heel, lead heel]
const M = (name, hand, kind, s, a, r, dmg, sta, reach, load, hit, o = {}) => ({ name, hand, kind, s, a, r, dmg, sta, reach, load, hit, ...o });
export const MOVES = {
  j: M('Jab', 0, 'straight', 0.13, 0.05, 0.17, 3.4, 2.0, 1.33, [37, 26, 8, 0, 7, 0, 14, 0], [47, 56, 9, -3, 7, 7, 22, 0]),
  c: M('Cross', 1, 'straight', 0.19, 0.05, 0.25, 7.2, 3.6, 1.33, [42, 42, 8, -4, 8, 0, 14, 0], [6, -24, 12, 8, 8, 9, 48, 0], { piv: 38 }),
  lh: M('Lead hook', 0, 'hook', 0.21, 0.06, 0.25, 8.0, 4.0, 1.02, [22, 6, 9, 7, 9, 0, 10, 6], [58, 70, 7, -4, 7, 5, 18, 38], { piv: -34 }),
  rh: M('Rear hook', 1, 'hook', 0.24, 0.06, 0.28, 8.6, 4.4, 1.02, [48, 52, 9, -8, 9, 0, 10, 0], [-4, -40, 9, 5, 7, 7, 50, 0], { piv: 44 }),
  lu: M('Lead uppercut', 0, 'upper', 0.21, 0.06, 0.26, 8.2, 4.2, 0.96, [22, 10, 16, 15, 17, 0, 8, 8], [54, 56, 2, -3, 3, 5, 20, 26], { piv: -20 }),
  ru: M('Rear uppercut', 1, 'upper', 0.23, 0.06, 0.28, 9.2, 4.6, 0.98, [48, 50, 17, -15, 17, 0, 10, 0], [4, -20, 2, 5, 3, 7, 50, 0], { piv: 38 }),
  ov: M('Overhand', 1, 'over', 0.30, 0.06, 0.34, 12, 6.0, 1.22, [50, 60, 4, -10, 7, -3, 8, 0], [-4, -42, 22, 20, 12, 14, 54, 0], { piv: 48, big: 1 }),
  bo: M('Bolo punch', 1, 'bolo', 0.42, 0.07, 0.34, 12.5, 6.0, 1.05, [52, 62, 12, -14, 14, -2, 8, 0], [2, -28, 0, 6, 2, 10, 52, 0], { piv: 44, big: 1 }),
  gz: M('Gazelle hook', 0, 'hook', 0.34, 0.07, 0.34, 13, 6.4, 1.22, [16, -4, 18, 10, 20, -6, 20, 12], [62, 80, 6, -8, -2, 14, 40, 46], { piv: -46, leap: 0.55, big: 1 }),
  su: M('Superman punch', 1, 'straight', 0.36, 0.07, 0.38, 13.5, 6.6, 1.45, [46, 54, 10, -4, 14, -6, 20, 0], [0, -40, 26, 10, -4, 18, 78, 0], { piv: 40, leap: 0.7, big: 1, kick: 1 }),
  sh: M('Shovel hook', 0, 'shovel', 0.22, 0.06, 0.26, 8.4, 4.2, 0.98, [18, 4, 14, 14, 16, 0, 8, 6], [56, 64, 4, -3, 6, 6, 18, 32], { piv: -30 }),
  ck: M('Corkscrew uppercut', 1, 'cork', 0.29, 0.07, 0.34, 12.8, 6.2, 1.02, [52, 60, 22, -20, 24, 0, 8, 0], [-8, -44, -4, 8, -3, 10, 60, 0], { piv: 60, big: 1, hop: 0.05 }),
  hm: M('Haymaker', 1, 'hay', 0.40, 0.07, 0.42, 15, 7.5, 1.18, [54, 74, 2, -14, 8, -6, 6, 0], [-10, -56, 16, 14, 10, 14, 60, 0], { piv: 56, big: 1 }),
};
for (const [k, m] of Object.entries(MOVES)) { m.id = k; m.body = 0; const b = MOVES[k + 'b'] = { ...m, id: k + 'b', body: 1, name: m.name + ' to the body', dmg: m.dmg * 0.82, load: [...m.load], hit: [...m.hit] }; b.load[4] += 9; b.hit[4] += m.kind === 'upper' || m.kind === 'shovel' ? 10 : 15; b.hit[2] += 9; b.load[2] += 6; b.s += 0.015; }
