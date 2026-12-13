// Rariman: the run, the screens, the controls and the talk with the Rarible Droid page around the
// game. Rules are in engine.js, the picture in view.js, the sound in audio.js.
import { Game, LEVELS, ZONES, botPlay } from './engine.js';
import { View, PICK_NAMES } from './view.js';
import { RarimanSound } from './audio.js';
import glb from '../models.glb';

const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const embedded = /[?&]embed=1/.test(location.search) && window.parent !== window;
const coarse = matchMedia('(pointer: coarse)').matches;
const PREFS = 'rarible-droid-rariman3d-prefs', STATS = 'rarible-droid-rariman3d-stats';
const read = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } };
const prefs = read(PREFS, { sound: true, music: true, fx: true });
const stats = read(STATS, { best: 0, level: 0, runs: 0 });
const save = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); localStorage.setItem(STATS, JSON.stringify(stats)); } catch { /* private mode */ } };

const canvas = $('scene');
const sound = new RarimanSound();
let view;
try { view = new View(canvas, glb); } catch (e) { $('loadMsg').textContent = '3D could not start: ' + e.message; throw e; }

let state = 'loading';     // loading, menu, playing, paused, over
let game = new Game({ seed: 2026 });
let run = null;            // { score }: set while a run is on
let last = 0, raf = 0, hudClock = 0, arming = false, siteControls = false, auto = false, god = false, settingsFromPause = false;
let timers = [], sentScore = -1, reported = false, lastDot = 0;
const later = (seconds, fn) => { const id = setTimeout(() => { timers = timers.filter((t) => t !== id); fn(); }, seconds * 1000); timers.push(id); };
const cancelTimers = () => { timers.forEach(clearTimeout); timers = []; };

/* ---------- talking to the page around the game ---------- */
function host(event, detail = {}) {
  window.dispatchEvent(new CustomEvent('rariman:' + event, { detail }));
  if (embedded) window.parent.postMessage({ source: 'rarible-droid-rariman', version: 3, event, ...detail }, location.origin === 'null' ? '*' : location.origin);
}
function status() { host('status', { mode: state === 'playing' ? 'run' : state === 'paused' ? 'pause' : state === 'over' ? 'over' : 'menu', playing: state === 'playing', score: run ? run.score : 0, level: run ? game.level : 0 }); }

/* ---------- screens ---------- */
function toast(text) { const t = $('toast'); t.textContent = text; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); }
function banner(text, sub, kind = 'w', seconds = 1.7) { $('banner').innerHTML = `<div class="b ${kind}">${text}<span class="sub">${sub}</span></div>`; show('banner'); later(seconds, () => show('banner', false)); }
function menuStats() { $('sBest').textContent = fmt(stats.best); $('sSector').textContent = stats.level ? stats.level + ' / ' + LEVELS : '–'; $('sRuns').textContent = fmt(stats.runs); }
function applyPrefs() {
  sound.enabled = prefs.sound; sound.music = prefs.music; view.fx = prefs.fx;
  for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx']]) $(id).classList.toggle('on', prefs[k]);
}
/* The game that plays itself behind the menu. */
function demo() { game = new Game({ level: 1 + Math.floor(Math.random() * 5) * 6 + Math.floor(Math.random() * 3) }); view.load(game); game.start(); }
function toMenu() {
  cancelTimers(); state = 'menu'; run = null; arming = false;
  for (const id of ['hud', 'banner', 'results', 'pause', 'how', 'settings', 'loading']) show(id, false);
  $('bPlay').disabled = false; menuStats(); show('menu'); demo(); sound.setScene(0, false, false); status();
}
function start() {   // Play. Inside the site the page answers "start" (or "deny").
  if (arming || state === 'playing') return; sound.wake(); sound.play('ui');
  if (embedded) { arming = true; $('bPlay').disabled = true; $('bAgain').disabled = true; host('request-start'); setTimeout(() => { if (arming) { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; } }, 6000); return; }
  beginRun();
}
function intro() { banner(`MAZE ${game.level}`, `ZONE ${game.zone + 1} · ${ZONES[game.zone]}`, (game.level - 1) % 6 === 0 ? 'q' : 'w', 1.8); sound.play('ready'); }
function beginRun() {
  cancelTimers(); run = { score: 0 }; stats.runs++; save(); reported = false; sentScore = -1; arming = false;
  for (const id of ['menu', 'results', 'how', 'settings', 'banner', 'pause']) show(id, false);
  $('bPlay').disabled = false; $('bAgain').disabled = false;
  game = new Game({}); game.god = god; view.load(game); show('hud'); state = 'playing'; game.start(); updateHud(); intro();
  host('start', { level: 1 }); status(); sound.setScene(0, true, false); canvas.focus({ preventScroll: true });
}
function pause() {
  if (state !== 'playing') return; game.pause(); state = 'paused'; sound.pause();
  $('pCopy').textContent = `Maze ${game.level} of ${LEVELS} · ${fmt(game.score)} points · ${game.lives} ${game.lives === 1 ? 'life' : 'lives'} left`; show('pause'); status();
}
function resume() { if (state !== 'paused') return; settingsFromPause = false; show('pause', false); show('settings', false); game.start(); state = 'playing'; sound.wake(); sound.setScene(game.zone, true, game.fright > 0); canvas.focus({ preventScroll: true }); status(); }
function finish(won) {
  cancelTimers(); state = 'over';
  const score = game.score, level = game.level, zone = game.zone, bits = game.eaten, knocked = game.knocked;
  run.score = score; if (score > stats.best) stats.best = score; if (level > stats.level) stats.level = level; save();
  $('rTitle').textContent = won ? 'All thirty mazes clear' : 'Run over'; $('rSub').textContent = won ? 'COMPLETE' : `MAZE ${level} / ${LEVELS}`;
  $('rCopy').textContent = won ? 'Every bit collected, every zone cleared.' : `The bots got you in the ${ZONES[zone].toLowerCase()}.`;
  $('rGrid').innerHTML = `<div><b>${fmt(score)}</b>SCORE</div><div><b>${level}</b>MAZE</div><div><b>${fmt(bits)}</b>BITS</div><div><b>${fmt(knocked)}</b>BOTS OFFLINE</div>`;
  for (const id of ['hud', 'banner', 'pause', 'settings']) show(id, false);
  $('bAgain').disabled = false; show('results'); sound.setScene(zone, false, false);
  if (!reported) { reported = true; host('gameover', { score, level, won }); }
  status(); later(.1, () => { if (state === 'over') demo(); });
}
function endRun() { if (!run || state !== 'paused') return; show('pause', false); finish(false); }

/* ---------- the HUD ---------- */
function updateHud() {
  const g = game, p = g.player;
  $('hZone').textContent = `ZONE ${g.zone + 1} · ${ZONES[g.zone]}`; $('hName').textContent = `MAZE ${g.level}`;
  $('hBits').textContent = g.dotsLeft; $('hScore').textContent = fmt(g.score);
  $('hLives').firstElementChild.textContent = '●'.repeat(Math.max(0, g.lives)) || '–';
  $('hHopFill').style.width = (100 * (1 - p.hopCd / 3.2)) + '%'; $('hHop').style.opacity = p.hopCd > 0 ? .6 : 1;
  const power = g.fright > 0 ? 'BOTS TURNED' : p.turbo > 0 ? 'TURBO' : p.magnet > 0 ? 'MAGNET' : p.shield > 0 ? 'SHIELD' : ''; show('hPower', !!power); $('hPowerName').textContent = power;
  $('hMeterT').textContent = `MAZE ${g.level} / ${LEVELS}`; $('hMeterF').style.width = (100 * (1 - g.dotsLeft / Math.max(1, g.dotsAll))) + '%';
  if (run && state === 'playing' && g.score !== sentScore) { sentScore = g.score; run.score = g.score; host('score', { score: g.score, level: g.level }); }
}

/* ---------- the player's moves ---------- */
function steer(dx, dy) { if (state !== 'playing' || auto) return; sound.wake(); game.setDir(dx, dy); }
function hop() { if (state !== 'playing' || auto) return; sound.wake(); game.hop(); }
function onEvent(e) {
  view.handle(e);
  if (state !== 'playing') return;     // the game behind the menu is silent
  switch (e.type) {
    case 'dot': if (performance.now() - lastDot > 55) { lastDot = performance.now(); sound.play('dot'); } break;
    case 'core': sound.play('core'); sound.setScene(game.zone, true, true); toast('BOTS TURNED'); break;
    case 'knock': sound.play('knock', game.streak); break;
    case 'hop': sound.play('hop'); break;
    case 'over': sound.play('over'); break;
    case 'appear': sound.play('appear'); break;
    case 'pickup': sound.play('pickup'); toast(PICK_NAMES[e.kind]); break;
    case 'bolt': sound.play('bolt'); break;
    case 'freeze': sound.play('freeze'); break;
    case 'warn': sound.play('warn'); break;
    case 'strike': sound.play('strike'); break;
    case 'shield': sound.play('shield'); break;
    case 'release': sound.play('release'); break;
    case 'home': sound.play('home'); break;
    case 'life': sound.play('life'); toast('EXTRA LIFE'); break;
    case 'died': sound.play('died'); sound.setScene(game.zone, true, false); $('flash').style.opacity = .45; later(.2, () => { $('flash').style.opacity = 0; }); break;
    case 'again': sound.play('ready'); break;
    case 'clear': sound.play('clear'); toast(`MAZE ${e.level} CLEAR · +${fmt(e.bonus)}`); host('levelclear', { score: game.score, level: e.level }); break;
    case 'level': intro(); sound.setScene(e.zone, true, false); break;
    case 'won': sound.play('win'); later(3, () => finish(true)); break;
    case 'lost': sound.play('lose'); later(1.2, () => finish(false)); break;
  }
}

/* ---------- the loop ---------- */
let wasFright = false;
function frame(now) {
  if (state === 'destroyed') return;
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  if (state === 'playing' || state === 'menu' || state === 'over') {
    if (state !== 'playing' || auto) { botPlay(game, auto === 2 ? false : undefined); if (state !== 'playing' && game.status !== 'playing') demo(); }
    game.update(dt);
    for (const e of game.events.splice(0)) onEvent(e);
    if (state === 'playing') { const fr = game.fright > 0; if (fr !== wasFright) { wasFright = fr; sound.setScene(game.zone, true, fr); } }
  }
  view.update(dt, state);
  for (const p of view.popups.splice(0)) { if (state !== 'playing') continue; const at = view.project(p.x, p.y), el = document.createElement('span'); el.className = 'pop ' + p.kind; el.textContent = p.text; el.style.left = at.x + 'px'; el.style.top = at.y + 'px'; $('pops').appendChild(el); setTimeout(() => el.remove(), 1000); }
  hudClock += dt; if (hudClock > .1) { hudClock = 0; if (state === 'playing') updateHud(); }
  sound.update();
  raf = requestAnimationFrame(frame);
}

/* ---------- wiring ---------- */
const on = (el, ev, fn, opts) => el.addEventListener(ev, fn, opts);
const KEY = { ArrowRight: [1, 0], d: [1, 0], ArrowDown: [0, 1], s: [0, 1], ArrowLeft: [-1, 0], a: [-1, 0], ArrowUp: [0, -1], w: [0, -1] };
on(document, 'keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
  if (KEY[k]) { steer(KEY[k][0], KEY[k][1]); return; }
  if (e.repeat) return; sound.wake();
  if (k === 'p' || k === 'Escape') { if (state === 'playing') pause(); else if (state === 'paused' && settingsFromPause && k === 'Escape') { settingsFromPause = false; show('settings', false); show('pause'); } else if (state === 'paused') resume(); else for (const id of ['how', 'settings']) show(id, false); return; }
  if (state !== 'playing') { if ((k === 'Enter' || k === ' ') && state === 'menu' && $('how').hidden && $('settings').hidden) start(); return; }
  if (k === ' ' || k === 'Shift') hop();
});
// on the maze: a swipe steers, a tap hops
let drag = null;
on(canvas, 'pointerdown', (e) => { if (e.button > 0) return; sound.wake(); drag = { x: e.clientX, y: e.clientY, moved: false }; try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } });
on(canvas, 'pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return; if (Math.abs(dx) > Math.abs(dy)) steer(Math.sign(dx), 0); else steer(0, Math.sign(dy)); drag.x = e.clientX; drag.y = e.clientY; drag.moved = true; });
on(canvas, 'pointerup', () => { if (drag && !drag.moved) hop(); drag = null; });
on(canvas, 'pointercancel', () => { drag = null; });
on(canvas, 'contextmenu', (e) => e.preventDefault());
for (const [id, fn] of [['bPlay', start], ['bAgain', start], ['bMenu', toMenu], ['bPause', pause], ['bResume', resume], ['bQuit', endRun],
  ['bHow', () => { sound.wake(); sound.play('ui'); show('how'); }], ['bSettings', () => { sound.wake(); sound.play('ui'); show('settings'); }],
  ['bPSettings', () => { sound.play('ui'); settingsFromPause = true; show('pause', false); show('settings'); }]]) on($(id), 'click', fn);   // settings takes the place of the pause panel
for (const b of document.querySelectorAll('[data-close]')) on(b, 'click', () => { show('how', false); show('settings', false); if (settingsFromPause) { settingsFromPause = false; if (state === 'paused') show('pause'); } });   // Done brings the pause panel back
for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx']]) on($(id), 'click', () => { prefs[k] = !prefs[k]; save(); applyPrefs(); sound.wake(); sound.play('ui'); });
// the game's own touch bar (when the site does not provide one)
for (const [id, dx, dy] of [['tUp', 0, -1], ['tDown', 0, 1], ['tLeft', -1, 0], ['tRight', 1, 0]]) { const el = $(id); on(el, 'pointerdown', (e) => { e.preventDefault(); el.classList.add('on'); steer(dx, dy); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) on(el, ev, () => el.classList.remove('on')); }
on($('tHop'), 'pointerdown', (e) => { e.preventDefault(); hop(); });
function layoutTouch() {
  const own = coarse && !siteControls && (state === 'playing' || state === 'paused');
  if ($('bbTouch').hidden === own) { $('bbTouch').hidden = !own; $('app').classList.toggle('touchbar', own); }
}
setInterval(layoutTouch, 250);
on(window, 'message', (e) => {
  if (e.origin !== location.origin && location.origin !== 'null') return;
  const d = e.data; if (!d || d.source !== 'rarible-droid-host') return;
  if (d.command === 'start') { if (arming) beginRun(); }
  else if (d.command === 'deny') { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; }
  else if (d.command === 'site-controls') { siteControls = d.on !== false; layoutTouch(); }
  else if (d.command === 'dir') steer(Math.sign(Number(d.dx) || 0), Math.sign(Number(d.dy) || 0));
  else if (d.command === 'hop') hop();
  else if (d.command === 'pause') { if (state === 'playing') pause(); else if (state === 'paused') resume(); }
});
on(document, 'visibilitychange', () => { if (document.hidden && state === 'playing') pause(); });

window.Rariman = {
  version: '3.0.0', pause, resume,
  getState: () => ({ status: state === 'playing' ? 'playing' : state === 'paused' ? 'paused' : state === 'over' ? 'over' : 'menu', score: run ? (state === 'playing' || state === 'paused' ? game.score : run.score) : 0, level: run ? game.level : 0, mode: state }),
  destroy: () => { state = 'destroyed'; cancelTimers(); cancelAnimationFrame(raf); sound.destroy(); view.destroy(); },
  // test hooks
  _: { get game() { return game; }, get run() { return run; }, get state() { return state; }, get view() { return view; },
    auto(value, careful) { auto = value ? (careful ? 2 : 1) : 0; },      // careful: the pilot dodges the bots even when the hull is locked
    god(value) { god = !!value; game.god = god; },
    jump(level) { if (state !== 'playing') return; game.events.length = 0; game.loadLevel(level); },                 // straight to a maze
    give(kind) { if (state === 'playing') game.take(kind, game.player.x, game.player.y); },
    fresh(seed, level) { if (state !== 'playing') return; game = new Game({ seed, level }); game.god = god; view.load(game); game.start(); },   // a new game for a test or the promo
    kill() { if (state === 'playing') { game.god = false; game.lives = 1; game.player.shield = 0; if (game.phase !== 'play') game.phase = 'play'; game.die('test'); } } },
};

applyPrefs();
view.ready.then(() => { toMenu(); raf = requestAnimationFrame(frame); host('ready'); }).catch((e) => { $('loadMsg').textContent = 'The models could not be loaded: ' + e.message; });
