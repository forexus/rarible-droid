// Orbit Rush: the run, the screens, the controls and the talk with the Rarible Droid page around
// the game. Rules are in engine.js, the picture in view.js, the sound in audio.js.
import { Game, WAVES, ZONES, WEAPONS, botInput, turnTo } from './engine.js';
import { View } from './view.js';
import { OrbitSound } from './audio.js';
import glb from '../models.glb';

const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const embedded = /[?&]embed=1/.test(location.search) && window.parent !== window;
const coarse = matchMedia('(pointer: coarse)').matches;
const PREFS = 'rarible-droid-orbit-rush-prefs', STATS = 'rarible-droid-orbit-rush-stats';
const read = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } };
const prefs = read(PREFS, { sound: true, music: true, fx: true, auto: coarse });
const stats = read(STATS, { best: 0, wave: 0, runs: 0 });
const save = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); localStorage.setItem(STATS, JSON.stringify(stats)); } catch { /* private mode */ } };

const canvas = $('scene');
const sound = new OrbitSound();
let view;
try { view = new View(canvas, glb); } catch (e) { $('loadMsg').textContent = '3D could not start: ' + e.message; throw e; }

let state = 'loading';     // loading, menu, playing, paused, over
let game = new Game({ seed: 2026 });
let run = null;            // { score }: set while a run is on
let last = 0, raf = 0, hudClock = 0, arming = false, siteControls = false, auto = false, god = false, settingsFromPause = false;
let timers = [], sentScore = -1, reported = false, lastHit = 0, sentBombs = -1;
const keys = { left: false, right: false, up: false, down: false, fire: false }, pad = { turn: 0, thrust: false, fire: false };
let steer = null;          // the spot a finger or the mouse button is holding on the field
const later = (seconds, fn) => { const id = setTimeout(() => { timers = timers.filter((t) => t !== id); fn(); }, seconds * 1000); timers.push(id); };
const cancelTimers = () => { timers.forEach(clearTimeout); timers = []; };
const release = () => { for (const k in keys) keys[k] = false; pad.turn = 0; pad.thrust = pad.fire = false; steer = null; };

/* ---------- talking to the page around the game ---------- */
function host(event, detail = {}) {
  window.dispatchEvent(new CustomEvent('orbitrush:' + event, { detail }));
  if (embedded) window.parent.postMessage({ source: 'rarible-droid-orbit-rush', version: 3, event, ...detail }, location.origin === 'null' ? '*' : location.origin);
}
function status() { host('status', { mode: state === 'playing' ? 'run' : state === 'paused' ? 'pause' : state === 'over' ? 'over' : 'menu', playing: state === 'playing', score: run ? run.score : 0, level: run ? game.wave : 0, bombs: run ? game.bombs : 0 }); }

/* ---------- screens ---------- */
function toast(text) { const t = $('toast'); t.textContent = text; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); }
function banner(text, sub, kind = 'w', seconds = 1.7) { $('banner').innerHTML = `<div class="b ${kind}">${text}<span class="sub">${sub}</span></div>`; show('banner'); later(seconds, () => show('banner', false)); }
function menuStats() { $('sBest').textContent = fmt(stats.best); $('sSector').textContent = stats.wave ? stats.wave + ' / ' + WAVES : '–'; $('sRuns').textContent = fmt(stats.runs); }
function applyPrefs() {
  sound.enabled = prefs.sound; sound.music = prefs.music; view.fx = prefs.fx;
  for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx'], ['oAuto', 'auto']]) $(id).classList.toggle('on', prefs[k]);
}
/* A field the size of the screen: wide on a desktop, tall on a phone. */
let pinned = null;
function fieldSize() { if (pinned) return pinned; const a = clamp((canvas.clientWidth || 16) / (canvas.clientHeight || 9), .5, 2.2), w = Math.sqrt(560 * a); return { w: Math.round(w * 10) / 10, h: Math.round(w / a * 10) / 10 }; }
/* The game that plays itself behind the menu. */
function demo() { game = new Game({ ...fieldSize(), wave: 2 + Math.floor(Math.random() * 4) * 6 }); game.god = true; game.weapon = ['twin', 'spread', 'arc', 'seeker'][Math.floor(Math.random() * 4)]; game.level = 2; game.weaponT = 999; view.load(game); game.start(); }
function toMenu() {
  cancelTimers(); state = 'menu'; run = null; arming = false; release();
  for (const id of ['hud', 'banner', 'results', 'pause', 'how', 'settings', 'loading']) show(id, false);
  $('bPlay').disabled = false; menuStats(); show('menu'); demo(); sound.setScene(0, false, false); sound.thrust(false); status();
}
function start() {   // Launch. Inside the site the page takes the stake first and answers "start" (or "deny").
  if (arming || state === 'playing') return; sound.wake(); sound.play('ui');
  if (embedded) { arming = true; $('bPlay').disabled = true; $('bAgain').disabled = true; host('request-start'); setTimeout(() => { if (arming) { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; } }, 6000); return; }
  beginRun();
}
function beginRun() {
  cancelTimers(); run = { score: 0 }; stats.runs++; save(); reported = false; sentScore = -1; sentBombs = -1; arming = false; release();
  for (const id of ['menu', 'results', 'how', 'settings', 'banner', 'pause']) show(id, false);
  $('bPlay').disabled = false; $('bAgain').disabled = false;
  game = new Game(fieldSize()); game.god = god; view.load(game); show('hud'); state = 'playing'; game.start(); updateHud();
  host('start', { level: 1 }); status(); sound.setScene(0, true, false); canvas.focus({ preventScroll: true });
}
function pause() {
  if (state !== 'playing') return; game.pause(); state = 'paused'; release(); sound.pause();
  $('pCopy').textContent = `Wave ${game.wave} of ${WAVES} · ${fmt(game.score)} points · ${game.lives} ${game.lives === 1 ? 'ship' : 'ships'} left`; show('pause'); status();
}
function resume() { if (state !== 'paused') return; settingsFromPause = false; show('pause', false); show('settings', false); game.start(); state = 'playing'; sound.wake(); sound.setScene(game.zone, true, !!game.boss); canvas.focus({ preventScroll: true }); status(); }
function finish(won) {
  cancelTimers(); state = 'over'; release(); sound.thrust(false);
  const score = game.score, wave = game.wave, kills = game.kills, combo = game.best, zone = game.zone;
  run.score = score; if (score > stats.best) stats.best = score; if (wave > stats.wave) stats.wave = wave; save();
  $('rTitle').textContent = won ? 'All thirty waves clear' : 'Hull lost'; $('rSub').textContent = won ? 'COMPLETE' : `WAVE ${wave} / ${WAVES}`;
  $('rCopy').textContent = won ? 'Five zones, five bosses. The orbit is yours.' : `Lost in the ${ZONES[zone].toLowerCase()}.`;
  $('rGrid').innerHTML = `<div><b>${fmt(score)}</b>SCORE</div><div><b>${wave}</b>WAVE</div><div><b>${fmt(kills)}</b>KILLS</div><div><b>×${combo}</b>BEST COMBO</div>`;
  for (const id of ['hud', 'banner', 'pause', 'settings']) show(id, false);
  $('bAgain').disabled = false; show('results'); sound.setScene(zone, false, false);
  if (!reported) { reported = true; host('gameover', { score, level: wave, won }); }
  status(); later(.1, () => { if (state === 'over') demo(); });
}
function endRun() { if (!run || state !== 'paused') return; show('pause', false); finish(false); }

/* ---------- the HUD ---------- */
function updateHud() {
  const g = game;
  $('hZone').textContent = `ZONE ${g.zone + 1} · ${ZONES[g.zone]}`; $('hName').textContent = g.spec ? g.spec.name : 'WAVE 1';
  $('hScore').textContent = fmt(g.score); $('hMult').textContent = '×' + g.mult; $('hMult').classList.toggle('hot', g.mult > 1);
  $('hLives').firstElementChild.textContent = '▲'.repeat(Math.max(0, g.lives)) || '–'; $('hBombs').firstElementChild.textContent = '●'.repeat(g.bombs) || '–';
  $('hGunName').textContent = WEAPONS[g.weapon].name + (g.level > 1 ? ' ×' + g.level : ''); $('hGunFill').style.width = (g.weapon === 'bolt' ? 0 : clamp(g.weaponT / 16, 0, 1) * 100) + '%';
  $('hMeterT').textContent = `WAVE ${g.wave} / ${WAVES}`; $('hMeterF').style.width = (100 * (g.wave - 1) / WAVES) + '%';
  show('bossBar', !!g.boss); if (g.boss) $('bossFill').style.width = (100 * Math.max(0, g.boss.hp) / g.boss.max) + '%';
  if (run && state === 'playing') { if (g.score !== sentScore) { sentScore = g.score; run.score = g.score; host('score', { score: g.score, level: g.wave }); } if (g.bombs !== sentBombs) { sentBombs = g.bombs; status(); } }
}

/* ---------- flying ---------- */
function readInput() {
  const I = game.input, s = game.ship;
  if (auto) { const b = botInput(game); Object.assign(I, b); if (b.bomb) game.bomb(); return; }
  let turn = (keys.left ? 1 : 0) - (keys.right ? 1 : 0) + pad.turn, thrust = keys.up || pad.thrust, fire = keys.fire || pad.fire || prefs.auto;
  if (steer) {   // a finger (or the mouse button) held on the field: face that spot and fly to it
    const dx = steer.x - s.x, dy = steer.y - s.y, d = Math.hypot(dx, dy), diff = turnTo(Math.atan2(dy, dx) - s.a);
    if (d > .6) turn = clamp(diff * 6, -1, 1); thrust = thrust || (d > 2.4 && Math.abs(diff) < .8); fire = true;
  }
  I.turn = clamp(turn, -1, 1); I.thrust = thrust; I.brake = keys.down; I.fire = fire;
}
function bomb() { if (state !== 'playing' || auto) return; sound.wake(); if (!game.bomb()) toast('NO BOMBS'); }
function onEvent(e) {
  view.handle(e);
  if (state !== 'playing') return;     // the game behind the menu is silent
  switch (e.type) {
    case 'fire': sound.play('w-' + e.weapon); break;
    case 'hit': if (performance.now() - lastHit > 60) { lastHit = performance.now(); sound.play('hit'); } break;
    case 'rock': sound.play(e.kind === 'crystal' ? 'crystal' : 'rock', e.size); break;
    case 'foe': sound.play('foe'); break;
    case 'explode': sound.play('explode'); break;
    case 'eshot': sound.play('eshot'); break;
    case 'saucer': sound.play('saucer'); break;
    case 'comet': sound.play('comet'); break;
    case 'mine-arm': sound.play('mine'); break;
    case 'pickup': sound.play(e.kind === 'life' ? 'life' : e.level > 1 && WEAPONS[e.kind] ? 'levelup' : 'pickup'); break;
    case 'weapon-end': sound.play('weapon-end'); break;
    case 'combo': if (e.mult > 1) sound.play('combo', e.mult); break;
    case 'shield-hit': sound.play('shield-hit'); break;
    case 'died': sound.play('died'); sound.thrust(false); $('flash').style.opacity = .45; later(.2, () => { $('flash').style.opacity = 0; }); break;
    case 'respawn': sound.play('respawn'); break;
    case 'life': sound.play('life'); toast('EXTRA SHIP'); break;
    case 'bomb': sound.play('megabomb'); break;
    case 'boss': sound.play('alarm'); break;
    case 'boss-hit': if (performance.now() - lastHit > 70) { lastHit = performance.now(); sound.play('boss-hit'); } break;
    case 'boss-attack': case 'boss-launch': sound.play('boss-attack'); break;
    case 'berserk': sound.play('boss-berserk'); toast('IT IS ANGRY'); break;
    case 'charge': sound.play('beam-charge'); break;
    case 'beam': sound.play('beam'); break;
    case 'boss-dead': sound.play('boss-dead'); sound.setScene(game.zone, true, false); break;
    case 'waveclear': sound.play('wave'); toast(`WAVE ${e.wave} CLEAR · +${fmt(e.bonus)}`); host('levelclear', { score: game.score, level: e.wave }); break;
    case 'wave': sound.setScene(e.zone, true, e.boss >= 0); if (e.boss >= 0) banner('WARNING', e.name, 'e', 2.2); else if (e.newZone) banner(ZONES[e.zone], `ZONE ${e.zone + 1} · WAVE ${e.wave}`, 'q', 2); else banner(`WAVE ${e.wave}`, ZONES[e.zone], 'w', 1.3); break;
    case 'won': sound.play('win'); later(3, () => finish(true)); break;
    case 'lost': sound.play('lose'); later(2.4, () => finish(false)); break;
  }
}

/* ---------- the loop ---------- */
function frame(now) {
  if (state === 'destroyed') return;
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  if (state === 'playing' || state === 'menu' || state === 'over') {
    if (state === 'playing') readInput(); else { const b = botInput(game); Object.assign(game.input, b); if (game.status !== 'playing') demo(); }
    game.update(dt);
    for (const e of game.events.splice(0)) onEvent(e);
    if (state === 'playing') sound.thrust(game.input.thrust && game.ship.alive);
  }
  view.update(dt, state);
  for (const p of view.popups.splice(0)) { if (state !== 'playing') continue; const at = view.project(p.x, p.y), el = document.createElement('span'); el.className = 'pop ' + p.kind; el.textContent = p.text; el.style.left = at.x + 'px'; el.style.top = at.y + 'px'; $('pops').appendChild(el); setTimeout(() => el.remove(), 1000); }
  hudClock += dt; if (hudClock > .1) { hudClock = 0; if (state === 'playing') updateHud(); }
  sound.update();
  raf = requestAnimationFrame(frame);
}

/* ---------- wiring ---------- */
const on = (el, ev, fn, opts) => el.addEventListener(ev, fn, opts);
const KEY = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', ' ': 'fire' };
on(document, 'keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
  if (KEY[k]) keys[KEY[k]] = state === 'playing';
  if (e.repeat) return; sound.wake();
  if (k === 'p' || k === 'Escape') { if (state === 'playing') pause(); else if (state === 'paused' && settingsFromPause && k === 'Escape') { settingsFromPause = false; show('settings', false); show('pause'); } else if (state === 'paused') resume(); else for (const id of ['how', 'settings']) show(id, false); return; }
  if (state !== 'playing') { if ((k === 'Enter' || k === ' ') && state === 'menu' && $('how').hidden && $('settings').hidden) start(); return; }
  if (k === 'b' || k === 'Shift') bomb();
});
on(document, 'keyup', (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; if (KEY[k]) keys[KEY[k]] = false; });
// a finger or the mouse button held on the field steers the ship there
const spot = (e) => { const p = view.pointAt(e.clientX, e.clientY); return p ? { x: p[0], y: p[1] } : null; };
on(canvas, 'pointerdown', (e) => { if (e.button > 0 || state !== 'playing') return; sound.wake(); steer = spot(e); try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } });
on(canvas, 'pointermove', (e) => { if (steer) steer = spot(e) || steer; });
for (const ev of ['pointerup', 'pointercancel']) on(canvas, ev, () => { steer = null; });
on(canvas, 'contextmenu', (e) => { e.preventDefault(); bomb(); });
for (const [id, fn] of [['bPlay', start], ['bAgain', start], ['bMenu', toMenu], ['bPause', pause], ['bResume', resume], ['bQuit', endRun],
  ['bHow', () => { sound.wake(); sound.play('ui'); show('how'); }], ['bSettings', () => { sound.wake(); sound.play('ui'); show('settings'); }],
  ['bPSettings', () => { sound.play('ui'); settingsFromPause = true; show('pause', false); show('settings'); }]]) on($(id), 'click', fn);   // settings takes the place of the pause panel
for (const b of document.querySelectorAll('[data-close]')) on(b, 'click', () => { show('how', false); show('settings', false); if (settingsFromPause) { settingsFromPause = false; if (state === 'paused') show('pause'); } });   // Done brings the pause panel back
for (const [id, k] of [['oSound', 'sound'], ['oMusic', 'music'], ['oFx', 'fx'], ['oAuto', 'auto']]) on($(id), 'click', () => { prefs[k] = !prefs[k]; save(); applyPrefs(); sound.wake(); sound.play('ui'); });
// the game's own touch bar (when the site does not provide one)
const hold = (id, down, up) => { const el = $(id); on(el, 'pointerdown', (e) => { e.preventDefault(); sound.wake(); el.classList.add('on'); down(); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) on(el, ev, () => { el.classList.remove('on'); up(); }); };
hold('tLeft', () => { pad.turn = 1; }, () => { if (pad.turn === 1) pad.turn = 0; }); hold('tRight', () => { pad.turn = -1; }, () => { if (pad.turn === -1) pad.turn = 0; });
hold('tThrust', () => { pad.thrust = true; }, () => { pad.thrust = false; }); hold('tFire', () => { pad.fire = true; }, () => { pad.fire = false; });
on($('tBomb'), 'pointerdown', (e) => { e.preventDefault(); bomb(); });
function layoutTouch() {
  const own = coarse && !siteControls && (state === 'playing' || state === 'paused');
  if ($('bbTouch').hidden === own) { $('bbTouch').hidden = !own; $('app').classList.toggle('touchbar', own); }
}
setInterval(layoutTouch, 250);
/* The field always has the shape of the screen: it is re-fitted when the bar appears or the phone is turned. */
setInterval(() => {
  if (state === 'loading' || state === 'destroyed') return; const f = fieldSize(); if (Math.abs(f.w - game.w) < .3 && Math.abs(f.h - game.h) < .3) return;
  game.w = f.w; game.h = f.h; for (const list of [game.rocks, game.foes, game.shots, game.eshots, game.drops, [game.ship]]) for (const o of list) { o.x = clamp(o.x, -f.w, f.w); o.y = clamp(o.y, -f.h, f.h); game.wrap(o); }
  view.setField(f.w, f.h);
}, 300);
on(window, 'message', (e) => {
  if (e.origin !== location.origin && location.origin !== 'null') return;
  const d = e.data; if (!d || d.source !== 'rarible-droid-host') return;
  if (d.command === 'start') { if (arming) beginRun(); }
  else if (d.command === 'deny') { arming = false; $('bPlay').disabled = false; $('bAgain').disabled = false; }
  else if (d.command === 'site-controls') { siteControls = d.on !== false; layoutTouch(); }
  else if (d.command === 'turn') pad.turn = d.dir > 0 ? 1 : d.dir < 0 ? -1 : 0;
  else if (d.command === 'thrust') pad.thrust = d.on === true && state === 'playing';
  else if (d.command === 'fire') pad.fire = d.on === true && state === 'playing';
  else if (d.command === 'bomb') bomb();
  else if (d.command === 'pause') { if (state === 'playing') pause(); else if (state === 'paused') resume(); }
  else if (d.command === 'release') release();
});
on(document, 'visibilitychange', () => { if (document.hidden && state === 'playing') pause(); });
on(window, 'blur', release);

window.OrbitRush = {
  version: '3.0.0', pause, resume,
  getState: () => ({ status: state === 'playing' ? 'playing' : state === 'paused' ? 'paused' : state === 'over' ? 'over' : 'menu', score: run ? (state === 'playing' || state === 'paused' ? game.score : run.score) : 0, level: run ? game.wave : 0, mode: state }),
  destroy: () => { state = 'destroyed'; cancelTimers(); cancelAnimationFrame(raf); sound.destroy(); view.destroy(); },
  // test hooks
  _: { get game() { return game; }, get run() { return run; }, get state() { return state; }, get view() { return view; }, keys, pad,
    auto(value) { auto = !!value; if (!auto) release(); },
    god(value) { god = !!value; game.god = god; },
    // straight to a wave, on a clean field
    jump(wave) { if (state !== 'playing') return; for (const k of ['rocks', 'foes', 'eshots', 'shots', 'drops']) game[k].length = 0; game.boss = null; game.events.length = 0; view.boss.visible = false; game.beginWave(wave); },
    field(w, h) { pinned = w ? { w, h } : null; },     // a fixed field, for filming
    give(kind, level = 1) { game.weapon = kind; game.level = level; game.weaponT = 16; },
    // a new field for a test or the promo
    fresh(seed, wave, size) { if (state !== 'playing') return; game = new Game({ seed, wave, ...(size || fieldSize()) }); game.god = god; view.load(game); game.start(); },
    kill() { if (state === 'playing') { game.god = false; game.lives = 1; game.ship.inv = 0; game.ship.shield = 0; game.hurt(); } } },
};

applyPrefs();
view.ready.then(() => { toMenu(); raf = requestAnimationFrame(frame); host('ready'); }).catch((e) => { $('loadMsg').textContent = 'The models could not be loaded: ' + e.message; });
