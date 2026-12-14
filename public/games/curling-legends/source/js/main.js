// Curling Legends: the match on screen, the controls and the talk with the Rarible Droid page around
// the game. Rules and physics are in engine.js, the picture in view.js, the sound in audio.js.
import { Match, MODES, LEVELS, POWER_NAMES, planShot, simulate, solve, fromButton, R, SIDE, TEE, BACK, HOG, HOUSE, RINGS, STAMINA } from './engine.js';
import { View, TEAM_COL } from './view.js';
import { CurlingSound } from './audio.js';
import glb from '../models.glb';

const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const Q = new URLSearchParams(location.search);
const embedded = Q.has('embed') && window.parent !== window;
const manual = Q.has('manual') || Q.has('film');          // tests and filming move the clock by hand
const coarse = matchMedia('(pointer: coarse)').matches;
const PREFS = 'rarible-droid-curling-prefs', STATS = 'rarible-droid-curling-stats';
const read = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } };
const prefs = read(PREFS, { sound: true, music: true, fx: true, line: true, mode: 'arcade', level: 1 });
const stats = read(STATS, { best: 0, wins: 0, runs: 0 });
const save = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); localStorage.setItem(STATS, JSON.stringify(stats)); } catch { /* private mode */ } };
if (!MODES[prefs.mode]) prefs.mode = 'arcade'; prefs.level = Math.max(0, Math.min(2, prefs.level | 0));

const canvas = $('scene');
const sound = new CurlingSound();
let view;
try { view = new View(canvas, glb); } catch (e) { $('loadMsg').textContent = '3D could not start: ' + e.message; throw e; }

const WEIGHTS = [['DRAW', 0], ['TAP', 1.2], ['HIT', 2.4], ['PEEL', 3.6]];   // name, speed left when the stone reaches your mark
let state = 'loading';     // loading, menu, playing, paused, over
let game = new Match({ humans: [false, false] });
let run = null;            // { score, began }: set while a real match is on
let last = 0, raf = 0, hudClock = 0, clock = 0, arming = false, auto = false, settingsFromPause = false, demoOver = 0;
let timers = [], reported = false, lastHit = 0, aiAt = 0, aiShot = null, sweepHeld = false, dirty = true, shot = null, meter = null, fps = { t: 0, n: 0 };
const aim = { x: 0, y: -0.2, w: 0, turn: 1, power: '' };
const later = (seconds, fn) => { const id = setTimeout(() => { timers = timers.filter((t) => t !== id); fn(); }, seconds * 1000); timers.push(id); };
const cancelTimers = () => { timers.forEach(clearTimeout); timers = []; };

/* ---------- talking to the page around the game ---------- */
function host(event, detail = {}) {
  window.dispatchEvent(new CustomEvent('curling:' + event, { detail }));
  if (embedded) window.parent.postMessage({ source: 'rarible-droid-curling', version: 1, event, ...detail }, location.origin === 'null' ? '*' : location.origin);
}
function status() { host('status', { mode: state === 'playing' ? 'run' : state === 'paused' ? 'pause' : state === 'over' ? 'over' : 'menu', playing: state === 'playing', score: run ? game.arcade[0] : 0, level: run ? game.end : 0 }); }

/* ---------- screens ---------- */
function toast(text) { const t = $('toast'); t.textContent = text; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); }
function banner(text, sub, kind = 'w', seconds = 1.9) { $('banner').innerHTML = `<div class="b ${kind}">${text}<span class="sub">${sub}</span></div>`; show('banner'); later(seconds, () => show('banner', false)); }
function menuStats() { $('sBest').textContent = fmt(stats.best); $('sWins').textContent = fmt(stats.wins); $('sRuns').textContent = fmt(stats.runs); }
function applyPrefs() {
  sound.enabled = prefs.sound; sound.music = prefs.music; view.fx = prefs.fx;
  for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx'], ['oLine', 'line']]) $(id).classList.toggle('on', prefs[k]);
  for (const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === prefs.mode);
  for (const b of document.querySelectorAll('[data-level]')) b.classList.toggle('on', +b.dataset.level === prefs.level);
  dirty = true;
}
/* The match that plays itself behind the menu: Droid against Droid. */
function demo() { game = new Match({ mode: 'arcade', level: 1, humans: [false, false] }); view.load(game); game.start(); aiAt = 0; meter = null; demoOver = 0; }
function toMenu() {
  cancelTimers(); state = 'menu'; run = null; arming = false; meter = null;
  for (const id of ['hud', 'banner', 'results', 'pause', 'how', 'settings', 'loading']) show(id, false);
  $('bPlay').disabled = false; menuStats(); show('menu'); demo(); sound.setScene(0, false, false); sound.run(0, false); status();
}
function start() {   // Play. Inside the site the page answers "start" (or "deny").
  if (arming || state === 'playing') return; sound.wake(); sound.play('ui');
  if (embedded) { arming = true; $('bPlay').disabled = true; $('bAgain').disabled = true; host('request-start'); setTimeout(() => { if (arming) { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; } }, 6000); return; }
  beginRun();
}
function beginRun(opt = {}) {
  cancelTimers(); stats.runs++; save(); reported = false; arming = false; meter = null; aiAt = 0; sweepHeld = false;
  for (const id of ['menu', 'results', 'how', 'settings', 'banner', 'pause']) show(id, false);
  $('bPlay').disabled = false; $('bAgain').disabled = false;
  game = new Match({ mode: prefs.mode, level: prefs.level, humans: [true, false], ...opt }); run = { score: 0, began: Date.now() };
  view.load(game); show('hud'); state = 'playing'; aim.x = 0; aim.y = -0.2; aim.w = 0; aim.power = ''; dirty = true;
  show('hMeter', game.powers); game.start(); updateHud();
  host('start', { level: 1, mode: game.mode, droid: game.level }); status(); sound.setScene(0, true, false); canvas.focus({ preventScroll: true });
}
function pause() {
  if (state !== 'playing') return; state = 'paused'; sound.pause(); sound.run(0, false); sweepHeld = false;
  $('pCopy').textContent = `${game.end > game.ends ? 'Extra end' : `End ${game.end} of ${game.ends}`} · you ${game.total[0]}, Droid ${game.total[1]}`; show('pause'); status();
}
function resume() { if (state !== 'paused') return; settingsFromPause = false; show('pause', false); show('settings', false); state = 'playing'; sound.wake(); sound.setScene(0, true, game.phase === 'travel'); canvas.focus({ preventScroll: true }); status(); }
function finish(quit = false) {
  cancelTimers(); state = 'over'; meter = null; view.setPlan(null);
  const won = !quit && game.winner === 0, draw = !quit && game.winner < 0 && game.phase === 'over', score = quit ? 0 : game.arcade[0], st = game.stats;
  run.score = score; if (score > stats.best) stats.best = score; if (won) stats.wins++; save();
  $('rTitle').textContent = quit ? 'Match ended' : won ? 'You win the match' : draw ? 'A draw' : 'The Droid wins'; $('rSub').textContent = `${game.total[0]} – ${game.total[1]}`;
  $('rCopy').textContent = quit ? 'You left the ice before the last stone.' : won ? `Beaten: the ${LEVELS[game.level].toLowerCase()} Droid, over ${game.end} ends.` : draw ? 'Level after three extra ends.' : `The ${LEVELS[game.level].toLowerCase()} Droid took it over ${game.end} ends.`;
  $('rGrid').innerHTML = `<div><b>${fmt(score)}</b>LEGEND SCORE</div><div><b>${st.takeouts}</b>TAKEOUTS</div><div><b>${st.button}</b>ON THE BUTTON</div><div><b>${st.steals}</b>STEALS</div>`;
  for (const id of ['hud', 'banner', 'pause', 'settings']) show(id, false);
  $('bAgain').disabled = false; show('results'); sound.setScene(0, false, false); sound.run(0, false); if (!quit) sound.play(won ? 'win' : 'lose');
  if (!reported) { reported = true; host('gameover', { score, level: game.end, won, draw, finished: !quit, total: game.total.slice(), mode: game.mode, droid: game.level, seconds: Math.round((Date.now() - run.began) / 1000) }); }
  status(); later(.1, () => { if (state === 'over') demo(); });
}
function endRun() { if (!run || state !== 'paused') return; show('pause', false); finish(true); }

/* ---------- aiming: where the stone should go, how hard, and which way it curls ---------- */
const planning = () => state === 'playing' && game.phase === 'plan' && game.humans[game.turn] && !meter && !auto;
function ringName(d) { return d < RINGS[0] ? 'on the button' : d < RINGS[1] ? 'in the four-foot' : d < RINGS[2] ? 'in the eight-foot' : d <= HOUSE + R ? 'in the twelve-foot' : ''; }
function refreshPlan() {
  dirty = false;
  if (!planning()) { view.setPlan(null); return; }
  const power = game.canPower(0) ? aim.power : '', speedAt = WEIGHTS[aim.w][1];
  const sol = solve({ x: aim.x, y: aim.y }, { speedAt, turn: aim.turn, power });
  shot = { team: 0, aimX: sol.aimX, v0: sol.v0, turn: aim.turn, power };
  const r = simulate(game.stones, shot, { path: true }), all = [], full = prefs.line;
  for (let i = 0; i + 1 < r.path.length; i += 2) if (r.path[i + 1] > -12.5) all.push(r.path[i], r.path[i + 1]);
  const keep = full ? all.length / 2 : Math.min(all.length / 2, 44), stepN = Math.max(1, Math.ceil(keep / 140)), path = [];
  for (let i = 0; i < keep; i += stepN) path.push(all[i * 2], all[i * 2 + 1]);
  view.setPlan({ path, stop: full ? { x: r.cur.x, y: r.cur.y, in: r.cur.in } : null, hitAt: full ? r.hitAt : null, target: { x: aim.x, y: aim.y }, team: 0, power });
  const d = fromButton(r.cur), where = !r.cur.in ? 'runs off the sheet' : r.cur.y - R <= HOG && !r.cur.touched ? 'stops short of the hog line' : ringName(d) ? 'stops ' + ringName(d) : r.cur.y < TEE ? 'stops as a guard' : 'stops behind the house';
  $('cInfo').textContent = full ? `${WEIGHTS[aim.w][0]}${r.hitAt ? ' · hits a stone' : ''} · ${where} if unswept` : `${WEIGHTS[aim.w][0]} · the line shows the start of the path`;
}
function setAim(x, y) { aim.x = Math.max(-(SIDE - R - 0.1), Math.min(SIDE - R - 0.1, x)); aim.y = Math.max(HOG + 0.7, Math.min(BACK - R, y)); dirty = true; }
function setWeight(w) { if (!planning()) return; aim.w = w; sound.play('tick'); controls(); dirty = true; }
function flipTurn() { if (!planning()) return; aim.turn = -aim.turn; sound.play('lock'); controls(); dirty = true; }
function setPower(p) { if (!planning() || !game.canPower(0)) return; aim.power = aim.power === p ? '' : p; sound.play(aim.power ? 'power' : 'tick'); controls(); dirty = true; }
/* The release bar: a mark runs back and forth; letting go in the middle is a perfect release. */
function startMeter() { if (!planning() || !shot) return; sound.wake(); if (dirty) refreshPlan(); meter = { p: 0.02, dir: 1, speed: [0.85, 1.1, 1.35][game.level] }; view.setPlan({ ...view.plan, path: view.plan.path, stop: null, hitAt: null }); sound.play('lock'); controls(); }
function release() {
  if (!meter || state !== 'playing') return;
  const err = (meter.p - 0.5) * 2, perfect = Math.abs(err) < 0.1, e = perfect ? 0 : Math.sign(err) * (Math.abs(err) - 0.1) / 0.9;
  meter = null;
  game.throw({ ...shot, v0: shot.v0 + e * 0.36, aimX: shot.aimX + (game.rand() < 0.5 ? -1 : 1) * Math.abs(e) * 0.13, perfect });
  toast(perfect ? 'PERFECT RELEASE' : Math.abs(e) < 0.2 ? (e < 0 ? 'A TOUCH LIGHT' : 'A TOUCH HEAVY') : e < 0 ? 'LIGHT: SWEEP!' : 'HEAVY');
  if (perfect) sound.play('perfect'); controls();
}
function act() { if (meter) release(); else if (planning()) startMeter(); }     // the one-button action: throw, then let go

/* ---------- the HUD ---------- */
function controls() {
  const c = game.cur, plan = planning(), mine = state === 'playing' && game.phase === 'travel' && c && game.humans[c.team] && c.in && c.y < TEE && (c.vx !== 0 || c.vy !== 0) && !auto;
  show('cPlan', plan); show('cMeter', !!meter); show('cSweep', mine && !meter);
  const wait = state === 'playing' && !plan && !meter && !mine ? (game.phase === 'plan' ? 'THE DROID IS READING THE ICE' : game.phase === 'travel' && c && !game.humans[c.team] ? 'DROID STONE' : '') : '';
  show('cWait', !!wait); $('cWait').textContent = wait;
  if (plan) {
    $('cTurn').textContent = aim.turn > 0 ? 'Curls right ↷' : '↶ Curls left';
    for (const b of document.querySelectorAll('.wt')) b.classList.toggle('on', +b.dataset.w === aim.w);
    const can = game.canPower(0); show('cPowers', can); if (!can) aim.power = '';
    for (const b of document.querySelectorAll('.pw3')) b.classList.toggle('on', b.dataset.power === aim.power);
  }
  $('cSweepBtn').textContent = coarse ? 'Hold to sweep' : 'Hold SPACE to sweep';
}
function updateHud() {
  const g = game, left = g.left, dots = (n, tot) => '<i></i>'.repeat(Math.max(0, n)) + '<i class="off"></i>'.repeat(Math.max(0, tot - n));
  $('hEnd').textContent = g.end > g.ends ? 'EXTRA END' : `END ${g.end} OF ${g.ends}`;
  $('hWho').textContent = g.phase === 'endscore' ? 'END OVER' : g.phase === 'over' ? 'MATCH OVER' : (g.phase === 'travel' ? g.cur.team : g.turn) === 0 ? 'YOUR STONE' : 'DROID STONE';
  $('hStones').innerHTML = `<div class="ye">${dots(left[0], g.perEnd)}${g.hammer === 0 ? '<em>HAMMER</em>' : ''}</div><div class="cy">${dots(left[1], g.perEnd)}${g.hammer === 1 ? '<em>HAMMER</em>' : ''}</div>`;
  $('hYou').textContent = g.total[0]; $('hDroid').textContent = g.total[1];
  if (g.powers) { const ready = g.meter[0] >= 100; $('hMeterF').style.width = Math.min(100, g.meter[0]) + '%'; $('hMeter').classList.toggle('ready', ready); $('hMeterT').textContent = ready ? 'POWER READY' : 'LEGEND POWER'; }
  $('swFill').style.width = (100 * Math.max(0, g.stamina) / STAMINA) + '%';
  controls();
}
// a small map of the house: easier to read than the picture while the camera is far down the ice
function radar() {
  const cv = $('radar'), g = cv.getContext('2d'), W = cv.width, Hh = cv.height, k = W / (SIDE * 2), X = (x) => (x + SIDE) * k, Y = (y) => (BACK + 0.25 - y) * k;
  g.clearRect(0, 0, W, Hh);
  for (const [r, col] of [[RINGS[3], '#1557e6'], [RINGS[2], '#dfe9f7'], [RINGS[1], '#e0141f'], [RINGS[0], '#f8fbff']]) { g.beginPath(); g.arc(X(0), Y(TEE), r * k, 0, 7); g.fillStyle = col; g.globalAlpha = 0.75; g.fill(); }
  g.globalAlpha = 1; g.strokeStyle = 'rgba(224,20,31,.9)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, Y(HOG)); g.lineTo(W, Y(HOG)); g.stroke();
  for (const s of game.stones) { if (!s.in || s.y < HOG - 1.4) continue; g.beginPath(); g.arc(X(s.x), Y(s.y), R * k + 1, 0, 7); g.fillStyle = TEAM_COL[s.team]; g.fill(); g.lineWidth = 1.5; g.strokeStyle = s === game.cur && game.phase === 'travel' ? '#fff' : '#06102a'; g.stroke(); }
}

/* ---------- what happens on the ice ---------- */
function onEvent(e) {
  view.handle(e);
  if (e.type === 'turn') { aiAt = game.humans[e.team] && !auto ? 0 : clock + (state === 'playing' ? 1.25 : 0.7); dirty = true; }
  if (state !== 'playing') return;     // the match behind the menu is silent
  const you = (t) => t === 0;
  switch (e.type) {
    case 'newend': banner(e.extra ? 'EXTRA END' : `END ${e.end}`, e.hammer === 0 ? 'You have the hammer: the last stone is yours' : 'The Droid has the hammer', 'w', 2.2); sound.play('ready'); break;
    case 'turn': if (you(e.team)) sound.play('turn'); break;
    case 'throw': sound.play('push'); sound.setScene(0, true, true); if (e.power) { banner(POWER_NAMES[e.power], you(e.team) ? 'Your legend power' : 'The Droid uses a power', 'q', 1.5); sound.play('power'); } break;
    case 'release': sound.play('release'); break;
    case 'hit': if (performance.now() - lastHit > 45 || manual) { lastHit = performance.now(); sound.play(e.thunder ? 'thunder' : 'hit', e.speed); } break;
    case 'out': sound.play('out'); break;
    case 'removed': toast(e.why === 'hog' ? 'HOGGED · short of the hog line' : 'FIVE-ROCK RULE · the guard goes back'); sound.play('foul'); break;
    case 'shot':
      sound.setScene(0, true, false);
      if (e.labels.length) { toast(`${you(e.team) ? '' : 'DROID · '}${e.labels.join(' · ')}${you(e.team) ? ` · +${fmt(e.points)}` : ''}`); if (you(e.team)) sound.play(e.points >= 400 ? 'great' : 'good'); }
      if (you(e.team)) host('score', { score: game.arcade[0], level: game.end });
      break;
    case 'end':
      banner(e.blank ? 'BLANK END' : `${you(e.team) ? 'YOU SCORE' : 'DROID SCORES'} ${e.points}`, e.blank ? 'Nobody in the house: the hammer stays' : e.steal ? 'A steal, without the hammer!' : `${game.total[0]} – ${game.total[1]}`, e.blank ? 'w' : you(e.team) ? 'q' : 'e', 3.4);
      sound.play(e.blank ? 'blank' : 'end', e.points); host('levelclear', { score: game.arcade[0], level: e.end });
      break;
    case 'over': later(manual ? 0.05 : 2.4, () => { if (state === 'playing') finish(); }); break;
    default:
  }
}

/* ---------- the loop ---------- */
function tick(dt) {
  if (state === 'playing' || state === 'menu' || state === 'over') {
    clock += dt;
    if (aiAt && clock >= aiAt && game.phase === 'plan') { aiAt = 0; aiShot = planShot(game, game.turn, game.humans[game.turn] ? 2 : state === 'playing' ? game.level : 1); game.throw(aiShot); }
    if (meter) { meter.p += meter.dir * meter.speed * dt; if (meter.p >= 1) { meter.p = 1; meter.dir = -1; } else if (meter.p <= 0) { meter.p = 0; meter.dir = 1; } $('mMark').style.left = (meter.p * 100) + '%'; }
    const c = game.cur;
    if (game.phase === 'travel' && c && game.humans[c.team]) game.sweep = auto ? !!(aiShot && aiShot.sweep && c.y >= aiShot.sweep[0] && c.y <= aiShot.sweep[1]) : sweepHeld;
    game.update(dt);
    for (const e of game.events.splice(0)) onEvent(e);
    if (state !== 'playing' && game.phase === 'over') { demoOver += dt; if (demoOver > 3.5) demo(); }
    if (dirty) refreshPlan();
  }
  view.update(dt, state);
  for (const p of view.popups.splice(0)) { if (state !== 'playing') continue; const at = view.project(p.x, p.y), el = document.createElement('span'); el.className = 'pop ' + p.kind; el.textContent = p.text; el.style.left = at.x + 'px'; el.style.top = at.y + 'px'; $('pops').appendChild(el); setTimeout(() => el.remove(), 1300); }
  hudClock += dt; if (hudClock > .1) { hudClock = 0; if (state === 'playing') updateHud(); }
  if (state === 'playing') { radar(); const c = game.cur, mv = game.phase === 'travel' && c && c.in ? Math.hypot(c.vx, c.vy) : 0; sound.run(mv, !!game.sweeping); $('cSweepBtn').classList.toggle('down', sweepHeld); }
  sound.update();
}
function frame(now) {
  if (state === 'destroyed') return;
  const real = (now - last) / 1000 || .016, dt = Math.min(.05, real); last = now;
  tick(dt); view.render();
  if (real < 1) { fps.t += real; fps.n++; }                // slow device: step the picture quality down
  if (fps.t > 2.5) { const f = fps.n / fps.t; fps.t = fps.n = 0; if (f < 26 && view.quality > 0 && !Q.has('hq') && !document.hidden) view.setQuality(view.quality - 1); }
  raf = requestAnimationFrame(frame);
}

/* ---------- wiring ---------- */
const on = (el, ev, fn, opts) => el.addEventListener(ev, fn, opts);
on(document, 'keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
  if (planning() && k.startsWith('Arrow')) { const st = e.shiftKey ? 0.25 : 0.06; setAim(aim.x + (k === 'ArrowRight' ? st : k === 'ArrowLeft' ? -st : 0), aim.y + (k === 'ArrowUp' ? st : k === 'ArrowDown' ? -st : 0)); return; }
  if (k === ' ' && state === 'playing' && game.phase === 'travel') { sweepHeld = true; return; }
  if (e.repeat) return; sound.wake();
  if (k === 'p' || k === 'Escape') { if (state === 'playing') pause(); else if (state === 'paused' && settingsFromPause && k === 'Escape') { settingsFromPause = false; show('settings', false); show('pause'); } else if (state === 'paused') resume(); else for (const id of ['how', 'settings']) show(id, false); return; }
  if (state !== 'playing') { if ((k === 'Enter' || k === ' ') && state === 'menu' && $('how').hidden && $('settings').hidden) start(); return; }
  if (k === ' ' || k === 'Enter') act(); else if (k === 't') flipTurn(); else if ('1234'.includes(k)) setWeight(+k - 1); else if (k === 'z') setPower('thunder'); else if (k === 'x') setPower('ghost'); else if (k === 'c') setPower('magnet');
});
on(document, 'keyup', (e) => { if (e.key === ' ') sweepHeld = false; });
// on the ice: a mouse points and clicks to throw; a finger drags the mark and uses the buttons
let down = null;
on(canvas, 'pointermove', (e) => { if (!planning() || (e.pointerType !== 'mouse' && !down)) return; const p = view.icePoint(e.clientX, e.clientY); if (p) setAim(p.x, p.y); });
on(canvas, 'pointerdown', (e) => {
  if (e.button > 0) return; sound.wake(); down = { x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse', plan: planning() };
  if (meter) { release(); down = null; return; }
  if (state === 'playing' && game.phase === 'travel') { sweepHeld = true; try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } return; }
  if (down.plan) { const p = view.icePoint(e.clientX, e.clientY); if (p) setAim(p.x, p.y); try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } }
});
on(canvas, 'pointerup', (e) => { sweepHeld = false; if (down && down.plan && down.mouse && planning() && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10) startMeter(); down = null; });
on(canvas, 'pointercancel', () => { down = null; sweepHeld = false; });
on(canvas, 'contextmenu', (e) => e.preventDefault());
for (const [id, fn] of [['bPlay', start], ['bAgain', start], ['bMenu', toMenu], ['bPause', pause], ['bResume', resume], ['bQuit', endRun], ['cThrow', startMeter], ['cRelease', release], ['cTurn', flipTurn],
  ['bHow', () => { sound.wake(); sound.play('ui'); show('how'); }], ['bSettings', () => { sound.wake(); sound.play('ui'); show('settings'); }],
  ['bPSettings', () => { sound.play('ui'); settingsFromPause = true; show('pause', false); show('settings'); }]]) on($(id), 'click', fn);   // settings takes the place of the pause panel
for (const b of document.querySelectorAll('[data-close]')) on(b, 'click', () => { show('how', false); show('settings', false); if (settingsFromPause) { settingsFromPause = false; if (state === 'paused') show('pause'); } });   // Done brings the pause panel back
for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx'], ['oLine', 'line']]) on($(id), 'click', () => { prefs[k] = !prefs[k]; save(); applyPrefs(); sound.wake(); sound.play('ui'); });
for (const b of document.querySelectorAll('[data-mode]')) on(b, 'click', () => { prefs.mode = b.dataset.mode; save(); applyPrefs(); sound.wake(); sound.play('ui'); });
for (const b of document.querySelectorAll('[data-level]')) on(b, 'click', () => { prefs.level = +b.dataset.level; save(); applyPrefs(); sound.wake(); sound.play('ui'); });
for (const b of document.querySelectorAll('.wt')) on(b, 'click', () => setWeight(+b.dataset.w));
for (const b of document.querySelectorAll('.pw3')) on(b, 'click', () => setPower(b.dataset.power));
const sw = $('cSweepBtn'); on(sw, 'pointerdown', (e) => { e.preventDefault(); sound.wake(); sweepHeld = true; try { sw.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } }); for (const ev of ['pointerup', 'pointercancel']) on(sw, ev, () => { sweepHeld = false; });
on(window, 'resize', () => view.resize()); if (window.ResizeObserver) new ResizeObserver(() => view.resize()).observe(canvas);
on(window, 'message', (e) => {
  if (e.origin !== location.origin && location.origin !== 'null') return;
  const d = e.data; if (!d || d.source !== 'rarible-droid-host') return;
  if (d.command === 'start') { if (arming) beginRun(); }
  else if (d.command === 'deny') { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; }
  else if (d.command === 'pause') { if (state === 'playing') pause(); else if (state === 'paused') resume(); }
});
on(document, 'visibilitychange', () => { if (document.hidden && state === 'playing' && !manual) pause(); });

window.CurlingLegends = {
  version: '1.0.0', pause, resume,
  getState: () => ({ status: state === 'playing' ? 'playing' : state === 'paused' ? 'paused' : state === 'over' ? 'over' : 'menu', score: run ? game.arcade[0] : 0, level: run ? game.end : 0, mode: state }),
  destroy: () => { state = 'destroyed'; cancelTimers(); cancelAnimationFrame(raf); sound.destroy(); view.destroy(); },
  // test hooks
  _: { get game() { return game; }, get run() { return run; }, get state() { return state; }, get view() { return view; }, get aim() { return aim; }, get meter() { return meter; }, get shot() { return shot; },
    auto(value) { auto = !!value; if (auto && game.phase === 'plan' && game.humans[game.turn]) aiAt = clock + 0.3; controls(); },       // the Droid's brain throws the player's stones too
    step(seconds, draw = true) { let left = seconds; while (left > 1e-6) { const dt = Math.min(1 / 30, left); left -= dt; tick(dt); } if (draw) view.render(); },
    fresh(opt) { beginRun(opt); }, setAim, setWeight, flipTurn, setPower, startMeter, release, refresh() { refreshPlan(); },
    hold(v) { sweepHeld = !!v; }, fill(team = 0) { game.meter[team] = 100; controls(); }, finish() { finish(); } },
};

/* ---------- filming (only used to make the promo video: index.html?film) ----------
   One scripted stone: a thunder takeout into a busy house, swept all the way, with the camera on
   rails. CurlingLegends.film(t) moves on to time t a frame at a time and returns that frame as a JPEG. */
function filmKit() {
  let at = 0, started = false, party = false;
  const V = (x, y, h) => view.camPos.clone().set(x, h, -y), mix = (a, b, k) => a + (b - a) * k, sm = (x) => x * x * (3 - 2 * Math.max(0, Math.min(1, x)));
  const cam = (t) => {
    const c = game.cur;
    if (t < 2.1) return { pos: V(1.25, c.y - 3.1, 1.55), tgt: V(0.1, c.y + 3.5, 0.3), fov: 50 };
    if (t < 4.3) { const k = sm((t - 2.1) / 2.2); return { pos: V(c.x + mix(0.9, 0.3, k), c.y + mix(4.4, 3.4, k), mix(0.9, 1.25, k)), tgt: V(c.x - 0.25, c.y + 0.7, 0.25), fov: 46 }; }   // ahead of the stone, looking back at it and the sweepers
    const k = sm((t - 4.3) / 3.7), a = mix(-0.75, 0.35, k); return { pos: V(Math.sin(a) * 5.4 + 0.6, -0.6 - Math.cos(a) * 5.6, mix(2.5, 3.3, k)), tgt: V(0.5, -0.2, 0.2), fov: 44 };
  };
  return (t, render = true) => {
    if (!started) {
      started = true; cancelTimers();
      for (const id of ['menu', 'hud', 'how', 'settings', 'toast', 'loading', 'banner', 'results', 'pause', 'pops']) show(id, false);
      state = 'playing'; game = new Match({ mode: 'arcade', humans: [false, false], seed: 9, hammer: 0 }); game.start(); game.events.length = 0;
      const put = (team, x, y) => game.stones.push({ id: game.nextId++, team, x, y, vx: 0, vy: 0, a: x * 5, w: 0, turn: 0, in: true, held: false, touched: false, swept: false, power: '' });
      put(1, 0.12, -0.1); put(1, -0.5, 0.5); put(0, 0.8, 0.25); put(0, -0.95, -0.7); put(1, 0.95, -3.2); put(0, -0.35, -3.7);
      game.thrown = [3, 3]; game.turn = 0; game.meter[0] = 100; view.load(game);
      // the stone that clears the most Droid stones out of the house
      let best = null; const sweep = [-17, -2.5];
      for (const turn of [1, -1]) for (const sp of [3.0, 3.6, 4.2]) for (let k = -0.9; k <= 0.91; k += 0.15) {
        const sol = solve({ x: 0.12 + k * R, y: -0.1 }, { speedAt: sp, turn, power: 'thunder', sweep }), sh = { team: 0, ...sol, turn, power: 'thunder', sweep }, r = simulate(game.stones, sh);
        const gone = r.stones.filter((q, i) => i < 2 && !q.in).length, mine = r.stones.filter((q, i) => (i === 2 || i === 3) && q.in).length, v = gone * 10 + mine * 3 + (r.cur.in && fromButton(r.cur) < HOUSE ? 4 : 0);
        if (!best || v > best.v) best = { v, sh };
      }
      for (let i = 0; i < 150; i++) view.update(1 / 30, 'playing');     // let the droids take their places first
      game.throw(best.sh);
      view.resize(); view.camera.setViewOffset(view.w * 1.34, view.h, 0, 0, view.w, view.h);   // the left third of the picture is left for the title
    }
    while (at < t - 1e-6) {
      const dt = 1 / 30; view.filmCam = cam(at);
      if (game.phase === 'travel') { game.update(dt); for (const e of game.events.splice(0)) view.handle(e); }
      if (at > 6.2 && !party) { party = true; view.handle({ type: 'end', team: 0, list: game.stones.filter((q) => q.in && q.team === 0 && fromButton(q) < HOUSE + R).map((q) => q.id) }); }
      view.update(dt, 'playing'); at += dt;
    }
    if (!render) return '';
    view.render(); return canvas.toDataURL('image/jpeg', 0.92);
  };
}

applyPrefs();
view.ready.then(() => { if (Q.has('film')) { window.CurlingLegends.film = filmKit(); show('loading', false); return; } toMenu(); if (!manual) raf = requestAnimationFrame(frame); host('ready'); }).catch((e) => { $('loadMsg').textContent = 'The models could not be loaded: ' + e.message; console.error(e); });
