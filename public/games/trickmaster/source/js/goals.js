// Challenges with three medals each, and the lessons of the trick school.
const G = (id, name, text, secs, wx, sea, of, m, o = {}) => ({ id, name, text, secs, wx, sea, of, m, pieces: ['ramp', 'wave', 'gates', 'twin'], rogue: 0, ...o });
export const CHALLENGES = [
  G('first', 'FIRST FLIGHT', (n) => `Land ${n} tricks`, 45, 'day', 1.0, (s) => s.named, [5, 8, 12]),
  G('back', 'FLIP CLUB', (n) => `Land ${n} flips`, 60, 'day', 1.2, (s) => s.flips, [3, 7, 12]),
  G('rings', 'RING RUNNER', (n) => `Fly through ${n} rings`, 60, 'gold', 1.0, (s) => s.rings, [2, 4, 6], { pieces: ['gates', 'ramp', 'gates', 'twin'] }),
  G('combo', 'BIG COMBO', (n) => `Bank ${n.toLocaleString('en-US')} points in one combo`, 75, 'day', 1.3, (s) => s.best, [10000, 40000, 100000]),
  G('air', 'HANG TIME', (n) => `Stay in the air for ${n} seconds`, 60, 'gold', 1.7, (s) => Math.floor(s.bestAir * 10) / 10, [2.4, 3.0, 3.5]),
  G('water', 'SLIDE AND DIVE', (n) => `Do ${n} water tricks`, 60, 'day', 0.6, (s) => s.water, [6, 12, 18], { pieces: ['wave'] }),
  G('roll', 'BARREL KING', (n) => `Land ${n} barrel rolls`, 60, 'night', 1.4, (s) => s.rolls, [4, 9, 15]),
  G('book', 'TRICK BOOK', (n) => `Land ${n} different tricks`, 90, 'day', 1.4, (s) => s.kinds, [6, 11, 16]),
  G('yacht', 'YACHT CLUB', (n) => (n > 1 ? `Jump over ${n} yachts` : 'Jump over a yacht'), 75, 'gold', 0.8, (s) => s.yacht, [1, 2, 4], { pieces: ['yacht'] }),
  G('word', 'SPELL IT', (n) => `Collect ${n} letters`, 100, 'day', 1.0, (s) => s.letters, [2, 3, 5]),
  G('rogue', 'MONSTER HUNT', (n) => (n > 1 ? `Jump off ${n} rogue waves` : 'Jump off a rogue wave'), 90, 'storm', 1.6, (s) => s.monster, [1, 2, 3], { rogue: 19, pieces: ['wave'] }),
  G('spin', 'SPIN DOCTOR', (n) => `Land ${n} full flat spins`, 60, 'gold', 1.5, (s) => s.spins, [5, 11, 18]),
  G('perfect', 'SMOOTH OPERATOR', (n) => `Make ${n} perfect landings with a trick`, 75, 'night', 1.2, (s) => s.perfect, [6, 12, 18]),
  G('clean', 'NO SECOND CHANCE', (n) => `Score ${n.toLocaleString('en-US')} without a crash`, 90, 'gold', 1.6, (s) => s.score, [30000, 90000, 200000], { hard: 1 }),
  G('storm', 'STORM RIDER', (n) => `Score ${n.toLocaleString('en-US')} in the storm`, 90, 'storm', 2.7, (s) => s.score, [50000, 130000, 260000], { rogue: 34 }),
  G('master', 'TRICKMASTER', (n) => `Score ${n.toLocaleString('en-US')} at night`, 120, 'night', 2.0, (s) => s.score, [80000, 200000, 400000], { rogue: 36, pieces: ['ramp', 'yacht', 'gates', 'twin', 'wave'] }),
];
// k: keys, t: touch
export const LESSONS = [
  { h: 'RIDE', k: 'The jet ski rides by itself. Steer with [A] and [D].', t: 'The jet ski rides by itself. Steer with your left thumb.', ok: (r, m) => (m.a = (m.a || 0) + Math.abs(r.in?.x || 0)) > 100 },
  { h: 'TURBO', k: 'Hold [SHIFT] for turbo. Tricks fill it up again.', t: 'Hold TURBO. Tricks fill it up again.', ok: (r, m) => (m.a = (m.a || 0) + (r.boost ? 1 : 0)) > 50 },
  { h: 'JUMP', k: 'Hold [SPACE] to crouch. Let go on top of a wave.', t: 'Hold JUMP to crouch. Let go on top of a wave.', ok: (r, m, e) => e === 'land' && !r.nat && (m.a = (m.a || 0) + 1) >= 2 },
  { h: 'BACKFLIP', k: 'Jump, then hold [S] in the air. Let go when he is almost round.', t: 'Jump, then hold the stick down in the air. Let go when he is almost round.', ok: (r) => r.stat.flips > 0 },
  { h: 'BARREL ROLL', k: 'Jump, then hold [A] or [D] in the air.', t: 'Jump, then hold the stick to one side in the air.', ok: (r) => r.stat.rolls > 0 },
  { h: 'FLAT SPIN', k: 'Jump, then hold [Q] or [E].', t: 'Jump, then hold a side of the SPIN switch.', ok: (r) => r.stat.spins > 0 },
  { h: 'GRAB TRICK', k: 'Hold [J] in the air, and let go before you land.', t: 'Hold GRAB in the air, and let go before you land.', ok: (r, m, e, d) => e === 'score' && d.items.some((i) => !/^t/.test(i.id) || i.id === 'tomb' || i.id === 'tsunami' || i.id === 'turnd') },
  { h: 'TEN TRICKS', k: 'A direction with [J] or [K] gives another trick. Try [K] with [W].', t: 'A direction with GRAB or STUNT gives another trick. Try STUNT with the stick up.', ok: (r, m, e, d) => e === 'done' && d.key !== 'gn' && (m.a = 1), wait: 'land' },
  { h: 'COMBINE', k: 'Do a trick and a flip or a roll in one jump.', t: 'Do a trick and a flip or a roll in one jump.', ok: (r, m, e, d) => e === 'score' && d.items.length > 1 },
  { h: 'ON THE WATER', k: 'Keep a combo alive between jumps: [K] tail stand, [J] submarine, [S] with [A] or [D] power slide.', t: 'Keep a combo alive between jumps: STUNT tail stand, GRAB submarine, stick down and sideways power slide.', ok: (r, m, e, d) => e === 'score' && d.water },
  { h: 'TRICKMASTER MODE', k: 'The meter is full. Press [L]: double points and more air for twelve seconds.', t: 'The meter is full. Tap the STAR: double points and more air for twelve seconds.', pre: (r) => { r.sp = 1; }, ok: (r, m, e) => e === 'special' },
];
