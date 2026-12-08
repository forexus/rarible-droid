// ============================================================================
// Rules — three rarity rings, six Drops (modes), four multiballs, The Grand Mint
// ============================================================================
const C_YEL = '#faff00', C_WHT = '#ffffff', C_ICE = '#8fd0ff', C_RED = '#ff4a2e', C_GRN = '#38f08a', C_ORG = '#ffa51e', C_VIO = '#b78cff', C_INK = '#0a0a0a';
const MAJ = ['orbitL', 'vault', 'rampL', 'ring', 'rampR', 'sauc', 'orbitR'];
const MAJN = { orbitL: 'LEFT ORBIT', vault: 'VAULT', rampL: 'LIST RAMP', ring: 'THE RING', rampR: 'BRIDGE RAMP', sauc: 'SWEEPER', orbitR: 'RIGHT ORBIT' };
const TYPES = { L: { n: 'LEGENDARY', need: 3, c: C_YEL }, R: { n: 'RARE', need: 7, c: C_WHT }, C: { n: 'COMMON', need: 9, c: C_ICE } };
const MODES = [
  { n: 'GAS WAR', d: 'CHASE THE LIT SHOT', type: 'chase', need: 4 },
  { n: 'BID BATTLE', d: 'ALTERNATE THE RAMPS', type: 'order', seq: ['rampL', 'rampR', 'rampL', 'rampR'] },
  { n: 'WHALE WATCH', d: 'ANY 6 SHOTS', type: 'any', need: 6 },
  { n: 'FLOOR DEFENSE', d: 'POUND THE BUMPERS', type: 'bumps', need: 20 },
  { n: 'RUG ESCAPE', d: 'BOTH ORBITS TWICE', type: 'set', set: { orbitL: 2, orbitR: 2 } },
  { n: 'GENESIS KEY', d: 'VAULT, SWEEPER, RING', type: 'order', seq: ['vault', 'sauc', 'ring'] },
];
const MBN = { col: 'COLLECTION', chain: 'CROSS-CHAIN', air: 'AIRDROP', sweep: 'FLOOR SWEEP' };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
let S = { mode: 'attract', score: 0, ball: 0, p: [0, 0, 0, 0, 0, 0], it: { L: 0, R: 0, C: 0 }, st: {}, lanes: [0, 0, 0], col: {}, mbp: {}, tilt: { w: 0, t: 0, on: false }, combo: { n: 0, t: 0, last: '' } };
let hiScore = 0;
try { hiScore = +localStorage.getItem('rarible_pinball_hi') || 0; } catch (e) { /* storage unavailable */ }
const msgs = [], pops = [], sparks = [];
let shake = 0, flashAll = 0;
function msg(a, b, col, dur) { msgs.push({ a, b: b || '', col: col || C_YEL, t: dur || 1.9 }); if (msgs.length > 3) msgs.splice(1, msgs.length - 3); }
function pop(b, txt, col) { if (b && b.x > 0) pops.push({ x: clamp(b.x, 40, 430), y: b.y - 16, txt, col: col || '#fff', t: 1 }); }
function burst(x, y, col, n) { for (let i = 0; i < (n || 10); i++) { const a = Math.random() * TAU, v = rnd(60, 260); sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: rnd(0.3, 0.7), col }); } }
function add(n, b, col) { if (S.tilt.on) return 0; n *= S.x2 > 0 ? 2 : 1; S.score += n; if (b && n >= 25000) pop(b, '+' + fmt(n), col); return n; }
function fresh() {
  return {
    mode: 'play', score: 0, ball: 1, eb: 0, bx: 1, p: [0, 0, 0, 0, 0, 0], cur: null, modeLit: true, won: 0,
    it: { L: 0, R: 0, C: 0 }, st: { orbitL: 'C', vault: 'R', rampL: 'L', rampR: 'R', sauc: 'C', orbitR: 'L' }, mystLit: false, sweepLit: false, frenzy: null,
    col: {}, colLit: false, bumps: 0, lockLit: false, locks: 0, pts: 0, airLit: false, mbp: {}, wizLit: false, wiz: 0, gateHits: 0,
    lanes: [0, 0, 0], x2: 0, saveL: true, saveR: true, mb: null, skill: null, bsave: 0, combo: { n: 0, t: 0, last: '' }, tilt: { w: 0, t: 0, on: false },
    ebLit: false, inPlay: false, launchQ: 0, launchT: 0, bonus: null, shots: 0, spins: 0, items: 0,
  };
}
const live = () => balls.length + S.launchQ;
function startGame() { balls = []; events.length = 0; msgs.length = 0; S = fresh(); AU.playing = true; AU.fast = false; BGATE.off = true; msg('RARIBLE', 'COLLECT · DROP · MINT', C_YEL, 1.6); startBall(); }
function startBall() {
  S.mode = 'play'; S.inPlay = true; S.tilt = { w: 0, t: 0, on: false }; S.combo = { n: 0, t: 0, last: '' };
  S.skill = { armed: true, t: 0, lane: Math.floor(Math.random() * 3), got: {} }; S.bsave = 0; S.saveArm = true; S.bonus = null; spawnShooter(false);
}
function spawnShooter(auto) { const b = newBall(499, 985, 0, 0); b.auto = auto ? 0.55 : 0; return b; }
function queueBalls(n) { S.launchQ += n; }
function launchBall(b, power) { b.vy = -power; b.vx = 0; b.auto = 0; sfx('launch'); }
// ---------------- rarity rings ----------------
function collect(t, b) {
  if (S.frenzy) return;
  const T = TYPES[t], it = S.it;
  if (it[t] >= T.need) return;
  it[t]++; S.items++; add(40000, b, T.c); sfx('letter');
  if (it[t] >= T.need) {
    if (t === 'L') { S.modeLit = true; msg('3 LEGENDARIES', 'DROP IS LIVE · SHOOT THE RING', C_YEL, 2.2); }
    if (t === 'R') { S.mystLit = true; msg('7 RARES', 'MYSTERY AT THE VAULT', C_WHT, 2.2); }
    if (t === 'C') { S.sweepLit = true; msg('9 COMMONS', 'FLOOR SWEEP AT THE SWEEPER', C_ICE, 2.2); }
    sfx('mode');
    if (it.L >= 3 && it.R >= 7 && it.C >= 9) { S.frenzy = { t: 20, val: 250000 }; msg('MINT FRENZY', 'EVERY SHOT IS A JACKPOT', C_YEL, 2.6); sfx('roar'); flashAll = 1; AU.fast = true; }
  } else if (!S.mb) msg(T.n + ' ' + it[t] + '/' + T.need, '', T.c, 0.8);
}
function nextType(id) {
  const order = ['L', 'R', 'C'], k = order.indexOf(S.st[id]);
  for (let i = 1; i <= 3; i++) { const t = order[(k + i) % 3]; if (S.it[t] < TYPES[t].need) { S.st[id] = t; return; } }
}
// ---------------- drops (modes) ----------------
function nextMode() { let i = S.p.indexOf(0); if (i < 0) i = S.p.indexOf(1); return i; }
function startMode() {
  const i = nextMode(); if (i < 0) return;
  const M = MODES[i], c = { i, t: 60, type: M.type, n: 0, need: M.need || 0, lit: {} };
  if (M.type === 'order') c.need = M.seq.length;
  if (M.type === 'set') { c.set = Object.assign({}, M.set); c.need = 4; }
  if (M.type === 'chase') c.lit = { [MAJ[Math.floor(Math.random() * 7)]]: 1 };
  S.cur = c; S.modeLit = false; if (S.it.L >= 3) S.it.L = 0; S.p[i] = Math.max(S.p[i], 1);
  msg('DROP ' + (i + 1) + ' · ' + M.n, M.d, C_YEL, 2.6); sfx('mode'); flashAll = 0.5; checkWiz();
}
function modeWants(id) {
  const c = S.cur; if (!c) return false;
  if (c.type === 'any') return MAJ.indexOf(id) >= 0;
  if (c.type === 'chase') return !!c.lit[id];
  if (c.type === 'order') return MODES[c.i].seq[c.n] === id;
  if (c.type === 'set') return c.set[id] > 0;
  return false;
}
function modeStep(b, pts) {
  const c = S.cur; c.n++; add(pts || 250000, b, C_YEL); sfx('letter');
  if (c.n >= c.need) return endMode(true, b);
  if (c.type !== 'bumps') msg(MODES[c.i].n, (c.need - c.n) + ' TO GO', C_YEL, 1);
}
function modeShot(id, b) {
  const c = S.cur; if (!c || !modeWants(id)) return;
  if (c.type === 'set') c.set[id]--;
  if (c.type === 'chase') { const pool = MAJ.filter((k) => k !== id); c.lit = { [pool[Math.floor(Math.random() * pool.length)]]: 1 }; }
  modeStep(b);
}
function endMode(win, b) {
  const c = S.cur; S.cur = null; if (!c) return;
  if (win) {
    if (S.p[c.i] !== 2) S.won++; S.p[c.i] = 2; S.bx++; const v = add(1000000 + 250000 * S.won, b, C_YEL);
    msg(MODES[c.i].n + ' SOLD OUT', fmt(v), C_YEL, 2.6); sfx('recruit'); flashAll = 1.2; shake = 7; if (b && b.x > 0) burst(b.x, b.y, C_YEL, 24);
    if (S.won === 3) { S.ebLit = true; msg('EXTRA BALL LIT', 'SHOOT THE VAULT', C_GRN); }
  } else { msg(MODES[c.i].n + ' ENDED', 'COLLECT 3 LEGENDARIES FOR THE NEXT DROP', C_WHT, 2); }
  checkWiz();
}
function checkWiz() { if (!S.wizLit && S.p.every((v) => v > 0) && S.mbp.col && S.mbp.chain && S.mbp.air) { S.wizLit = true; msg('THE GRAND MINT IS READY', 'SHOOT THE RING', C_YEL, 3); } }
// ---------------- multiballs ----------------
function startMB(kind, n, o) { S.mb = Object.assign({ kind }, o); S.mbp[kind] = 1; queueBalls(n); S.bsave = Math.max(S.bsave, 14); AU.fast = true; flashAll = 1; shake = 6; sfx('roar'); }
function endMB() {
  const m = S.mb; S.mb = null; AU.fast = !!S.frenzy;
  if (m.kind === 'mint') { S.p = [0, 0, 0, 0, 0, 0]; S.won = 0; S.mbp = {}; S.wiz++; S.modeLit = true; msg('COLLECTION RESET', 'DROP AGAIN', C_YEL); }
  else { msg('MULTIBALL OVER', '', C_WHT, 1.2); checkWiz(); }
}
function jackpot(b, v, label, col) {
  const got = add(v, b, col || C_ORG); msg(label || 'JACKPOT', fmt(got), col || C_ORG, 1.5); sfx(label && label.indexOf('SUPER') >= 0 ? 'super' : 'jackpot');
  flashAll = 0.6; shake = 5; if (b && b.x > 0) burst(b.x, b.y, col || C_ORG, 18);
}
function mbLit(id) {
  const m = S.mb; if (!m) return false;
  if (m.kind === 'col') return m.sup ? id === 'ring' : !!m.lit[id];
  if (m.kind === 'chain') return !!m.lit[id];
  if (m.kind === 'air') return id === 'orbitL' || id === 'orbitR';
  if (m.kind === 'sweep') return id === m.next;
  if (m.kind === 'mint') return m.charge >= 2 ? id === 'ring' : (id === 'rampL' || id === 'rampR');
  return false;
}
function mbHit(id, b) {
  const m = S.mb; if (!m || !mbLit(id)) return false;
  if (m.kind === 'col') {
    if (m.sup) { m.sup = false; MAJ.forEach((k) => (m.lit[k] = 1)); jackpot(b, 2000000, 'SUPER JACKPOT', C_YEL); }
    else { m.lit[id] = 0; jackpot(b, m.val, 'COLLECTION JACKPOT', C_ORG); if (!MAJ.some((k) => k !== 'ring' && m.lit[k])) { m.sup = true; msg('SUPER JACKPOT LIT', 'SHOOT THE RING', C_YEL); } }
  } else if (m.kind === 'chain') {
    m.lit[id] = 0; const second = !m.lit.rampL && !m.lit.rampR;
    jackpot(b, m.val * (second ? 2 : 1), second ? 'DOUBLE JACKPOT' : 'BRIDGE JACKPOT', C_GRN);
    if (second) { m.lit = { rampL: 1, rampR: 1 }; m.val += 100000; }
  } else if (m.kind === 'air') { jackpot(b, m.val, 'AIRDROP JACKPOT', C_ICE); }
  else if (m.kind === 'sweep') { jackpot(b, m.val, 'SWEEP JACKPOT', C_VIO); m.next = m.next === 'sauc' ? 'vault' : 'sauc'; m.val += 100000; }
  else if (m.kind === 'mint') {
    if (m.charge >= 2) { m.charge = 0; m.n++; if (m.n >= 3) { jackpot(b, 10000000, 'MINTED · SUPER JACKPOT', C_YEL); m.n = 0; } else jackpot(b, 3000000, 'MINT ' + m.n + ' OF 3', C_YEL); }
    else { m.charge++; add(500000, b, C_YEL); sfx('jackpot'); msg(m.charge >= 2 ? 'RING CHARGED' : 'CHARGING', m.charge >= 2 ? 'SHOOT THE RING' : 'ONE MORE RAMP', C_YEL, 1.2); }
  }
  return true;
}
function mystery(b) {
  S.mystLit = false; if (S.it.R >= 7 && !S.frenzy) S.it.R = 0; const r = Math.random(); sfx('jackpot');
  if (r < 0.2 && !S.ebLit && S.eb < 1) { S.eb++; msg('MYSTERY', 'EXTRA BALL', C_GRN); }
  else if (r < 0.4) { S.bx += 2; msg('MYSTERY', 'BONUS +2X', C_WHT); }
  else if (r < 0.6) { S.x2 = Math.max(S.x2, 40); msg('MYSTERY', '2X SCORING 40 SECONDS', C_WHT); }
  else if (r < 0.75) { S.lockLit = true; S.saveL = S.saveR = true; msg('MYSTERY', 'LOCK LIT · WALLET GUARDS ON', C_WHT); }
  else if (r < 0.85 && S.cur) { S.cur.t += 25; msg('MYSTERY', '+25 SECONDS', C_WHT); }
  else { const v = add(750000, b, C_WHT); msg('MYSTERY', fmt(v), C_WHT); }
}
function colAdd(k, b) {
  if (S.colLit || S.col[k] || (S.mb && S.mb.kind === 'col')) return;
  S.col[k] = 1; const n = Object.keys(S.col).length; add(25000, b);
  if (n >= 9) { S.colLit = true; msg('COLLECTION COMPLETE', 'MULTIBALL AT THE LEFT ORBIT', C_ORG, 2.2); sfx('mode'); }
}
// ---------------- major shots ----------------
function shot(id, b) {
  S.shots++;
  add({ orbitL: 30000, vault: 40000, rampL: 50000, ring: 100000, rampR: 50000, sauc: 40000, orbitR: 30000 }[id], b);
  const c = S.combo;
  if (c.t > 0 && c.last !== id) { c.n++; const v = add(75000 * c.n, b, C_WHT); if (!S.mb && !S.frenzy) msg((c.n + 1) + '-WAY COMBO', fmt(v), C_WHT, 0.9); } else c.n = 0;
  c.t = 3.6; c.last = id;
  const sk = S.skill;
  if (sk && sk.t > 0 && id === 'ring' && !sk.got.ring) { sk.got.ring = 1; const v = add(500000, b, C_YEL); msg('SUPER SKILL SHOT', fmt(v), C_YEL, 1.5); sfx('jackpot'); S.bsave += 5; }
  if (S.frenzy) { const f = S.frenzy; f.t = 20; jackpot(b, f.val, 'FRENZY JACKPOT', C_YEL); f.val += 25000; }
  mbHit(id, b);
  modeShot(id, b);
  colAdd(id, b);
  if (S.st[id]) { collect(S.st[id], b); nextType(id); }
  if (id === 'orbitL' && S.colLit && !S.mb) { S.colLit = false; S.col = {}; const lit = {}; MAJ.forEach((k) => (lit[k] = 1)); startMB('col', 2, { lit, val: 300000, sup: false }); msg('COLLECTION MULTIBALL', 'EVERY SHOT ONCE, THEN THE RING', C_ORG, 2.6); }
  else if ((id === 'orbitL' || id === 'orbitR') && S.airLit && !S.mb) { S.airLit = false; S.pts = 0; startMB('air', 2, { val: 300000 }); msg('AIRDROP MULTIBALL', 'ORBITS ARE JACKPOTS · SPINNERS BUILD', C_ICE, 2.6); }
  if (id === 'rampR' && S.lockLit && !S.mb) {
    S.lockLit = false; S.locks++;
    if (S.locks >= 3) { S.locks = 0; startMB('chain', 2, { lit: { rampL: 1, rampR: 1 }, val: 400000 }); msg('CROSS-CHAIN MULTIBALL', 'RAMPS ARE JACKPOTS', C_GRN, 2.6); }
    else { msg('BRIDGE LOCK ' + S.locks, 'ROLL AN INLANE TO RELIGHT', C_GRN, 1.4); sfx('mode'); }
  }
  if (id === 'vault') { if (S.ebLit) { S.ebLit = false; S.eb++; msg('EXTRA BALL', '', C_GRN, 2); sfx('super'); flashAll = 1; } if (S.mystLit) mystery(b); }
  if (id === 'sauc' && S.sweepLit && !S.mb) { S.sweepLit = false; if (!S.frenzy) S.it.C = 0; startMB('sweep', 1, { val: 500000, next: 'vault' }); msg('FLOOR SWEEP MULTIBALL', 'VAULT AND SWEEPER JACKPOTS', C_VIO, 2.6); }
  if (id === 'ring') {
    shake = 9; flashAll = Math.max(flashAll, 0.5);
    if (!S.mb && S.wizLit) { S.wizLit = false; startMB('mint', 2, { charge: 0, n: 0 }); S.bsave = 30; msg('THE GRAND MINT', 'TWO RAMPS CHARGE THE RING', C_YEL, 3.2); }
    else if (!S.mb && !S.cur && S.modeLit) startMode();
    if (!(S.mb && S.mb.kind === 'mint')) { BGATE.off = false; S.gateHits = 0; }
  }
}
// ---------------- event pump ----------------
let TAP = null;
function eject(b, x, y, vx, vy, t) { b.hid = t; b.ox = x; b.oy = y; b.ovx = vx; b.ovy = vy; b.vx = b.vy = 0; b.x = -100; b.y = 500; b.ins = {}; }
function handle(ev) {
  const id = ev.id, b = ev.b;
  if (TAP) TAP(ev);
  if (S.mode !== 'play' && id !== 'drain') return;
  if (S.tilt.on && id !== 'drain') return;
  switch (id) {
    case 'bump': add(5000); sfx('bump', ev.x); shake = Math.max(shake, 2.5); burst(BUMPERS[ev.x].x, BUMPERS[ev.x].y, C_YEL, 4);
      S.bumps++; if (S.bumps % 8 === 0) collect('C', b); if (S.bumps >= 15) colAdd('bump', b);
      if (S.cur && S.cur.type === 'bumps') modeStep(b, 50000);
      break;
    case 'slingL': case 'slingR': add(1000); sfx('sling'); break;
    case 'clack': sfx('clack'); break;
    case 'spinTick': S.spins++; add(2500); sfx('spin');
      if (S.mb && S.mb.kind === 'air') S.mb.val += 10000;
      else if (!S.airLit) { S.pts += 100; if (S.pts >= 5000) { S.airLit = true; msg('5,000 POINTS', 'AIRDROP AT EITHER ORBIT', C_ICE, 2.2); sfx('mode'); } }
      break;
    case 'spinL': case 'spinR': spinners[id].v += clamp(-b.vy / 70, -24, 24); break;
    case 'tA': add(10000, b); sfx('target'); collect('C', b); break;
    case 'tB': add(10000, b); sfx('target'); collect('R', b); break;
    case 'tSave': add(10000, b); sfx('target'); if (!S.saveL) { S.saveL = true; msg('WALLET GUARD ON', 'LEFT OUTLANE', C_GRN, 1.1); } break;
    case 't2x': add(10000, b); sfx('target'); if (!S.saveR) { S.saveR = true; msg('WALLET GUARD ON', 'RIGHT OUTLANE', C_GRN, 1.1); } break;
    case 'gate':
      add(50000, b, C_RED); sfx('totem'); shake = Math.max(shake, 5); burst(247, 357, C_RED, 10); colAdd('gate', b);
      if (++S.gateHits >= 2) { BGATE.off = true; msg('GAS GATE OPEN', 'SHOOT THE RING', C_RED, 1.3); sfx('mode'); } else msg('GAS GATE', 'ONE MORE HIT', C_RED, 0.9);
      break;
    case 'lane0': case 'lane1': case 'lane2': {
      const i = +id.slice(-1); sfx('lane');
      const sk = S.skill;
      if (sk && sk.t > 0 && !sk.got.lane) { sk.got.lane = 1; if (i === sk.lane) { const v = add(250000, b, C_YEL); msg('SKILL SHOT', fmt(v), C_YEL, 1.4); sfx('jackpot'); } }
      if (!S.lanes[i]) { S.lanes[i] = 1; add(5000); }
      if (S.lanes[0] && S.lanes[1] && S.lanes[2]) { S.lanes = [0, 0, 0]; S.bx++; S.x2 = Math.max(S.x2, 25); msg('LANES COMPLETE', '2X SCORING · BONUS X' + S.bx, C_WHT, 1.5); sfx('mode'); }
      break;
    }
    case 'inL': case 'inR': add(5000); sfx('lane'); if (!S.lockLit && !S.mb) { S.lockLit = true; msg('LOCK LIT', 'SHOOT THE BRIDGE RAMP', C_GRN, 1); } break;
    case 'outL': case 'outR': {
      const L = id === 'outL';
      if (L ? S.saveL : S.saveR) { if (L) S.saveL = false; else S.saveR = false; startPath(b, L ? 'kickL' : 'kickR', 700); msg('WALLET GUARD', '', C_GRN, 1.1); sfx('save'); }
      else add(25000, b);
      break;
    }
    case 'rampL': case 'rampR': if (b.vy < -200) { startPath(b, id, Math.hypot(b.vx, b.vy)); sfx('ramp'); shot(id, b); } break;
    case 'ring': if (b.vy < -200) { startPath(b, 'ring', Math.hypot(b.vx, b.vy)); sfx('ramp'); } break;
    case 'ringEndHold': sfx('roar'); burst(RING.x, RING.y, C_YEL, 26); shot('ring', b); break;
    case 'ringEnd': b.vx = rnd(-110, 110); break;
    case 'vault': { const x = b.x, y = b.y; eject(b, 90, 452, 120, 200, 1.0); sfx('ramp'); burst(x, y, C_WHT, 10); shot('vault', b); break; }
    case 'sauc': { const x = b.x, y = b.y; eject(b, 388, 500, -225, 110, 1.0); sfx('ramp'); burst(x, y, C_VIO, 10); shot('sauc', b); break; }
    case 'orbitL': if (b.vy < -200) shot('orbitL', b); break;
    case 'orbitR': if (b.vy < -200) shot('orbitR', b); break;
    case 'launch':
      if (b.vy < 0 && S.saveArm) { S.saveArm = false; S.bsave = Math.max(S.bsave, 14); }
      if (b.vy < 0 && S.skill && S.skill.armed) { S.skill.armed = false; S.skill.t = 11; }
      break;
    case 'drain': onDrain(b); break;
  }
}
function onDrain(b) {
  if (S.mode !== 'play') return;
  if (S.bsave > 0 && !S.tilt.on) { queueBalls(1); msg('BALL SAVED', '', C_GRN, 1.2); sfx('save'); return; }
  sfx('drain');
  if (live() === 1 && S.mb) endMB();
  if (live() > 0) return;
  S.inPlay = false; S.x2 = 0; S.skill = null; S.frenzy = null; AU.fast = false;
  if (S.cur) endMode(false, null);
  if (S.mb) endMB();
  FL.on = FR.on = false;
  const lines = [];
  if (S.tilt.on) lines.push(['TILT', 'NO BONUS']);
  else {
    const base = S.won * 250000 + S.items * 20000 + S.shots * 5000;
    lines.push(['DROPS SOLD OUT ' + S.won + ' / 6', fmt(S.won * 250000)], ['ITEMS COLLECTED ' + S.items, fmt(S.items * 20000)], ['SHOTS ' + S.shots, fmt(S.shots * 5000)], ['BONUS X' + S.bx, fmt(base * S.bx)]);
    S.score += base * S.bx;
  }
  S.mode = 'bonus'; S.bonus = { lines, t: 0, dur: lines.length * 0.85 + 0.6 };
}
function afterBonus() {
  S.bonus = null;
  if (S.eb > 0) { S.eb--; msg('SHOOT AGAIN', '', C_GRN, 1.4); startBall(); return; }
  S.ball++;
  if (S.ball > 3) {
    S.mode = 'over'; S.over = 0; AU.playing = false;
    if (S.score > hiScore) { hiScore = S.score; S.newHi = true; try { localStorage.setItem('rarible_pinball_hi', String(hiScore)); } catch (e) { /* ignore */ } }
    if (typeof onGameOver === 'function') onGameOver();
    return;
  }
  startBall();
}
function nudge(dir) {
  if (S.mode !== 'play' || S.tilt.on) return;
  for (const b of balls) if (!b.path && b.hid <= 0 && !inShooter(b)) { b.vx += dir * 110 + rnd(-20, 20); b.vy -= 90; }
  shake = 7; S.tilt.w++; S.tilt.t = 4;
  if (S.tilt.w >= 3) { S.tilt.on = true; S.bsave = 0; msg('TILT', '', C_RED, 3); sfx('tilt'); FL.on = FR.on = false; }
  else { msg('WARNING', 'EASY ON THE CABINET', C_RED, 0.9); sfx('warn'); }
}
function rulesFrame(dt) {
  while (events.length) handle(events.shift());
  for (let i = pops.length - 1; i >= 0; i--) { const p = pops[i]; p.t -= dt * 0.9; p.y -= 34 * dt; if (p.t <= 0) pops.splice(i, 1); }
  for (let i = sparks.length - 1; i >= 0; i--) { const p = sparks[i]; p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; if (p.t <= 0) sparks.splice(i, 1); }
  if (shake > 0) shake = Math.max(0, shake - dt * 22);
  if (flashAll > 0) flashAll = Math.max(0, flashAll - dt);
  if (msgs.length) { msgs[0].t -= dt; if (msgs[0].t <= 0) msgs.shift(); }
  if (S.mode === 'bonus') { const o = Math.floor(S.bonus.t / 0.85); S.bonus.t += dt; if (Math.floor(S.bonus.t / 0.85) !== o) sfx('bonus'); if (S.bonus.t >= S.bonus.dur) afterBonus(); return; }
  if (S.mode === 'over') { S.over += dt; return; }
  if (S.mode !== 'play') return;
  if (plunger.held) plunger.charge = Math.min(1, plunger.charge + dt / 1.1);
  let lane = false;
  for (const b of balls) if (inShooter(b)) { lane = true; if (b.auto > 0 && b.y > 960) { b.auto -= dt; if (b.auto <= 0) launchBall(b, rnd(1385, 1418)); } }
  if (S.launchQ > 0 && !lane) { S.launchT -= dt; if (S.launchT <= 0) { S.launchQ--; S.launchT = 0.9; spawnShooter(true); } }
  if (!S.inPlay) return;
  if (S.bsave > 0) S.bsave = Math.max(0, S.bsave - dt);
  if (S.x2 > 0) S.x2 = Math.max(0, S.x2 - dt);
  if (S.combo.t > 0) S.combo.t -= dt;
  if (S.skill && S.skill.t > 0) S.skill.t -= dt;
  if (S.tilt.t > 0) { S.tilt.t -= dt; if (S.tilt.t <= 0 && !S.tilt.on) S.tilt.w = 0; }
  if (S.cur) { S.cur.t -= dt; if (S.cur.t <= 0) endMode(false, null); }
  if (S.frenzy) { S.frenzy.t -= dt; if (S.frenzy.t <= 0) { S.frenzy = null; S.it = { L: 0, R: 0, C: 0 }; AU.fast = !!S.mb; msg('FRENZY OVER', 'RINGS RESET', C_WHT, 1.4); } }
}
function laneChange(dir) { const l = S.lanes; if (dir < 0) l.push(l.shift()); else l.unshift(l.pop()); if (S.skill && S.skill.armed) S.skill.lane = (S.skill.lane + (dir < 0 ? 2 : 1)) % 3; }
function statusText() {
  if (S.tilt.on) return 'TILT';
  const m = S.mb, c = S.cur;
  if (S.frenzy) return 'MINT FRENZY · ' + fmt(S.frenzy.val) + ' A SHOT · ' + Math.ceil(S.frenzy.t) + 's';
  if (m) {
    if (m.kind === 'col') return m.sup ? 'SUPER JACKPOT · SHOOT THE RING' : 'COLLECTION · HIT EVERY LIT SHOT';
    if (m.kind === 'chain') return 'CROSS-CHAIN · RAMP JACKPOTS ' + fmt(m.val);
    if (m.kind === 'air') return 'AIRDROP · ORBIT JACKPOTS ' + fmt(m.val);
    if (m.kind === 'sweep') return 'FLOOR SWEEP · SHOOT THE ' + MAJN[m.next];
    return m.charge >= 2 ? 'GRAND MINT · SHOOT THE RING' : 'GRAND MINT · ' + (2 - m.charge) + ' RAMP' + (m.charge ? '' : 'S') + ' TO CHARGE';
  }
  if (c) {
    const M = MODES[c.i]; let goal = M.d + ' ' + c.n + '/' + c.need;
    if (c.type === 'order') goal = 'NEXT: ' + MAJN[M.seq[c.n]];
    return M.n + ' · ' + goal + ' · ' + Math.ceil(c.t) + 's';
  }
  if (!BGATE.off) return 'GAS GATE SHUT · BASH IT ' + (2 - S.gateHits) + ' MORE';
  if (S.wizLit) return 'THE GRAND MINT · SHOOT THE RING';
  if (S.modeLit) return 'DROP IS LIVE · SHOOT THE RING';
  if (S.colLit) return 'COLLECTION MULTIBALL · LEFT ORBIT';
  if (S.airLit) return 'AIRDROP MULTIBALL · EITHER ORBIT';
  if (S.sweepLit) return 'FLOOR SWEEP · SHOOT THE SWEEPER';
  return 'COLLECT 3 LEGENDARIES ' + S.it.L + '/3 FOR THE NEXT DROP';
}
