// Bust-A-Bot: the run (thirty sectors, three lives), the screens, the controls and the talk with
// the Rarible Droid page around the game. Rules are in engine.js, the picture in view.js.
import { Game, LEVELS, ZONES, POWERS, MIN_ANGLE, MAX_ANGLE, MAX_CHARGES, botAngle } from './engine.js';
import { View } from './view.js';
import { Sound } from './audio.js';
import glb from '../models.glb';

const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const embedded = /[?&]embed=1/.test(location.search) && window.parent !== window;
const LIVES = 3, MAX_LIVES = 5, TURN = 1.5;
const PREFS = 'rarible-droid-bust-a-bot-prefs', STATS = 'rarible-droid-bust-a-bot-stats';
const read = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } };
const prefs = read(PREFS, { sound: true, music: true, fx: true, guide: true });
const stats = read(STATS, { best: 0, sector: 0, runs: 0 });
const save = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); localStorage.setItem(STATS, JSON.stringify(stats)); } catch { /* private mode */ } };

const canvas = $('scene');
const sound = new Sound();
let view;
try { view = new View(canvas, glb); } catch (e) { $('loadMsg').textContent = '3D could not start: ' + e.message; throw e; }

let state = 'loading';     // loading, menu, card, playing, paused, clear, dead, over
let game = new Game({ level: 0, seed: 2026 });
let run = null;            // { level, score, lives, charges }
let aim = Math.PI / 2, steer = 0, steerHeld = 0, last = 0, raf = 0, hudClock = 0, arming = false, siteControls = false, auto = false;
let settingsFromPause = false;   // the settings panel was opened from the pause panel
let timers = [], bot = { wait: 1, target: null }, lastTick = 99, popAt = 0, crashAt = 0, sentScore = -1, reported = false;
const later = (seconds, fn) => { const id = setTimeout(() => { timers = timers.filter((t) => t !== id); fn(); }, seconds * 1000); timers.push(id); };
const cancelTimers = () => { timers.forEach(clearTimeout); timers = []; };

/* ---------- talking to the page around the game ---------- */
function host(event, detail = {}) {
  window.dispatchEvent(new CustomEvent('bustabot:' + event, { detail }));
  if (embedded) window.parent.postMessage({ source: 'rarible-droid-bust-a-bot', version: 2, event, ...detail }, location.origin === 'null' ? '*' : location.origin);
}
const inRun = () => ['card', 'playing', 'clear', 'dead'].includes(state);
function status() {
  host('status', { mode: inRun() ? 'run' : state === 'paused' ? 'pause' : state === 'over' ? 'over' : 'menu', playing: state === 'playing', score: run ? (inRun() || state === 'paused' ? Math.max(run.score, game.score) : run.score) : 0, level: run ? run.level + 1 : 0, lives: run ? run.lives : 0, charges: run ? game.charges : 0, power: run ? game.power : 'none' });
}

/* ---------- screens ---------- */
function toast(text) { const t = $('toast'); t.textContent = text; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); }
function banner(text, sub, kind = '') { $('banner').innerHTML = ''; const b = document.createElement('div'); b.className = 'b ' + kind; b.textContent = text; if (sub) { const s = document.createElement('span'); s.className = 'sub'; s.textContent = sub; b.appendChild(s); } $('banner').appendChild(b); show('banner'); }
function menuStats() { $('sBest').textContent = fmt(stats.best); $('sSector').textContent = stats.sector ? stats.sector + ' / ' + LEVELS.length : '–'; $('sRuns').textContent = fmt(stats.runs); }
function applyPrefs() {
  sound.enabled = prefs.sound; sound.music = prefs.music; view.fx = prefs.fx; view.guide = prefs.guide;
  for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx'], ['oGuide', 'guide']]) $(id).classList.toggle('on', prefs[k]);
}
function demo() { game = new Game({ level: 3 + Math.floor(Math.random() * 20) }); view.load(game); game.start(); bot = { wait: 1.2, target: null }; }
function toMenu() {
  cancelTimers(); state = 'menu'; run = null; arming = false; steer = 0;
  for (const id of ['hud', 'card', 'count', 'banner', 'results', 'pause', 'how', 'settings', 'loading']) show(id, false);
  $('bPlay').disabled = false; menuStats(); show('menu'); demo(); sound.setScene(0, false, false); status();
}
function start() {   // Play. Inside the site the page takes the stake first and answers "start".
  if (arming || inRun()) return; sound.wake(); sound.play('ui');
  if (embedded) { arming = true; $('bPlay').disabled = true; $('bAgain').disabled = true; host('request-start'); setTimeout(() => { if (arming) { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; } }, 6000); return; }
  beginRun();
}
function beginRun() {
  run = { level: 0, score: 0, lives: LIVES, charges: 2 }; stats.runs++; save(); reported = false; sentScore = -1;
  for (const id of ['menu', 'results', 'how', 'settings']) show(id, false);
  $('bPlay').disabled = false; $('bAgain').disabled = false; arming = false;
  host('start', { level: 1 }); loadLevel(true);
}
/* Load the run's current sector, show its card, then go. */
function loadLevel(fresh) {
  cancelTimers(); steer = 0; aim = Math.PI / 2;
  game = new Game({ level: run.level, score: run.score, charges: run.charges }); view.load(game);
  const cfg = game.cfg;
  $('cKind').textContent = `ZONE ${cfg.zone + 1} · ${ZONES[cfg.zone]}`; $('cTitle').textContent = cfg.name; $('cRound').textContent = `SECTOR ${run.level + 1} / ${LEVELS.length}`;
  $('cDesc').textContent = fresh ? `${game.total} balls · ${cfg.time} seconds${cfg.stones ? ' · ' + cfg.stones + (cfg.stones === 1 ? ' stone' : ' stones') : ''}` : 'Try again. ' + (run.lives === 1 ? 'Last life.' : run.lives + ' lives left.');
  show('banner', false); show('pause', false); show('count', false); show('hud'); show('card'); state = 'card'; lastTick = 99; updateHud(); status();
  sound.setScene(cfg.zone, true, false);
  later(fresh && run.level === 0 ? 2.2 : 1.5, () => {
    show('card', false); const box = $('count'); box.innerHTML = '<span class="go">GO</span>'; show('count'); sound.play('go');
    game.start(); state = 'playing'; status(); canvas.focus({ preventScroll: true }); later(.6, () => show('count', false));
  });
}
function pause() {
  if (state !== 'playing') return; game.pause(); state = 'paused'; steer = 0; sound.pause();
  $('pCopy').textContent = `Sector ${run.level + 1} of ${LEVELS.length} · ${fmt(game.score)} points · ${run.lives} ${run.lives === 1 ? 'life' : 'lives'}`; show('pause'); status();
}
function resume() { if (state !== 'paused') return; settingsFromPause = false; show('pause', false); show('settings', false); game.start(); state = 'playing'; sound.wake(); sound.setScene(game.cfg.zone, true, game.time <= 15); canvas.focus({ preventScroll: true }); status(); }
function finish(won) {
  cancelTimers(); state = 'over'; steer = 0;
  const score = Math.max(run.score, won ? game.score : run.score), reached = run.level + 1;
  run.score = score; if (score > stats.best) stats.best = score; if (reached > stats.sector) stats.sector = reached; save();
  $('rTitle').textContent = won ? 'All thirty sectors clear' : 'Run over'; $('rSub').textContent = won ? 'COMPLETE' : `SECTOR ${reached} / ${LEVELS.length}`;
  $('rCopy').textContent = won ? 'You cleared every sector. The press never caught you.' : 'Out of lives. Every run starts again at sector 1.';
  $('rGrid').innerHTML = `<div><b>${fmt(score)}</b>SCORE</div><div><b>${reached}</b>SECTOR</div><div><b>${ZONES[game.cfg.zone].split(' ')[0]}</b>ZONE</div><div><b>${fmt(stats.best)}</b>BEST</div>`;
  for (const id of ['hud', 'card', 'count', 'banner', 'pause', 'settings']) show(id, false);
  $('bAgain').disabled = false; show('results'); sound.setScene(game.cfg.zone, false, false);
  if (!reported) { reported = true; host('gameover', { score, level: reached, won }); }
  status(); demoAfter();
}
function demoAfter() { later(.1, () => { if (state === 'over') { demo(); } }); }
function endRun() { if (!run) return; show('pause', false); finish(false); }

/* ---------- the HUD ---------- */
function updateHud() {
  const cfg = game.cfg, t = Math.ceil(game.time);
  $('hZone').textContent = `ZONE ${cfg.zone + 1} · ${ZONES[cfg.zone]}`; $('hName').textContent = `${String(game.level + 1).padStart(2, '0')} · ${cfg.name}`;
  $('hTimer').textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); $('hTimer').classList.toggle('low', game.time <= 10 && state === 'playing');
  $('hLeft').textContent = game.cells.size; $('hScore').textContent = fmt(game.score);
  $('hLives').firstElementChild.textContent = '♥'.repeat(Math.max(0, run ? run.lives : LIVES)) || '–';
  $('hCharges').firstElementChild.textContent = '●'.repeat(game.charges) + '○'.repeat(Math.max(0, MAX_CHARGES - game.charges));
  for (const b of document.querySelectorAll('.pwb[data-power]')) { b.classList.toggle('on', game.power === b.dataset.power); b.disabled = game.charges <= 0 && game.power !== b.dataset.power; }
  const leftShots = cfg.press - game.sincePress; $('hMeterF').style.width = (100 * game.sincePress / cfg.press) + '%'; $('hMeterT').textContent = leftShots === 1 ? 'PRESS NEXT SHOT' : `PRESS IN ${leftShots}`; $('hMeter').classList.toggle('hot', leftShots <= 1);
  $('tPowerT').textContent = game.power === 'none' ? `POWER ${game.charges}` : game.power.toUpperCase();
  if (game.score !== sentScore && run) { sentScore = game.score; host('score', { score: game.score, level: run.level + 1 }); }
}

/* ---------- the player's moves ---------- */
function fire() { if (state !== 'playing') return; sound.wake(); if (game.fire(aim)) updateHud(); }
function swap() { if (state === 'playing' && game.swap()) { sound.play('swap'); updateHud(); } }
function power(name) {   // a name arms that power (or puts it away again); no name steps through them
  if (state !== 'playing') return;
  const want = name ? (game.power === name ? 'none' : name) : ['none', ...POWERS][(['none', ...POWERS].indexOf(game.power) + 1) % (POWERS.length + 1)];
  if (game.setPower(want)) sound.play('select'); else if (want !== 'none') toast('NO CHARGES');
  updateHud(); status();
}
function onEvent(e) {
  view.handle(e);
  if (state === 'menu' || state === 'over') { if (e.type === 'won' || e.type === 'lost') later(1.6, () => { if (state === 'menu' || state === 'over') demo(); }); return; }
  switch (e.type) {
    case 'fire': sound.play(e.power === 'none' ? 'fire' : 'power'); break;
    case 'bounce': sound.play('bounce'); break;
    case 'stick': sound.play('stick'); break;
    case 'bomb': sound.play('bomb'); break;
    case 'press': sound.play('press'); toast('PRESS'); break;
    case 'charge': sound.play('charge'); toast('+1 CHARGE'); break;
    case 'hurry': sound.play('hurry'); toast('10 SECONDS'); sound.setScene(game.cfg.zone, true, true); break;
    case 'pop': if (e.combo >= 3) toast(`CHAIN ×${e.combo}`); break;
    case 'won': {
      state = 'clear'; sound.play('win'); run.score = game.score; run.charges = Math.min(MAX_CHARGES, game.charges + 1);
      banner('SECTOR CLEAR', `+${fmt(e.bonus)} time bonus`); updateHud(); host('levelclear', { score: game.score, level: run.level + 1 }); status();
      later(2.4, () => {
        if (run.level >= LEVELS.length - 1) return finish(true);
        const zoneDone = game.cfg.slot === 5; run.level++;
        if (zoneDone && run.lives < MAX_LIVES) { run.lives++; sound.play('life'); }
        loadLevel(true); if (zoneDone) toast('ZONE CLEAR · +1 LIFE');
      });
      break;
    }
    case 'lost': {
      state = 'dead'; sound.play('lose'); run.lives--; $('flash').style.opacity = .5; later(.25, () => { $('flash').style.opacity = 0; });
      banner(e.reason, run.lives > 0 ? `${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left` : 'No lives left', 'bad'); updateHud(); status();
      later(2.3, () => (run.lives > 0 ? loadLevel(false) : finish(false)));
      break;
    }
  }
}
view.onPop = (order) => { const now = performance.now(); if (state !== 'menu' && state !== 'over' && now - popAt > 35) { popAt = now; sound.play('pop', Math.min(10, order)); } };
view.onDrop = () => { const now = performance.now(); if (state !== 'menu' && state !== 'over' && now - crashAt > 60) { crashAt = now; sound.play('crash'); } };

/* The bot: plays the menu's background game, and the real one when a test or the promo asks. */
function botStep(dt) {
  if (game.status !== 'playing' || game.ball) return;
  if (bot.target == null) { bot.wait -= dt; if (bot.wait > 0) return; bot.target = botAngle(game); }
  const d = bot.target - aim, stepA = dt * 3.2;
  if (Math.abs(d) > stepA) { aim += Math.sign(d) * stepA; return; }
  aim = bot.target; game.fire(aim); bot.target = null; bot.wait = state === 'playing' ? .25 : .9;
}

/* ---------- the loop ---------- */
function frame(now) {
  if (state === 'destroyed') return;
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  if (state === 'playing' || state === 'menu' || state === 'over') {
    if (state === 'playing' && steer) { steerHeld += dt; aim = Math.max(MIN_ANGLE, Math.min(MAX_ANGLE, aim - steer * TURN * Math.min(1, .3 + steerHeld * 1.6) * dt)); }
    if (state !== 'playing' || auto) botStep(dt);
    game.update(dt);
    for (const e of game.events.splice(0)) onEvent(e);
    if (state === 'playing' && game.time <= 10 && Math.ceil(game.time) < lastTick) { lastTick = Math.ceil(game.time); sound.play('tick'); }
  } else game.events.length = 0;
  view.aim = aim; view.update(dt, state === 'menu' || state === 'over' ? 'demo' : state);
  for (const p of view.popups.splice(0)) { if (state === 'menu' || state === 'over') continue; const at = view.project(p.x, p.y), el = document.createElement('span'); el.className = 'pop ' + p.kind; el.textContent = p.text; el.style.left = at.x + 'px'; el.style.top = at.y + 'px'; $('pops').appendChild(el); setTimeout(() => el.remove(), 1000); }
  hudClock += dt; if (hudClock > .1) { hudClock = 0; if (inRun()) updateHud(); }
  sound.update();
  raf = requestAnimationFrame(frame);
}

/* ---------- wiring ---------- */
const on = (el, ev, fn, opts) => el.addEventListener(ev, fn, opts);
const setSteer = (dir) => { if (dir !== steer) { steer = dir; steerHeld = 0; } };
const keysDown = new Set();
on(document, 'keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return; sound.wake();
  if (k === 'p' || k === 'Escape') { if (state === 'playing') pause(); else if (state === 'paused' && settingsFromPause && k === 'Escape') { settingsFromPause = false; show('settings', false); show('pause'); } else if (state === 'paused') resume(); else for (const id of ['how', 'settings']) show(id, false); return; }
  if (state !== 'playing') { if ((k === 'Enter' || k === ' ') && state === 'menu' && $('how').hidden && $('settings').hidden) start(); return; }
  if (k === 'ArrowLeft' || k === 'a') { keysDown.add('l'); setSteer(-1); } else if (k === 'ArrowRight' || k === 'd') { keysDown.add('r'); setSteer(1); }
  else if (k === ' ' || k === 'ArrowUp' || k === 'w') fire(); else if (k === 's' || k === 'ArrowDown' || k === 'x') swap();
  else if (k === '1') power('bolt'); else if (k === '2') power('nova'); else if (k === '3') power('color'); else if (k === 'q') power();
});
on(document, 'keyup', (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; if (k === 'ArrowLeft' || k === 'a') keysDown.delete('l'); if (k === 'ArrowRight' || k === 'd') keysDown.delete('r'); setSteer(keysDown.has('l') ? -1 : keysDown.has('r') ? 1 : 0); });
// the field: move to aim, press and let go to fire (a finger aims while it is down)
let pressed = false;
const point = (e) => { const a = view.angleAt(e.clientX, e.clientY); if (a != null && state === 'playing' && !auto) aim = Math.max(MIN_ANGLE, Math.min(MAX_ANGLE, a)); };
on(canvas, 'pointermove', (e) => { if (e.pointerType === 'mouse' || pressed) point(e); });
on(canvas, 'pointerdown', (e) => { if (e.button > 0) return; sound.wake(); pressed = true; point(e); try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } });
on(canvas, 'pointerup', (e) => { if (!pressed) return; pressed = false; point(e); fire(); });
on(canvas, 'pointercancel', () => { pressed = false; });
on(canvas, 'contextmenu', (e) => { e.preventDefault(); swap(); });
for (const [id, fn] of [['bPlay', start], ['bAgain', start], ['bMenu', toMenu], ['bPause', pause], ['bResume', resume], ['bQuit', endRun], ['pSwap', swap],
  ['bHow', () => { sound.wake(); sound.play('ui'); show('how'); }], ['bSettings', () => { sound.wake(); sound.play('ui'); show('settings'); }], ['bPSettings', () => { sound.play('ui'); settingsFromPause = true; show('pause', false); show('settings'); }]]) on($(id), 'click', fn);   // settings takes the place of the pause panel
for (const b of document.querySelectorAll('.pwb[data-power]')) on(b, 'click', () => power(b.dataset.power));
for (const b of document.querySelectorAll('[data-close]')) on(b, 'click', () => { show('how', false); show('settings', false); if (settingsFromPause) { settingsFromPause = false; if (state === 'paused') show('pause'); } });   // Done brings the pause panel back
for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx'], ['oGuide', 'guide']]) on($(id), 'click', () => { prefs[k] = !prefs[k]; save(); applyPrefs(); sound.wake(); sound.play('ui'); });
// the game's own touch bar (when the site does not provide one)
const hold = (id, dir) => { const el = $(id); on(el, 'pointerdown', (e) => { e.preventDefault(); sound.wake(); el.classList.add('on'); setSteer(dir); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) on(el, ev, () => { el.classList.remove('on'); if (steer === dir) setSteer(0); }); };
hold('tLeft', -1); hold('tRight', 1);
on($('tFire'), 'pointerdown', (e) => { e.preventDefault(); fire(); }); on($('tSwap'), 'pointerdown', (e) => { e.preventDefault(); swap(); }); on($('tPower'), 'pointerdown', (e) => { e.preventDefault(); power(); });
function layoutTouch() {
  const own = matchMedia('(pointer: coarse)').matches && !siteControls && (state === 'playing' || state === 'card' || state === 'clear' || state === 'dead' || state === 'paused');
  if ($('bbTouch').hidden === own) { $('bbTouch').hidden = !own; $('app').classList.toggle('touchbar', own); }
}
setInterval(layoutTouch, 250);
on(window, 'message', (e) => {
  if (e.origin !== location.origin && location.origin !== 'null') return;
  const d = e.data; if (!d || d.source !== 'rarible-droid-host') return;
  if (d.command === 'start') { if (arming) beginRun(); }
  else if (d.command === 'deny') { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; }
  else if (d.command === 'site-controls') { siteControls = d.on !== false; layoutTouch(); }
  else if (d.command === 'aim') setSteer(d.dir < 0 ? -1 : d.dir > 0 ? 1 : 0);
  else if (d.command === 'fire') fire(); else if (d.command === 'swap') swap(); else if (d.command === 'power') power(typeof d.name === 'string' ? d.name : undefined);
  else if (d.command === 'pause') { if (state === 'playing') pause(); else if (state === 'paused') resume(); }
  else if (d.command === 'release') setSteer(0);
});
on(document, 'visibilitychange', () => { if (document.hidden && state === 'playing') pause(); });
on(window, 'blur', () => { setSteer(0); keysDown.clear(); });

window.BustABot = {
  version: '2.0.0', pause, resume,
  getState: () => ({ status: inRun() ? 'playing' : state === 'paused' ? 'paused' : state === 'over' ? 'over' : 'menu', score: run ? Math.max(run.score, inRun() || state === 'paused' ? game.score : 0) : 0, level: run ? run.level + 1 : 0, lives: run ? run.lives : 0, charges: game.charges, power: game.power, mode: state }),
  destroy: () => { state = 'destroyed'; cancelTimers(); cancelAnimationFrame(raf); sound.destroy(); view.destroy(); },
  // test hooks
  _: { get game() { return game; }, get run() { return run; }, get state() { return state; }, get view() { return view; },
    skip() { if (state === 'playing') { game.cells.clear(); game.ball = null; game.status = 'won'; game.events.push({ type: 'won', bonus: 0, time: game.time }); } },
    kill(reason = 'OVERRUN') { if (state === 'playing') game.lose(reason); },
    jump(level) { if (run) { run.level = level; loadLevel(true); } },
    auto(value) { auto = !!value; bot = { wait: .3, target: null }; } },
};

applyPrefs();
view.ready.then(() => { toMenu(); raf = requestAnimationFrame(frame); host('ready'); }).catch((e) => { $('loadMsg').textContent = 'The models could not be loaded: ' + e.message; });
