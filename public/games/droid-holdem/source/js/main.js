// Droid Hold'em 3D: menus, the heads-up display, and the glue between the table host, the
// network and the 3D scene.
import * as THREE from 'three';
import { Scene3D } from './scene.js';
import { Host, TURN_MS } from './host.js';
import { Sealer, soloTransport, playroomTransport, localTransport } from './net.js';
import { evaluate, RANKS } from './poker.js';
import { audio, unlock, play, setSfx, setMusic } from './audio.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const embedded = Q.has('embed') && window.parent !== window;
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const scene = new Scene3D($('gl'));
const S = { net: null, host: null, sealer: null, pub: null, pubKey: '', my: null, mySeat: -1, lastEv: 0, deadline: 0, joined: false, sent: false, profile: { name: '', av: '' }, lastTick: 0, turnFor: '' };
window.DroidHoldem = { S, scene };

// ---------- small helpers ----------
let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function show(id, on = true) { $(id).hidden = !on; }
function banner(big, sub, hold = 2600) {
  if (big) { const b = $('bBig'); b.textContent = big; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
  if (sub !== undefined) { const s = $('bSub'); s.textContent = sub; s.classList.toggle('show', !!sub); clearTimeout(banner.t); if (sub) banner.t = setTimeout(() => s.classList.remove('show'), hold); }
}
const toSite = (msg) => { if (embedded) try { window.parent.postMessage(msg, location.origin); } catch (e) {} };

// ---------- the table shown behind the menu ----------
function demoPub() {
  const names = ['Sprocket', 'Vega', 'Null', 'Pixel', 'Cobalt', 'Hex', 'Ratchet', 'Echo'], cols = ['#fbf000', '#38e8ff', '#ff4d6d', '#7cff6b', '#b388ff', '#ff9f1c', '#ff6ad5', '#e8ecf4'];
  return { v: 0, hand: 0, street: 'idle', button: 0, sb: 50, bb: 100, board: [], pot: 0, toAct: -1, left: 0, turnMs: TURN_MS, curBet: 0, L: null, seats: names.map((n, i) => ({ id: 'd' + i, name: n, bot: true, col: cols[i], stack: 6000 + ((i * 3700) % 9000), bet: 0, put: 0, folded: false, allin: false, inHand: false, last: '', cards: null })), ev: [], result: null };
}

// ---------- joining and leaving ----------
async function start(kind, opts = {}) {
  unlock(); play('whoosh');
  show('menu', false); show('online', false);
  try {
    S.sealer = S.sealer || await new Sealer().init();
    S.net = kind === 'solo' ? soloTransport() : kind === 'local' ? await localTransport(opts.room || 'test') : await playroomTransport(opts.code);
  } catch (e) { toast('Could not connect. Please try again.'); toMenu(); return; }
  S.bots = opts.bots !== false; S.pub = null; S.pubKey = ''; S.my = null; S.lastEv = 0; S.joined = false; S.online = kind !== 'solo';
  S.net.setMine('pk', S.sealer.pub); S.net.setMine('p', { name: S.profile.name || 'Player', av: S.profile.av || '' });
  scene.mode = 'table'; scene.setView(-1);
  scene.sync({ ...demoPub(), seats: new Array(8).fill(null) }, null, true);
  show('hud'); status();
  $('plates').innerHTML = ''; plates.length = 0;
}
function toMenu() {
  if (S.host) { S.host.stop(); S.host = null; }
  if (S.net) { try { S.net.leave(); } catch (e) {} S.net = null; }
  S.pub = null; scene.mode = 'menu'; scene.mySeat = -2; scene.setView(-1); scene.sync(demoPub(), null, true); scene.active = -1;
  show('hud', false); show('menu'); status();
  if (/[#&]r=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
}
function status() { toSite({ channel: 'droid-holdem-status', show: !!S.net }); }
function inviteLink() {
  const code = S.net.roomCode();
  const base = embedded ? location.origin + '/play/droid-holdem' : location.href.split('#')[0];
  return base + '#r=R' + code;
}

// ---------- what the host publishes ----------
function poll() {
  const net = S.net; if (!net) return;
  if (net.isHost() && !S.host) S.host = new Host(net, S.sealer, { bots: S.bots, recover: S.pub, fast: Q.has('fast') });
  if (!net.isHost() && S.host) { S.host.stop(); S.host = null; }
  const pub = net.getShared('t'); if (!pub) return;
  const key = pub.hid + ':' + pub.v;
  if (key !== S.pubKey) { S.pubKey = key; onPub(pub); }
  // my own two cards
  if (S.pub && S.pub.hand && (!S.my || S.my.h !== S.pub.hand)) {
    if (S.host && S.host.mine && S.host.mine.h === S.pub.hand) { S.my = S.host.mine; redraw(); }
    else { const hc = net.getShared('hc'); if (hc && hc.h === S.pub.hand && hc.c[net.me()] && S.opening !== hc.h) { S.opening = hc.h; S.sealer.open(hc.hk, hc.c[net.me()], hc.h).then((cards) => { S.my = { h: hc.h, cards }; redraw(); }).catch(() => {}); } }
  }
}
function redraw() { if (!S.pub) return; const my = S.my && S.my.h === S.pub.hand ? S.my.cards : null; for (const [name, delay] of scene.sync(S.pub, my) || []) play(name, delay); hud(); }
function onPub(pub) {
  const prev = S.pub; S.pub = pub; S.sent = false;
  S.deadline = performance.now() + pub.left;
  const seat = pub.seats.findIndex((s) => s && s.id === S.net.me());
  if (seat !== S.mySeat || scene.mySeat !== seat) { S.mySeat = seat; scene.setView(seat); }
  if (!S.joined) { S.joined = true; S.lastEv = pub.ev.length ? pub.ev[pub.ev.length - 1].n : 0; }   // do not replay what happened before I arrived
  const evs = pub.ev.filter((e) => e.n > S.lastEv); if (pub.ev.length) S.lastEv = Math.max(S.lastEv, pub.ev[pub.ev.length - 1].n);
  redraw();
  for (const e of evs) onEvent(e, pub, prev);
  const turn = pub.hand + ':' + pub.street + ':' + pub.toAct;
  if (pub.toAct === S.mySeat && S.mySeat >= 0 && S.turnFor !== turn) { play('turn'); try { navigator.vibrate && navigator.vibrate(30); } catch (e) {} }
  S.turnFor = turn;
}
const nameOf = (pub, s) => (pub.seats[s] ? (s === S.mySeat ? 'You' : pub.seats[s].name) : 'Player');
function onEvent(e, pub, prev) {
  switch (e.t) {
    case 'blind': scene.fxBet(e.s); play('chip'); break;
    case 'check': play('check'); break;
    case 'fold': play('fold'); scene.fxFold(e.s); break;
    case 'call': if (e.allin) { scene.fxAllIn(e.s); play('allin'); banner('ALL IN', `${nameOf(pub, e.s)} called all-in`); } else { scene.fxBet(e.s); play('chip'); } break;
    case 'bet': case 'raise':
      if (e.allin) { scene.fxAllIn(e.s); play('allin'); banner('ALL IN', `${nameOf(pub, e.s)} moved all-in for ${fmt(e.a)}`); }
      else { scene.fxBet(e.s, true); play('raise'); }
      break;
    case 'collect': if (prev) scene.fxCollect(prev); play('pot'); break;
    case 'street': banner(e.st.toUpperCase()); play('street'); scene.fxStreet(); break;
    case 'reveal': play('flip'); banner('', 'Hands up: no more betting'); break;
    case 'rebuy': if (e.s === S.mySeat) toast('Out of chips: you were topped up to 10,000'); break;
    case 'void': toast('The host left. The hand was cancelled and bets returned.'); break;
    case 'sit': if (e.s !== S.mySeat && pub.seats[e.s]) toast(`${pub.seats[e.s].name} sat down`); break;
    case 'win': {
      const r = e.r; let d = 0, mine = false, total = 0;
      r.pots.forEach((p, i) => { for (const w of p.wins) { const big = w.a >= pub.bb * 30; scene.fxWin(w.s, big, d); if (w.s === S.mySeat) { mine = true; total += w.a; } } d += 1.5; });
      const p0 = r.pots[0], who = p0.wins.map((w) => nameOf(pub, w.s)).join(' & ');
      const amt = r.pots.reduce((s, p) => s + p.amt, 0);
      banner(mine ? 'YOU WIN' : '', `${who} ${p0.wins.length > 1 ? 'split' : mine && p0.wins.length === 1 ? 'win' : 'wins'} ${fmt(r.pots.length > 1 ? p0.amt : amt)}${r.showdown ? ' with ' + p0.name : ''}`, 5200);
      const inShow = r.showdown && r.hands && r.hands[S.mySeat] !== undefined;
      play(mine ? (total >= pub.bb * 30 ? 'bigwin' : 'win') : inShow ? 'lose' : 'win', 0.4);
      if (mine) try { navigator.vibrate && navigator.vibrate([40, 60, 40]); } catch (err) {}
      break;
    }
  }
}

// ---------- heads-up display ----------
const plates = [], bets = [];
function plate(i) {
  if (!plates[i]) {
    const el = document.createElement('div'); el.className = 'plate';
    el.innerHTML = '<div class="av"></div><div><div class="nm"></div><div class="st"></div></div><div class="tagx" hidden></div><div class="hn" hidden></div><div class="bar" hidden><i></i></div>';
    $('plates').appendChild(el); const b = document.createElement('div'); b.className = 'amt'; b.hidden = true; $('plates').appendChild(b);
    plates[i] = { el, av: el.children[0], nm: el.querySelector('.nm'), st: el.querySelector('.st'), tag: el.querySelector('.tagx'), hn: el.querySelector('.hn'), bar: el.querySelector('.bar'), fill: el.querySelector('.bar i') }; bets[i] = b;
  }
  return plates[i];
}
const TAGS = { sb: 'SB', bb: 'BB', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', fold: 'Fold', allin: 'All in' };
function hud() {
  const pub = S.pub; if (!pub) return;
  const done = pub.street === 'done', res = pub.result;
  const winners = new Set(); if (done && res) for (const p of res.pots) for (const w of p.wins) winners.add(w.s);
  for (let i = 0; i < 8; i++) {
    const s = pub.seats[i], p = plate(i); p.el.hidden = !s; if (!s) { bets[i].hidden = true; continue; }
    p.nm.textContent = i === S.mySeat ? 'You' : s.name; p.st.textContent = fmt(s.stack);
    if (p.avFor !== s.av + s.col) { p.avFor = s.av + s.col; p.av.style.background = s.av ? `#17204a center/cover url("${s.av.replace(/["\\)]/g, '')}")` : s.col; p.av.textContent = s.av ? '' : (s.bot ? '🤖' : (s.name[0] || '?').toUpperCase()); }
    const tag = winners.has(i) ? 'win' : s.out ? 'out' : (!s.inHand && pub.street !== 'idle' ? '' : s.last);
    p.tag.hidden = !tag; p.tag.className = 'tagx ' + tag; p.tag.textContent = tag === 'win' ? 'Winner' : tag === 'out' ? 'Away' : TAGS[tag] || '';
    const hn = done && res && res.hands && res.hands[i]; p.hn.hidden = !hn; if (hn) p.hn.textContent = hn;
    p.el.classList.toggle('act', pub.toAct === i); p.el.classList.toggle('out', s.folded || !s.inHand || s.out); p.el.classList.toggle('winner', winners.has(i));
    p.bar.hidden = pub.toAct !== i;
    bets[i].hidden = !(s.bet > 0); if (s.bet > 0) bets[i].textContent = fmt(s.bet);
  }
  const total = done ? 0 : pub.pot + pub.seats.reduce((a, s) => a + (s ? s.bet : 0), 0);
  $('potL').hidden = !total; $('potL').textContent = 'POT ' + fmt(total);
  const code = S.online && S.net ? S.net.roomCode() : '';
  $('info').innerHTML = `<b>BLINDS ${pub.sb}/${pub.bb}</b> · Hand ${pub.hand || '-'}` + (code ? ` · <span class="code" id="copy">Table ${String(code).replace(/[<>&]/g, '')} ⧉</span>` : '');
  if (code) $('copy').onclick = async () => { const link = inviteLink(); try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch (e) { window.prompt('Copy this invite link', link); } };
  // my hand, in words
  const me = S.mySeat >= 0 ? pub.seats[S.mySeat] : null, my = S.my && S.my.h === pub.hand ? S.my.cards : null;
  show('mine', !!(me && me.inHand && !me.folded && my));
  if (me && my) $('mine').innerHTML = 'Your hand: <b>' + handWords(my, pub.board) + '</b>';
  // action buttons
  const myTurn = me && pub.toAct === S.mySeat && pub.L && !S.sent;
  show('acts', !!myTurn); show('clock', !!(me && pub.toAct === S.mySeat)); show('raiseRow', !!(myTurn && pub.L.raise && pub.L.minTo < pub.L.maxTo));
  let wait = '';
  if (!me) wait = pub.seats.every(Boolean) ? 'The table is full. You are watching.' : 'Taking a seat...';
  else if (me.out) wait = '';
  else if (pub.street === 'idle') wait = pub.seats.filter(Boolean).length < 2 ? 'Waiting for another player. Share the table code to invite friends.' : 'Next hand is starting...';
  else if (!me.inHand) wait = 'You join in the next hand.';
  else if (me.folded && !done) wait = 'You folded. Next hand soon.';
  $('wait').textContent = wait; show('wait', !!wait && !myTurn);
  if (me && me.out) { show('acts'); $('aFold').hidden = $('aCall').hidden = true; $('aRaise').textContent = "I'm back"; $('aRaise').dataset.mode = 'back'; return; }
  $('aFold').hidden = $('aCall').hidden = false;
  if (myTurn) {
    const L = pub.L;
    $('aCall').textContent = L.check ? 'Check' : (L.call >= me.stack ? 'All in ' : 'Call ') + fmt(L.call);
    $('aFold').disabled = false; $('aRaise').disabled = !L.raise; $('aRaise').dataset.mode = 'raise';
    const sl = $('rSlide'); const tk = [pub.hand, pub.street, pub.curBet, pub.toAct].join(); if (sl.dataset.for !== tk) { sl.min = L.minTo; sl.max = L.maxTo; sl.step = 25; sl.value = L.minTo; sl.dataset.for = tk; }
    raiseLabel();
  }
}
function raiseLabel() {
  const pub = S.pub; if (!pub || !pub.L) return; const L = pub.L, v = raiseValue();
  $('aRaise').textContent = !L.raise ? 'Raise' : v >= L.maxTo ? 'All in ' + fmt(v) : (pub.curBet === 0 ? 'Bet ' : 'Raise to ') + fmt(v);
}
function raiseValue() { const L = S.pub.L, v = Number($('rSlide').value); return v >= L.maxTo - 12 ? L.maxTo : Math.max(L.minTo, Math.min(L.maxTo, Math.round(v / 25) * 25)); }
function handWords(my, board) {
  if (board.length >= 3) return evaluate([...my, ...board]).name;
  const [a, b] = my.slice().sort((x, y) => y - x), ra = a >> 2, rb = b >> 2, nm = (r) => ({ 12: 'Ace', 11: 'King', 10: 'Queen', 9: 'Jack', 8: 'Ten' }[r] || RANKS[r]);
  if (ra === rb) return 'Pocket ' + evaluate([a, b]).name.replace('Pair of ', '');
  return `${nm(ra)}-${nm(rb)} ${(a & 3) === (b & 3) ? 'suited' : 'offsuit'}`;
}
function send(a, amt) { if (!S.net || !S.pub || S.sent) return; S.sent = true; play('ui'); S.net.toHost({ a, amt, h: S.pub.hand }); show('acts', false); show('raiseRow', false); }
$('aFold').onclick = () => send('fold');
$('aCall').onclick = () => send(S.pub.L.check ? 'check' : 'call');
$('aRaise').onclick = () => { if ($('aRaise').dataset.mode === 'back') { S.net.toHost({ a: 'back' }); play('ui'); return; } send('raise', raiseValue()); };
$('rSlide').oninput = raiseLabel;
for (const b of document.querySelectorAll('#raiseRow button')) b.onclick = () => {
  const pub = S.pub, L = pub.L, me = pub.seats[S.mySeat], p = b.dataset.p; play('ui');
  const all = pub.pot + pub.seats.reduce((a, s) => a + (s ? s.bet : 0), 0), owe = pub.curBet - me.bet;
  $('rSlide').value = p === 'min' ? L.minTo : p === 'max' ? L.maxTo : Math.max(L.minTo, Math.min(L.maxTo, pub.curBet + Math.round((all + owe) * Number(p) / 25) * 25));
  raiseLabel();
};
addEventListener('keydown', (e) => {
  if ($('acts').hidden || !S.pub || !S.pub.L || $('aRaise').dataset.mode === 'back') return;
  if (e.key === 'f') $('aFold').click(); else if (e.key === 'c' || e.key === ' ') $('aCall').click(); else if (e.key === 'r' && !$('aRaise').disabled) $('aRaise').click();
});

// ---------- menus ----------
$('bSolo').onclick = () => start('solo');
$('bOnline').onclick = () => { unlock(); play('ui'); show('menu', false); show('online'); $('oMsg').textContent = ''; };
$('oBack').onclick = () => { play('ui'); show('online', false); show('menu'); };
$('oCreate').onclick = () => { $('oMsg').textContent = 'Opening a table...'; start(Q.get('mp') === 'local' ? 'local' : 'online', { bots: $('oBots').checked, room: Q.get('room') }); };
$('oJoin').onclick = () => { const code = $('oCode').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (code.length < 3) { $('oMsg').textContent = 'Type the table code first.'; return; } $('oMsg').textContent = 'Joining...'; start(Q.get('mp') === 'local' ? 'local' : 'online', { code, room: Q.get('room') }); };
$('bHow').onclick = () => { unlock(); play('ui'); show('menu', false); show('how'); };
$('hBack').onclick = () => { play('ui'); show('how', false); show('menu'); };
$('iLeave').onclick = () => { play('ui'); toMenu(); };
const icons = () => { $('iMusic').classList.toggle('off', !audio.musicOn); $('iSfx').classList.toggle('off', !audio.on); };
$('iMusic').onclick = () => { unlock(); setMusic(!audio.musicOn); icons(); };
$('iSfx').onclick = () => { unlock(); setSfx(!audio.on); icons(); play('ui'); };
addEventListener('pointerdown', unlock, { once: true });

// The Rarible Droid site tells the game who is playing (name and picture).
addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || !ev.data || ev.data.channel !== 'droid-holdem-member') return;
  S.profile = { name: String(ev.data.name || '').slice(0, 18), av: /^https:\/\//.test(ev.data.avatar || '') ? String(ev.data.avatar).slice(0, 300) : '' };
  if (S.net) S.net.setMine('p', S.profile);
});

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(Q.has('low') ? 0.5 : 0.1, (now - last) / 1000); last = now;
  poll();
  const pub = S.pub;
  if (pub && S.net) {
    const left = Math.max(0, S.deadline - now), fr = pub.toAct >= 0 ? left / pub.turnMs : 1;
    scene.activeFrac = fr;
    if (pub.toAct >= 0 && plates[pub.toAct]) plates[pub.toAct].fill.style.width = (fr * 100).toFixed(1) + '%';
    if (pub.toAct === S.mySeat && S.mySeat >= 0) {
      $('clock').firstElementChild.style.transform = `scaleX(${fr.toFixed(3)})`; $('clock').classList.toggle('low', left < 6000);
      const sec = Math.ceil(left / 1000); if (sec <= 5 && sec > 0 && sec !== S.lastTick) play('tick'); S.lastTick = sec;
      if (Q.has('auto') && !S.sent && left < pub.turnMs - 400) send(pub.L.check ? 'check' : Math.random() < 0.8 ? 'call' : 'fold');
    }
  }
  scene.frame(dt);
  if (pub && S.net) {
    for (let i = 0; i < 8; i++) {
      const s = pub.seats[i]; if (!s || !plates[i]) continue;
      const a = scene.screen(scene.plateAnchor(i)), el = plates[i].el, hw = el.offsetWidth / 2 + 6;
      el.style.left = Math.max(hw, Math.min(scene.w - hw, a.x)) + 'px'; el.style.top = Math.max(64, Math.min(scene.h - 150, a.y)) + 'px';
      if (!bets[i].hidden) { const b = scene.screen(scene.betAnchor(i)); bets[i].style.left = b.x + 'px'; bets[i].style.top = b.y + 'px'; }
    }
    if (!$('potL').hidden) { const p = scene.screen(scene.potPos().add(new THREE.Vector3(0, 0.12, 0))); $('potL').style.left = p.x + 'px'; $('potL').style.top = p.y + 'px'; }
  }
}

(async () => {
  await scene.init();
  scene.sync(demoPub(), null, true);
  addEventListener('resize', () => scene.resize());
  if (window.ResizeObserver) new ResizeObserver(() => scene.resize()).observe($('gl'));
  icons(); requestAnimationFrame(frame);
  $('load').style.opacity = 0; setTimeout(() => show('load', false), 500);
  toSite({ channel: 'droid-holdem-hello' }); status();
  if (/[#&]r=/.test(location.hash)) start('online');   // opened from an invite link
  else if (Q.has('solo')) start('solo');
})().catch((e) => { $('load').textContent = 'COULD NOT START 3D'; console.error(e); });
