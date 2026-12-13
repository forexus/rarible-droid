// R-Stack: the run, the screens, the controls and the talk with the Rarible Droid page around the
// game. Rules are in engine.js, the picture in view.js.
import { Game, COLS, TOP, LEVELS, RINGS_PER_LEVEL, ZONES, SHAPES, botPlan, wrap } from './engine.js';
import { View, PIECE_COLORS } from './view.js';
import { Sound } from '../../../bust-a-bot/source/js/audio.js';
import glb from '../models.glb';

const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const embedded = /[?&]embed=1/.test(location.search) && window.parent !== window;
const PREFS = 'rarible-droid-r-stack-prefs', STATS = 'rarible-droid-r-stack-stats';
const read = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } };
const prefs = read(PREFS, { sound: true, music: true, fx: true, guide: true });
const stats = read(STATS, { best: 0, level: 0, runs: 0 });
const save = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); localStorage.setItem(STATS, JSON.stringify(stats)); } catch { /* private mode */ } };
const css = (hex) => '#' + hex.toString(16).padStart(6, '0');

const canvas = $('scene');
const sound = new Sound();
let view;
try { view = new View(canvas, glb); } catch (e) { $('loadMsg').textContent = '3D could not start: ' + e.message; throw e; }

let state = 'loading';     // loading, menu, card, playing, paused, over
let game = new Game({ seed: 2026 });
let run = null;            // { score }: set while a run is on
let last = 0, raf = 0, hudClock = 0, arming = false, siteControls = false, auto = false, settingsFromPause = false;
let timers = [], bot = { wait: .6, plan: null, step: 0 }, sentScore = -1, reported = false, hurry = false;
let dir = 0, dirHeld = 0, dirNext = 0;    // the turn that is being held, for how long, and when it repeats
const later = (seconds, fn) => { const id = setTimeout(() => { timers = timers.filter((t) => t !== id); fn(); }, seconds * 1000); timers.push(id); };
const cancelTimers = () => { timers.forEach(clearTimeout); timers = []; };

/* ---------- talking to the page around the game ---------- */
function host(event, detail = {}) {
  window.dispatchEvent(new CustomEvent('rstack:' + event, { detail }));
  if (embedded) window.parent.postMessage({ source: 'rarible-droid-r-stack', version: 3, event, ...detail }, location.origin === 'null' ? '*' : location.origin);
}
const inRun = () => state === 'card' || state === 'playing';
function status() { host('status', { mode: inRun() ? 'run' : state === 'paused' ? 'pause' : state === 'over' ? 'over' : 'menu', playing: state === 'playing', score: run ? run.score : 0, level: run ? game.level : 0 }); }

/* ---------- screens ---------- */
function toast(text) { const t = $('toast'); t.textContent = text; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); }
function menuStats() { $('sBest').textContent = fmt(stats.best); $('sSector').textContent = stats.level ? stats.level + ' / ' + LEVELS : '–'; $('sRuns').textContent = fmt(stats.runs); }
function applyPrefs() {
  sound.enabled = prefs.sound; sound.music = prefs.music; view.fx = prefs.fx; view.guide = prefs.guide;
  for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx'], ['oGuide', 'guide']]) $(id).classList.toggle('on', prefs[k]);
}
/* The game that plays itself behind the menu. */
function demo() { game = new Game({ level: 1 + Math.floor(Math.random() * 4) * 6 }); view.load(game); game.start(); bot = { wait: .8, plan: null, step: 0 }; }
function toMenu() {
  cancelTimers(); state = 'menu'; run = null; arming = false; dir = 0;
  for (const id of ['hud', 'card', 'count', 'banner', 'results', 'pause', 'how', 'settings', 'loading']) show(id, false);
  $('bPlay').disabled = false; menuStats(); show('menu'); demo(); sound.setScene(0, false, false); status();
}
function start() {   // Play. Inside the site the page answers "start" (or "deny").
  if (arming || inRun()) return; sound.wake(); sound.play('ui');
  if (embedded) { arming = true; $('bPlay').disabled = true; $('bAgain').disabled = true; host('request-start'); setTimeout(() => { if (arming) { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; } }, 6000); return; }
  beginRun();
}
function beginRun() {
  cancelTimers(); run = { score: 0 }; stats.runs++; save(); reported = false; sentScore = -1; hurry = false; dir = 0; arming = false;
  for (const id of ['menu', 'results', 'how', 'settings', 'banner', 'pause', 'count']) show(id, false);
  $('bPlay').disabled = false; $('bAgain').disabled = false;
  game = new Game({}); view.load(game);
  $('cKind').textContent = `ZONE 1 · ${ZONES[0]}`; $('cTitle').textContent = 'LEVEL 1'; $('cDesc').textContent = 'Fill a ring of twenty-four. Four rings a level.'; $('cRound').textContent = `${LEVELS} LEVELS`;
  show('hud'); show('card'); state = 'card'; updateHud(); host('start', { level: 1 }); status(); sound.setScene(0, true, false);
  later(1.8, () => { show('card', false); $('count').innerHTML = '<span class="go">GO</span>'; show('count'); sound.play('go'); game.start(); state = 'playing'; status(); canvas.focus({ preventScroll: true }); later(.6, () => show('count', false)); });
}
function pause() {
  if (state !== 'playing') return; game.pause(); state = 'paused'; dir = 0; game.soft = false; sound.pause();
  $('pCopy').textContent = `Level ${game.level} of ${LEVELS} · ${fmt(game.score)} points · ${game.rings} rings`; show('pause'); status();
}
function resume() { if (state !== 'paused') return; settingsFromPause = false; show('pause', false); show('settings', false); game.start(); state = 'playing'; sound.wake(); sound.setScene(game.zone, true, hurry); canvas.focus({ preventScroll: true }); status(); }
function finish(won) {
  cancelTimers(); state = 'over'; dir = 0;
  const score = game.score, level = game.level, rings = game.rings, zone = game.zone;
  run.score = score; if (score > stats.best) stats.best = score; if (level > stats.level) stats.level = level; save();
  $('rTitle').textContent = won ? 'All thirty levels clear' : 'Run over'; $('rSub').textContent = won ? 'COMPLETE' : `LEVEL ${level} / ${LEVELS}`;
  $('rCopy').textContent = won ? 'One hundred and twenty rings. The drum is yours.' : 'A block was left above the line.';
  $('rGrid').innerHTML = `<div><b>${fmt(score)}</b>SCORE</div><div><b>${level}</b>LEVEL</div><div><b>${rings}</b>RINGS</div><div><b>${fmt(stats.best)}</b>BEST</div>`;
  for (const id of ['hud', 'card', 'count', 'banner', 'pause', 'settings']) show(id, false);
  $('bAgain').disabled = false; show('results'); sound.setScene(zone, false, false);
  if (!reported) { reported = true; host('gameover', { score, level, won }); }
  status(); later(.1, () => { if (state === 'over') demo(); });
}
function endRun() { if (!run || state !== 'paused') return; show('pause', false); finish(false); }

/* ---------- the HUD ---------- */
function drawPiece(ctx, id, x, y, cell) {
  if (!id) return; const cells = SHAPES[id][0], xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]), w = Math.max(...xs) - Math.min(...xs) + 1, h = Math.max(...ys) - Math.min(...ys) + 1;
  ctx.fillStyle = css(PIECE_COLORS[id]); ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 8;
  for (const [cx, cy] of cells) ctx.fillRect(x - w * cell / 2 + (cx - Math.min(...xs)) * cell + 1, y + h * cell / 2 - (cy - Math.min(...ys) + 1) * cell + 1, cell - 2, cell - 2);
  ctx.shadowBlur = 0;
}
function updateHud() {
  $('hZone').textContent = `ZONE ${game.zone + 1} · ${ZONES[game.zone]}`; $('hName').textContent = `LEVEL ${game.level}`;
  $('hRings').textContent = game.rings; $('hScore').textContent = fmt(game.score);
  const into = game.rings % RINGS_PER_LEVEL; $('hMeterF').style.width = (100 * into / RINGS_PER_LEVEL) + '%';
  $('hMeterT').textContent = game.level >= LEVELS ? `${RINGS_PER_LEVEL - into} TO FINISH` : `${RINGS_PER_LEVEL - into} TO LEVEL ${game.level + 1}`; $('hMeter').classList.toggle('hot', game.height() >= 13);
  let c = $('cHold').getContext('2d'); c.clearRect(0, 0, 96, 64); c.globalAlpha = game.canHold ? 1 : .35; drawPiece(c, game.held, 48, 32, 18); c.globalAlpha = 1;
  c = $('cNext').getContext('2d'); c.clearRect(0, 0, 228, 64); game.queue.slice(0, 3).forEach((id, i) => drawPiece(c, id, 38 + i * 76, 32, i ? 14 : 18));
  // the whole drum unrolled, with the falling piece in the middle
  c = $('radar').getContext('2d'); const W = 240, H = 160, cw = W / COLS, ch = H / TOP, p = game.piece, mid = p ? p.x + 1 : 0;
  c.clearRect(0, 0, W, H); c.fillStyle = 'rgba(56,232,255,.08)'; c.fillRect(W / 2 - cw * 3, 0, cw * 6, H);
  const sx = (col) => (wrap(col - mid + COLS / 2) * cw);
  for (let y = 0; y < TOP; y++) for (let x = 0; x < COLS; x++) if (game.grid[y][x]) { c.fillStyle = css(PIECE_COLORS[game.grid[y][x]]); c.fillRect(sx(x) + 1, H - (y + 1) * ch + 1, cw - 2, ch - 2); }
  if (p && game.status === 'playing') { c.fillStyle = '#fff'; for (const [x, y] of game.cells()) if (y < TOP) c.fillRect(sx(x) + 1, H - (y + 1) * ch + 1, cw - 2, ch - 2); }
  if (game.score !== sentScore && run && inRun()) { sentScore = game.score; run.score = game.score; host('score', { score: game.score, level: game.level }); }
}

/* ---------- the player's moves ---------- */
const act = { left: () => game.move(-1) && sound.play('aim'), right: () => game.move(1) && sound.play('aim'), rotate: (d = 1) => game.rotate(d) && sound.play('swap'), drop: () => game.hardDrop(), hold: () => { if (!game.hold()) toast('ALREADY HELD'); } };
function press(name, arg) { if (state !== 'playing' || auto) return; sound.wake(); act[name](arg); }
function setDir(d) { if (d === dir) return; dir = d; dirHeld = 0; dirNext = .16; if (d && state === 'playing' && !auto) press(d < 0 ? 'left' : 'right'); }
function onEvent(e) {
  view.handle(e);
  if (state === 'menu' || state === 'over') { if (e.type === 'won' || e.type === 'lost') later(1.8, () => { if (state === 'menu' || state === 'over') demo(); }); return; }
  switch (e.type) {
    case 'lock': sound.play('stick'); break;
    case 'drop': if (e.rows > 1) sound.play('fire'); break;
    case 'hold': sound.play('select'); break;
    case 'clear': sound.play(e.count >= 4 ? 'power' : 'pop', Math.min(10, e.count * 2 + Math.max(0, e.combo))); if (e.count >= 2) sound.play('crash'); if (e.count >= 4) toast(e.backToBack ? 'BACK TO BACK QUAD' : 'QUAD'); else if (e.combo >= 2) toast(`COMBO ×${e.combo + 1}`); break;
    case 'level': sound.play(e.newZone ? 'win' : 'charge'); toast(e.newZone ? `ZONE ${e.zone + 1} · ${ZONES[e.zone]}` : `LEVEL ${e.level}`); host('levelclear', { score: game.score, level: e.level }); sound.setScene(game.zone, true, hurry); break;
    case 'won': sound.play('win'); state = 'card'; show('card', false); later(2.6, () => finish(true)); break;
    case 'lost': sound.play('lose'); state = 'card'; $('flash').style.opacity = .5; later(.25, () => { $('flash').style.opacity = 0; }); later(2.2, () => finish(false)); break;
  }
}
view.onPop = () => {};

/* The bot: plays the menu's background game, and the real one when a test or the promo asks. */
function botStep(dt) {
  if (game.status !== 'playing') return;
  if (!bot.plan) { bot.wait -= dt; if (bot.wait > 0) return; bot.plan = botPlan(game); if (bot.plan.hold) game.hold(); bot.step = 0; }
  bot.step -= dt; if (bot.step > 0) return; bot.step = state === 'playing' ? .05 : .09;
  if (game.piece.rot !== bot.plan.rot) { if (!game.rotate(1)) bot.plan.rot = game.piece.rot; return; }
  if (game.piece.x !== bot.plan.x) { if (!game.move(wrap(bot.plan.x - game.piece.x) <= COLS / 2 ? 1 : -1)) bot.plan.x = game.piece.x; return; }
  game.hardDrop(); bot.plan = null; bot.wait = state === 'playing' ? .12 : .35;
}

/* ---------- the loop ---------- */
function frame(now) {
  if (state === 'destroyed') return;
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  if (state === 'playing' || state === 'menu' || state === 'over') {
    if (state === 'playing' && dir && !auto) { dirHeld += dt; while (dirHeld >= dirNext) { dirNext += .05; game.move(dir); } }
    if (state !== 'playing' || auto) botStep(dt);
    game.update(dt);
    for (const e of game.events.splice(0)) onEvent(e);
    if (state === 'playing') { const now2 = game.height() >= 13; if (now2 !== hurry) { hurry = now2; sound.setScene(game.zone, true, hurry); if (hurry) { sound.play('hurry'); toast('DANGER'); } } }
  } else if (state === 'card') { for (const e of game.events.splice(0)) view.handle(e); }
  view.update(dt, state);
  for (const p of view.popups.splice(0)) { if (state === 'menu' || state === 'over') continue; const at = view.project(p.x, p.y), el = document.createElement('span'); el.className = 'pop ' + p.kind; el.textContent = p.text; el.style.left = at.x + 'px'; el.style.top = at.y + 'px'; $('pops').appendChild(el); setTimeout(() => el.remove(), 1000); }
  hudClock += dt; if (hudClock > .08) { hudClock = 0; if (inRun()) updateHud(); }
  sound.update();
  raf = requestAnimationFrame(frame);
}

/* ---------- wiring ---------- */
const on = (el, ev, fn, opts) => el.addEventListener(ev, fn, opts);
const keysDown = new Set();
on(document, 'keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return; sound.wake();
  if (k === 'p' || k === 'Escape') { if (state === 'playing') pause(); else if (state === 'paused' && settingsFromPause && k === 'Escape') { settingsFromPause = false; show('settings', false); show('pause'); } else if (state === 'paused') resume(); else for (const id of ['how', 'settings']) show(id, false); return; }
  if (state !== 'playing') { if ((k === 'Enter' || k === ' ') && state === 'menu' && $('how').hidden && $('settings').hidden) start(); return; }
  if (k === 'ArrowLeft' || k === 'a') { keysDown.add('l'); setDir(-1); } else if (k === 'ArrowRight' || k === 'd') { keysDown.add('r'); setDir(1); }
  else if (k === 'ArrowUp' || k === 'x' || k === 'w') press('rotate', 1); else if (k === 'z') press('rotate', -1);
  else if (k === 'ArrowDown' || k === 's') game.soft = true; else if (k === ' ') press('drop'); else if (k === 'c' || k === 'Shift') press('hold');
});
on(document, 'keyup', (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; if (k === 'ArrowLeft' || k === 'a') keysDown.delete('l'); if (k === 'ArrowRight' || k === 'd') keysDown.delete('r'); if (k === 'ArrowDown' || k === 's') game.soft = false; setDir(keysDown.has('l') ? -1 : keysDown.has('r') ? 1 : 0); });
// the drum itself: tap to rotate the piece, drag sideways to turn the drum, flick down to drop
let drag = null;
on(canvas, 'pointerdown', (e) => { if (e.button > 0) return; sound.wake(); drag = { x: e.clientX, y: e.clientY, moved: 0, at: performance.now(), step: Math.max(16, Math.abs(view.project(1, 8).x - view.project(0, 8).x)) }; try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } });
on(canvas, 'pointermove', (e) => { if (!drag) return; const cols = Math.trunc((e.clientX - drag.x) / drag.step); while (drag.moved < cols) { press('right'); drag.moved++; } while (drag.moved > cols) { press('left'); drag.moved--; } });
on(canvas, 'pointerup', (e) => { if (!drag) return; const dy = e.clientY - drag.y, dx = e.clientX - drag.x, quick = performance.now() - drag.at < 350; if (dy > 60 && Math.abs(dy) > Math.abs(dx) * 1.5 && quick) press('drop'); else if (!drag.moved && Math.abs(dx) < 10 && Math.abs(dy) < 10) press('rotate', 1); drag = null; });
on(canvas, 'pointercancel', () => { drag = null; });
on(canvas, 'contextmenu', (e) => { e.preventDefault(); press('hold'); });
for (const [id, fn] of [['bPlay', start], ['bAgain', start], ['bMenu', toMenu], ['bPause', pause], ['bResume', resume], ['bQuit', endRun],
  ['bHow', () => { sound.wake(); sound.play('ui'); show('how'); }], ['bSettings', () => { sound.wake(); sound.play('ui'); show('settings'); }],
  ['bPSettings', () => { sound.play('ui'); settingsFromPause = true; show('pause', false); show('settings'); }]]) on($(id), 'click', fn);   // settings takes the place of the pause panel
for (const b of document.querySelectorAll('[data-close]')) on(b, 'click', () => { show('how', false); show('settings', false); if (settingsFromPause) { settingsFromPause = false; if (state === 'paused') show('pause'); } });   // Done brings the pause panel back
for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx'], ['oGuide', 'guide']]) on($(id), 'click', () => { prefs[k] = !prefs[k]; save(); applyPrefs(); sound.wake(); sound.play('ui'); });
// the game's own touch bar (when the site does not provide one)
const hold = (id, d) => { const el = $(id); on(el, 'pointerdown', (e) => { e.preventDefault(); sound.wake(); el.classList.add('on'); setDir(d); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) on(el, ev, () => { el.classList.remove('on'); if (dir === d) setDir(0); }); };
hold('tLeft', -1); hold('tRight', 1);
on($('tRotate'), 'pointerdown', (e) => { e.preventDefault(); press('rotate', 1); }); on($('tDrop'), 'pointerdown', (e) => { e.preventDefault(); press('drop'); }); on($('tHold'), 'pointerdown', (e) => { e.preventDefault(); press('hold'); });
function layoutTouch() {
  const own = matchMedia('(pointer: coarse)').matches && !siteControls && (state === 'playing' || state === 'card' || state === 'paused');
  if ($('bbTouch').hidden === own) { $('bbTouch').hidden = !own; $('app').classList.toggle('touchbar', own); }
}
setInterval(layoutTouch, 250);
on(window, 'message', (e) => {
  if (e.origin !== location.origin && location.origin !== 'null') return;
  const d = e.data; if (!d || d.source !== 'rarible-droid-host') return;
  if (d.command === 'start') { if (arming) beginRun(); }
  else if (d.command === 'deny') { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; }
  else if (d.command === 'site-controls') { siteControls = d.on !== false; layoutTouch(); }
  else if (d.command === 'move') setDir(d.dir < 0 ? -1 : d.dir > 0 ? 1 : 0);
  else if (d.command === 'rotate') press('rotate', d.dir < 0 ? -1 : 1); else if (d.command === 'drop') press('drop'); else if (d.command === 'hold') press('hold');
  else if (d.command === 'soft') game.soft = d.on === true && state === 'playing';
  else if (d.command === 'pause') { if (state === 'playing') pause(); else if (state === 'paused') resume(); }
  else if (d.command === 'release') { setDir(0); game.soft = false; }
});
on(document, 'visibilitychange', () => { if (document.hidden && state === 'playing') pause(); });
on(window, 'blur', () => { setDir(0); keysDown.clear(); game.soft = false; });

window.RStack = {
  version: '3.0.0', pause, resume,
  getState: () => ({ status: inRun() ? 'playing' : state === 'paused' ? 'paused' : state === 'over' ? 'over' : 'menu', score: run ? (inRun() || state === 'paused' ? game.score : run.score) : 0, level: run ? game.level : 0, mode: state }),
  destroy: () => { state = 'destroyed'; cancelTimers(); cancelAnimationFrame(raf); sound.destroy(); view.destroy(); },
  // test hooks
  _: { get game() { return game; }, get run() { return run; }, get state() { return state; }, get view() { return view; },
    auto(value) { auto = !!value; bot = { wait: .3, plan: null, step: 0 }; },
    // a new drum for a test or the promo: the bot stacks `pieces` blocks at once, then play goes on from there
    fresh(seed, level, pieces = 0) {
      if (state !== 'playing') return; game = new Game({ seed, level }); game.start();
      for (let i = 0; i < pieces && game.status === 'playing'; i++) { const p = botPlan(game); if (p.hold) game.hold(); for (let k = 0; k < 4 && game.piece.rot !== p.rot; k++) game.rotate(1); for (let k = 0; k < COLS && game.piece.x !== p.x; k++) game.move(wrap(p.x - game.piece.x) <= COLS / 2 ? 1 : -1); game.hardDrop(); game.update(.001); }
      game.events.length = 0; view.load(game); bot = { wait: .3, plan: null, step: 0 };
    },
    level(n) { if (state === 'playing') { game.rings = (n - 1) * RINGS_PER_LEVEL; game.level = n; view.setZone(game.zone); } },
    kill() { if (state === 'playing') { for (let y = 0; y < 19; y++) for (let x = 0; x < COLS; x++) game.grid[y][x] = (x + y) % 3 ? 1 + ((x + y) % 7) : 0; game.hardDrop(); } } },
};

applyPrefs();
view.ready.then(() => { toMenu(); raf = requestAnimationFrame(frame); host('ready'); }).catch((e) => { $('loadMsg').textContent = 'The models could not be loaded: ' + e.message; });
