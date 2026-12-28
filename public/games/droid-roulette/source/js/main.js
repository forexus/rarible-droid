// Droid Roulette 3D: the menu, the heads-up display, and the glue between the Rarible Droid server
// (which runs the one shared wheel, draws every number and pays every chip) and the 3D scene.
// This page never picks a number: it shows what the server sends and asks the server to place chips.
import { Scene3D, SEAT_COLS } from './scene.js';
import { audio, unlock, play, setSfx, setMusic, rolling } from './audio.js';
import { BET, SPOTS, mult, label, colourOf, covers, PracticeWheel } from './rules.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const embedded = Q.has('embed') && window.parent !== window;
const manual = Q.has('manual') || Q.has('film');     // tests and filming step the clock by hand
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const scene = new Scene3D($('gl'));
let sim = 0;
const nowMs = () => (manual ? sim * 1000 : performance.now());
const S = { bridge: false, net: false, phase: '', spin: 0, mine: {}, others: [], order: [], points: 0, deadline: 0, of: 20000, pending: new Map(), manualView: '', lastTick: 0,
  practice: embedded ? null : new PracticeWheel(() => nowMs() / 1000), spunFor: -1, paidFor: -1, calledFor: -1, number: null, history: [], result: null, profile: { name: '' }, touch: false, tipT: 0, joinedAt: 0 };
window.DroidRoulette = { S, scene };
const coarse = matchMedia('(pointer: coarse)').matches;

// ---------- small helpers ----------
let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2800); }
function show(id, on = true) { $(id).hidden = !on; }
function banner(big, sub, hold = 2800) {
  if (big) { const b = $('bBig'); b.textContent = big; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
  if (sub !== undefined) { const s = $('bSub'); s.textContent = sub; s.classList.toggle('show', !!sub); clearTimeout(banner.t); if (sub) banner.t = setTimeout(() => s.classList.remove('show'), hold); }
}
const toSite = (msg) => { if (embedded) try { window.parent.postMessage(msg, location.origin); } catch (e) {} };
const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function status() { toSite({ channel: 'droid-roulette-status', show: S.net }); }
const colourName = (n) => ({ yellow: 'Yellow', black: 'Black', green: 'Green' }[colourOf(n)]);

// ---------- the wheel on the Rarible Droid server ----------
// The requests go through the site page around the game, which signs them as the member.
let askN = 0;
const asking = new Map();
function ask(action, body = {}) {
  if (S.practice) return Promise.resolve(S.practice.act(action, body));
  return new Promise((done) => {
    const id = ++askN; asking.set(id, done);
    toSite({ channel: 'droid-roulette-room', id, action, body });
    setTimeout(() => { if (asking.delete(id)) done({ ok: false, stale: true }); }, 9000);
  });
}
function usePractice() {
  S.practice = S.practice || new PracticeWheel(() => nowMs() / 1000); S.points = S.practice.points;
  $('sitSub').textContent = 'Practice wheel with play chips'; show('hLimit', false);
}
function poll() { if (!S.net || (document.hidden && !manual)) return; ask('state').then(take); }

async function sit() {
  unlock(); play('whoosh');
  if (embedded && !S.bridge && !S.practice) { toast('The table is not ready yet. Try again in a moment.'); toSite({ channel: 'droid-roulette-hello' }); return; }
  const view = await ask('here');
  if (!view || view.stale || (view.ok === false && !view.phase)) { toast((view && view.error) || 'The table did not answer. Try again.'); return; }
  S.net = true; S.phase = ''; S.spunFor = S.paidFor = S.calledFor = -1; S.mine = {}; S.order = []; S.pending.clear(); S.joinedAt = nowMs();
  show('menu', false); show('how', false); show('hud', true); scene.setDemo(false); setCam(''); status();
  take(view);
}
function leave() {
  if (!S.net) return;
  ask('away'); S.net = false; S.phase = ''; status(); rolling(0);
  scene.hover(null); scene.clearTable(); scene.setBets({}, []); scene.setDemo(true);
  show('hud', false); show('menu', true); $('gl').classList.remove('bet');
}

// What the table looks like now. Chips the player has just put down or taken back are kept as the
// player left them until the server has answered, so a slow answer never makes a chip blink.
function shownBets(bets) {
  const out = { ...bets };
  for (const [spot, p] of S.pending) { if (p.want) out[spot] = BET; else delete out[spot]; }
  return out;
}
function take(view) {
  if (!S.net || !view || view.stale) return;
  if (view.ok === false && !view.phase) { if (view.error) toast(String(view.error)); return; }
  if (view.error) toast(String(view.error));
  const prev = S.phase, phase = String(view.phase), ms = Number(view.ms != null ? view.ms : (view.left || 0) * 1000);
  S.phase = phase; S.spin = Number(view.spin) || 0; S.deadline = nowMs() + ms; S.of = Number(view.of) || { betting: 20000, spinning: 10000, payout: 5000 }[phase] || 20000;
  if (typeof view.points === 'number') S.points = view.points;
  S.history = Array.isArray(view.history) ? view.history.slice(0, 12) : []; S.result = view.result || null;
  const others = (Array.isArray(view.players) ? view.players : []).filter((p) => p && !p.you);
  if (phase === 'betting') {
    if (prev !== 'betting') {
      scene.clearTable(); S.order = Object.keys(view.bets || {}); S.pending.clear(); S.number = null; $('call').classList.remove('show');
      if (prev) { banner('', 'Place your bets', 2200); play('turn'); }
      setCam('');
    }
    S.mine = view.bets || {}; S.others = others;
    S.order = S.order.filter((s) => S.mine[s] || S.pending.get(s)?.want);
    scene.setBets(shownBets(S.mine), S.others);
  } else if (phase === 'spinning') {
    S.number = Number(view.number);
    if (S.spunFor !== S.spin) {
      S.spunFor = S.spin; S.pending.clear(); S.mine = view.bets || {}; S.others = others; scene.hover(null); hideTip();
      scene.setBets(S.mine, S.others, !prev);
      if (ms > 1700) { scene.spinTo(S.number, ms / 1000 - 0.9); banner('NO MORE BETS', ''); play('bell'); buzz(30); } else scene.rest(S.number);
      setCam('');
    }
  } else if (phase === 'payout') {
    S.number = Number(view.number);
    if (S.paidFor !== S.spin) {
      S.paidFor = S.spin; S.pending.clear(); scene.hover(null); hideTip();
      if (scene.ball.mode === 'spin' || scene.ball.n !== S.number) scene.rest(S.number);
      if (S.spunFor !== S.spin) scene.setBets({}, []);          // sat down after the ball had landed: nothing of ours is on the felt
      const mineWon = scene.settle(S.number);
      call(S.number); payout(mineWon); setCam('');
    }
  }
  hud(others);
}
// the number tile that pops up when the ball has landed
function call(n) {
  if (S.calledFor === S.spin && $('call').classList.contains('show')) return;
  S.calledFor = S.spin; const c = $('call'); c.textContent = n; c.className = 'c-' + colourOf(n); void c.offsetWidth; c.classList.add('show');
}
function payout(mineWon) {
  const r = S.result, n = S.number, mine = r && r.spin === S.spin && r.staked > 0;
  const what = `${n} ${colourName(n)}`;
  if (!mine) { banner('', `${what}`, 3200); play('street'); return; }
  if (r.won > 0) {
    const big = r.won >= 3000;
    banner(big ? 'BIG WIN' : 'YOU WIN', `${what} · +${fmt(r.won)} ${S.practice ? 'chips' : 'points'}${r.cut ? ' · daily limit reached' : ''}`, 4200);
    play(big ? 'bigwin' : 'win'); scene.celebrate(big); buzz(big ? [40, 60, 120] : 60);
    // what each winning chip paid, floating up from where it stands
    for (const spot of Object.keys(S.mine)) if (covers(spot, n)) {
      const p = scene.spotScreen(spot); if (!p || p.behind) continue;
      const el = document.createElement('div'); el.className = 'pay'; el.textContent = '+' + fmt(BET * (mult(spot) - 1)); el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.animationDelay = (Math.random() * 0.3).toFixed(2) + 's';
      $('pays').appendChild(el); setTimeout(() => el.remove(), 2600);
    }
  } else if (r.cut > 0) { banner('', `${what} · today's limit of 20,000 points from games is reached, so this win was not paid`, 4600); play('street'); }
  else { banner('', `${what} · no win this spin`, 3200); play('lose'); if (mineWon) play('chip'); }
}

// ---------- the heads-up display ----------
function hud(others) {
  const open = S.phase === 'betting', staked = BET * Object.keys(shownBets(S.mine)).length, unit = S.practice ? 'Play chips' : 'Balance';
  $('info').innerHTML = `<b>DROID ROULETTE</b> · ${S.practice ? 'Practice wheel' : `Spin ${S.spin + (open ? 1 : 0)}`} · ${others.length + 1} at the table`;
  $('mine').innerHTML = `${unit} <b>${fmt(S.points)}</b> · On the felt <b>${fmt(open || S.phase === 'spinning' ? staked : 0)}</b>`;
  const h = $('hist');
  h.innerHTML = S.history.length ? S.history.map((n) => `<span class="c-${colourOf(n)}">${n}</span>`).join('') : '<em>No spins yet: yours can be the first</em>';
  const rows = others.filter((p) => p.total > 0).slice(0, 6);
  $('players').innerHTML = rows.map((p, i) => `<div class="pl"><i style="background:${SEAT_COLS[1 + (others.indexOf(p) % (SEAT_COLS.length - 1))]}"></i><span>${esc(p.name)}</span><b>${fmt(p.total)}</b></div>`).join('');
  $('bUndo').disabled = !open || !S.order.length; $('bClear').disabled = !open || !staked; $('bRepeat').disabled = !open;
  $('gl').classList.toggle('bet', open);
  $('clock').classList.toggle('shut', !open); $('phase').classList.toggle('shut', S.phase === 'spinning');
}
function setCam(name) {
  if (name !== undefined) S.manualView = name;
  const v = S.manualView || (S.phase === 'spinning' ? 'wheel' : 'table');
  scene.setView(v);
  for (const [id, n] of [['vTable', 'table'], ['vWheel', 'wheel']]) { $(id).classList.toggle('on', v === n); $(id).setAttribute('aria-pressed', v === n); }
}

// ---------- placing chips ----------
function send(action, body, spots) {
  ask(action, body).then((view) => {
    for (const s of spots) S.pending.delete(s);
    if (view && !view.stale) take(view); else if (S.phase === 'betting') scene.setBets(shownBets(S.mine), S.others);
  });
}
function toggle(spot) {
  if (S.phase !== 'betting' || !SPOTS[spot]) return;
  unlock();
  const have = shownBets(S.mine)[spot];
  if (have) {
    S.pending.set(spot, { want: false }); S.order = S.order.filter((s) => s !== spot); play('fold'); send('unbet', { spot }, [spot]);
  } else {
    if (S.points < BET && (S.practice || S.points > 0 || nowMs() - S.joinedAt > 4000)) { toast(S.practice ? 'You are out of play chips.' : 'Not enough points for a 100-point chip.'); return; }
    S.pending.set(spot, { want: true }); S.order.push(spot); play('chip'); buzz(12); send('bet', { spot, amount: BET }, [spot]);
  }
  scene.setBets(shownBets(S.mine), S.others); hud(S.others);
}
function undo() { const spot = S.order[S.order.length - 1]; if (spot) toggle(spot); }
function clearAll() {
  if (S.phase !== 'betting') return; const spots = Object.keys(shownBets(S.mine)); if (!spots.length) return;
  for (const s of spots) S.pending.set(s, { want: false }); S.order = []; play('sweep'); send('clear', {}, spots);
  scene.setBets({}, S.others); hud(S.others);
}
function repeat() { if (S.phase !== 'betting') return; unlock(); play('chips'); ask('repeat').then((view) => { if (view && !view.stale) { take(view); if (!view.error) S.order = Object.keys(S.mine); hud(S.others); } }); }

function tipFor(spot, x, y) {
  const t = $('tip'); if (!spot) { hideTip(); return; }
  const m = mult(spot) - 1, mine = shownBets(S.mine)[spot];
  t.innerHTML = `${esc(label(spot))} · <b>pays ${m} to 1</b>${mine ? ' · tap to take back' : ''}`;
  const hw = t.offsetWidth / 2 + 8; t.style.left = Math.max(hw, Math.min(scene.w - hw, x)) + 'px'; t.style.top = Math.max(70, y) + 'px'; t.classList.add('show');
}
function hideTip() { $('tip').classList.remove('show'); }
const gl = $('gl');
let down = null;
// A mouse points and clicks. A finger hides what it touches, so it aims instead: press, slide until
// the glow and the label show the bet you want, and lift to put the chip down (slide off the layout to cancel).
const aim = (e) => {
  const mouse = e.pointerType === 'mouse', spot = scene.pick(e.clientX, e.clientY, mouse ? 0.02 : 0.027); scene.hover(spot);
  const rc = gl.getBoundingClientRect(); tipFor(spot, e.clientX - rc.left, e.clientY - rc.top - (mouse ? 0 : 34)); return spot;
};
gl.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY, id: e.pointerId }; S.touch = e.pointerType !== 'mouse';
  if (S.touch && S.net && S.phase === 'betting') { clearTimeout(S.tipT); aim(e); try { gl.setPointerCapture(e.pointerId); } catch (err) {} }
});
gl.addEventListener('pointermove', (e) => {
  if (!S.net || S.phase !== 'betting') return;
  if (e.pointerType === 'mouse' || (down && down.id === e.pointerId)) aim(e);
});
gl.addEventListener('pointercancel', () => { down = null; scene.hover(null); hideTip(); });
gl.addEventListener('pointerleave', () => { if (!S.touch) { scene.hover(null); hideTip(); } });
gl.addEventListener('pointerup', (e) => {
  if (!down || down.id !== e.pointerId) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), mouse = e.pointerType === 'mouse'; down = null;
  if (!S.net || (mouse && moved > 12)) return;
  if (S.phase !== 'betting') { if (S.phase === 'spinning') toast('No more bets: the ball is running.'); return; }
  const spot = scene.pick(e.clientX, e.clientY, mouse ? 0.02 : 0.027);
  if (!spot) { if (!mouse) { scene.hover(null); hideTip(); } return; }
  toggle(spot);
  if (!mouse) {   // leave the name of the bet up for a moment where the chip went down
    scene.hover(spot); const p = scene.spotScreen(spot); tipFor(spot, p.x, p.y - 30); clearTimeout(S.tipT); S.tipT = setTimeout(() => { scene.hover(null); hideTip(); }, 1400);
  }
});

// ---------- buttons ----------
const on = (id, fn) => $(id).addEventListener('click', () => { play('ui'); fn(); });
on('bSit', sit); on('bHow', () => { show('how', true); });
on('hBack', () => show('how', false)); on('iHelp', () => show('how', true));
on('iLeave', leave); on('bUndo', undo); on('bClear', clearAll); on('bRepeat', repeat);
on('vTable', () => setCam(S.manualView === 'table' ? '' : 'table')); on('vWheel', () => setCam(S.manualView === 'wheel' ? '' : 'wheel'));
function icons() { $('iMusic').style.opacity = audio.musicOn ? 1 : 0.4; $('iSfx').style.opacity = audio.on ? 1 : 0.4; $('iSfx').textContent = audio.on ? '🔊' : '🔇'; }
$('iMusic').addEventListener('click', () => { unlock(); setMusic(!audio.musicOn); icons(); });
$('iSfx').addEventListener('click', () => { unlock(); setSfx(!audio.on); icons(); });
addEventListener('keydown', (e) => {
  if (!S.net || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase();
  if (k === 'r' || k === ' ') { repeat(); e.preventDefault(); } else if (k === 'z' || k === 'backspace') { undo(); e.preventDefault(); } else if (k === 'c') clearAll();
  else if (k === 'w') setCam(S.manualView === 'wheel' ? '' : 'wheel'); else if (k === 'escape') show('how', false);
});
addEventListener('pointerdown', unlock, { once: true });

// The Rarible Droid site tells the game who is playing and what they hold, and carries the requests to the server.
addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || !ev.data) return;
  if (ev.data.channel === 'droid-roulette-room-view') { const done = asking.get(ev.data.id); if (done) { asking.delete(ev.data.id); done(ev.data.view || { ok: false, stale: true }); } return; }
  if (ev.data.channel === 'droid-roulette-points') { if (!S.practice && Number.isFinite(ev.data.points)) { S.points = Number(ev.data.points); if (S.net) hud(S.others); } return; }
  if (ev.data.channel !== 'droid-roulette-member') return;
  S.bridge = ev.data.rooms === true;
  if (!S.bridge && !S.practice) usePractice();   // a guest who has not verified: a wheel of their own, with play chips S.profile = { name: String(ev.data.name || '').slice(0, 24) };
  if (S.bridge && Number.isFinite(ev.data.points)) S.points = Number(ev.data.points);
});

// ---------- main loop ----------
scene.onSound = (name, v) => play(name, 0, v);
scene.onLand = (n) => { if (S.net) call(n); };
let last = performance.now();
function step(dt) {
  sim += dt;
  if (S.net) {
    const left = Math.max(0, S.deadline - nowMs()), fr = Math.min(1, left / S.of), sec = Math.ceil(left / 1000);
    $('clock').firstElementChild.style.transform = `scaleX(${fr.toFixed(3)})`; $('clock').classList.toggle('low', S.phase === 'betting' && left < 5000);
    $('phase').textContent = S.phase === 'betting' ? `Place your bets · ${sec}s` : S.phase === 'spinning' ? 'No more bets' : S.number != null ? `${S.number} ${colourName(S.number)}` : '';
    if (S.phase === 'betting' && sec <= 5 && sec > 0 && sec !== S.lastTick) play('tick'); S.lastTick = sec;
  }
  scene.update(dt);
  rolling(S.net ? scene.ball.speed : 0);
  if (S.net && $('call').classList.contains('show')) { const p = scene.wheelScreen(), c = $('call'); c.style.left = Math.max(50, Math.min(scene.w - 50, p.x)) + 'px'; c.style.top = Math.max(120, Math.min(scene.h - 220, p.y - 30)) + 'px'; c.style.visibility = scene.tall && scene.view !== 'wheel' ? 'hidden' : 'visible'; }
}
let fpsT = 0, fpsN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const real = (now - last) / 1000, dt = Math.min(Q.has('low') ? 0.5 : 0.1, real); last = now;
  step(dt); scene.render();
  // slow device: step the picture quality down until the game runs smoothly
  if (real < 1) { fpsT += real; fpsN++; }
  if (fpsT > 2.5) { const fps = fpsN / fpsT; fpsT = fpsN = 0; if (fps < 26 && scene.quality > 0 && !Q.has('hq') && !document.hidden) scene.setQuality(scene.quality - 1); }
}
// for tests and filming: move time on by hand and draw only when asked
window.DroidRoulette.step = (seconds, draw = true) => { let left = seconds; while (left > 1e-6) { const dt = Math.min(1 / 30, left); left -= dt; if (S.practice && S.net) take(S.practice.act('state')); step(dt); } if (draw) scene.render(); };
window.DroidRoulette.sit = sit; window.DroidRoulette.toggle = toggle;

// ---------- filming (used only to make the promo video: index.html?film) ----------
// An eight-second spin played to a script, with the camera on rails. DroidRoulette.film(t) advances
// to time t one frame at a time and returns that frame as a JPEG.
function filmKit() {
  const P = (x, y, z) => scene.camPos.clone().set(x, y, z), mix = (a, b, k) => a + (b - a) * k, sm = (x) => x * x * (3 - 2 * x);
  const mine = {}, others = [{ bets: {} }, { bets: {} }];
  const put = (t, who, spot) => [t, () => { (who < 0 ? mine : others[who].bets)[spot] = BET; scene.setBets(mine, others); }];
  const script = [
    put(0.15, -1, 'n17'), put(0.4, 0, 'red'), put(0.6, -1, 'sp-17-20'), put(0.8, 1, 'n8'), put(1.0, -1, 'cr-13'), put(1.2, 0, 'd3'), put(1.35, -1, 'black'), put(1.5, 1, 'sp-29-32'),
    put(1.65, -1, 'd2'), put(1.8, 0, 'n26'), put(1.95, -1, 'st-16'), put(2.1, 1, 'even'), put(2.2, -1, 'n32'),
    [2.3, () => scene.spinTo(17, 3.65)],
    [6.25, () => { scene.settle(17); scene.celebrate(true); }],
  ];
  const cam = (t) => {
    if (t < 2.4) { const k = sm(t / 2.4); return { pos: P(mix(0.15, 0.6, k), mix(1.3, 1.2, k), mix(1.02, 0.88, k)), tgt: P(mix(0.35, 0.5, k), 0.76, -0.05), fov: 40 }; }
    if (t < 6.2) { const k = sm((t - 2.4) / 3.8), a = mix(0.25, 1.0, k), r = mix(1.0, 0.7, k); return { pos: P(-0.98 + Math.sin(a) * r, mix(1.5, 1.24, k), Math.cos(a) * r), tgt: P(-0.98, 0.8, 0), fov: 38 }; }
    const k = sm((t - 6.2) / 1.8); return { pos: P(mix(0.55, 0.35, k), mix(1.2, 1.55, k), mix(0.75, 1.35, k)), tgt: P(mix(0.36, 0.3, k), 0.77, mix(-0.1, 0, k)), fov: 40 };
  };
  let at = 0, next = 0, started = false;
  return (t, render = true) => {
    if (!started) {
      started = true;
      for (const id of ['menu', 'hud', 'how', 'toast', 'load']) show(id, false);
      scene.setDemo(false); scene.rest(5); scene.setBets({}, []);
      // the left third of the picture is left for the title, so the action is framed to the right
      scene.camera.setViewOffset(scene.w * 1.34, scene.h, 0, 0, scene.w, scene.h);
    }
    const dt = 1 / 30;
    while (at < t - 1e-6) {
      while (next < script.length && script[next][0] <= at + 1e-6) script[next++][1]();
      scene.filmCam = cam(at); scene.update(dt); at += dt;
    }
    if (!render) return '';
    scene.render(); return $('gl').toDataURL('image/jpeg', 0.92);
  };
}

(async () => {
  await scene.init();
  if (Q.has('film')) { scene.resize(); window.DroidRoulette.film = filmKit(); show('load', false); return; }
  if (S.practice) usePractice();
  addEventListener('resize', () => scene.resize());
  if (window.ResizeObserver) new ResizeObserver(() => scene.resize()).observe($('gl'));
  icons();
  if (!manual) { requestAnimationFrame(frame); setInterval(poll, S.practice ? 100 : 450); }
  $('load').style.opacity = 0; setTimeout(() => show('load', false), 500);
  toSite({ channel: 'droid-roulette-hello' }); status();
})().catch((e) => { $('load').textContent = 'COULD NOT START 3D'; console.error(e); });
