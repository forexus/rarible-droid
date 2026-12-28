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
const S = { bridge: false, told: false, srv: null, net: null, host: null, sealer: null, pub: null, pubKey: '', my: null, mySeat: -1, lastEv: 0, deadline: 0, joined: false, sent: false, profile: { name: '', av: '' }, lastTick: 0, turnFor: '' };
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
// ---------- tables run by the Rarible Droid server ----------
// For Discord points, and for the droid table that pays points, the bot server deals and decides.
// This page only shows what the server sends and asks it to act; it never sees a hidden card.
// The requests go through the site page around the game, which signs them as the member.
let askN = 0;
const asking = new Map();
function ask(action, body = {}) {
  return new Promise((done) => {
    const id = ++askN; asking.set(id, done);
    toSite({ channel: 'droid-holdem-room', id, action, body });
    setTimeout(() => { if (asking.delete(id)) done({ ok: false, stale: true }); }, 9000);
  });
}
function serverNet() {
  return {
    kind: 'server', isHost: () => false, me: () => '', ids: () => [], getShared: () => undefined, setMine: () => {},
    roomCode: () => (S.srv && S.srv.code) || '',
    leave: () => { ask('leave', S.srv); },
    toHost: (d) => { ask(d.a, { ...S.srv, amount: d.amt }).then(takeView); },
  };
}
const FOR_MEMBERS = 'Tables with other players are for verified members. Verify on this page to join them.';
async function startServer(action, where) {
  if (embedded && S.told && !S.bridge) { unlock(); toast(FOR_MEMBERS); return; }
  unlock(); play('whoosh');
  $('oMsg').textContent = action === 'open' ? 'Opening a table...' : 'Joining...';
  const view = await ask(action, where);
  if (!view || view.closed || !Array.isArray(view.seats) || (!view.ok && !(view.you >= 0))) { const msg = (view && view.error) || 'Could not reach the table. Try again in a moment.'; $('oMsg').textContent = msg; toast(msg); return; }
  show('menu', false); show('online', false);
  S.srv = view.mode === 'droids' ? { table: 'droids' } : { code: view.code };
  S.net = serverNet(); S.pub = null; S.pubKey = ''; S.my = null; S.lastEv = 0; S.joined = false; S.online = view.mode !== 'droids'; S.lastErr = '';
  scene.mode = 'table'; scene.setView(-1);
  scene.sync({ ...demoPub(), seats: new Array(8).fill(null) }, null, true);
  show('hud'); status();
  $('plates').innerHTML = ''; plates.length = 0;
  takeView(view);
  clearInterval(S.pollT);
  S.pollT = setInterval(async () => { if (!S.net || S.net.kind !== 'server' || S.polling) return; S.polling = true; const v = await ask('state', S.srv); S.polling = false; takeView(v); }, 650);
}
function takeView(v) {
  if (!S.net || S.net.kind !== 'server' || !v || v.stale) return;
  if (v.closed) { toast(v.error || 'The table has closed.'); toMenu(); return; }
  if (v.error) { if (v.error !== S.lastErr) toast(v.error); S.sent = false; }
  S.lastErr = v.error || '';
  if (!Array.isArray(v.seats) || !Array.isArray(v.ev)) return;
  S.deadline = performance.now() + v.left;
  const key = JSON.stringify([v.hand, v.street, v.toAct, v.curBet, v.seats, v.board, v.ev.length ? v.ev[v.ev.length - 1].n : 0, !!v.result, v.my, v.you]);
  if (key !== S.pubKey) { S.pubKey = key; onPub(v); } else if (v.error) hud();
}

function toMenu() {
  clearInterval(S.pollT);
  setClose(null);
  if (S.host) { S.host.stop(); S.host = null; }
  if (S.net) { try { S.net.leave(); } catch (e) {} S.net = null; }
  S.pub = null; scene.mode = 'menu'; scene.mySeat = -2; scene.setView(-1); scene.sync(demoPub(), null, true); scene.active = -1;
  show('hud', false); show('menu'); status();
  S.srv = null;
  if (/[#&][rp]=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
}
function status() { toSite({ channel: 'droid-holdem-status', show: !!S.net }); }
function inviteLink() {
  const code = S.net.roomCode();
  const base = embedded ? location.origin + '/play/poker' : location.href.split('#')[0];
  return base + (S.net.kind === 'server' ? '#p=' : '#r=R') + code;
}

// ---------- what the host publishes ----------
function poll() {
  const net = S.net; if (!net || net.kind === 'server') return;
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
  const seat = pub.server ? pub.you : pub.seats.findIndex((s) => s && s.id === S.net.me());
  if (pub.server) S.my = pub.my ? { h: pub.hand, cards: pub.my } : null;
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
    case 'rebuy': if (e.s === S.mySeat && !(pub.server && pub.mode === 'points')) toast('Out of chips: you were topped up'); break;
    case 'reward':
      if (e.s !== S.mySeat) break;
      if (e.a > 0) { banner('+' + fmt(e.a) + ' POINTS', 'Hand won: ' + fmt(e.a) + ' Discord points', 4200); play('bigwin', 0.9); }
      else toast("You have reached today's points limit, so this win paid no points.");
      break;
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
    p.el.classList.toggle('mine', i === S.mySeat); p.el.classList.toggle('act', pub.toAct === i); p.el.classList.toggle('out', s.folded || !s.inHand || s.out); p.el.classList.toggle('winner', winners.has(i));
    p.bar.hidden = pub.toAct !== i;
    bets[i].hidden = !(s.bet > 0); if (s.bet > 0) bets[i].textContent = fmt(s.bet);
  }
  const total = done ? 0 : pub.pot + pub.seats.reduce((a, s) => a + (s ? s.bet : 0), 0);
  $('potL').hidden = !total; $('potL').textContent = 'POT ' + fmt(total);
  const code = S.online && S.net ? S.net.roomCode() : '';
  $('vHand').disabled = !(S.mySeat >= 0); if (scene.close === 'hand' && !(S.mySeat >= 0)) setClose(null);
  const stakes = pub.server ? (pub.mode === 'droids' ? ' · <b style="color:var(--volt)">WIN A HAND: +200 PTS</b>' : pub.mode === 'points' ? ` · Buy-in ${fmt(pub.buy)} pts` : ' · Play chips') : ' · Play chips';
  $('info').innerHTML = `<b>BLINDS ${pub.sb}/${pub.bb}</b> · Hand ${pub.hand || '-'}${stakes}` + (code ? ` · <span class="code" id="copy">Table ${String(code).replace(/[<>&]/g, '')} ⧉</span>` : '');
  if (code) $('copy').onclick = async () => { const link = inviteLink(); try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch (e) { window.prompt('Copy this invite link', link); } };
  // my hand, in words
  const me = S.mySeat >= 0 ? pub.seats[S.mySeat] : null, my = S.my && S.my.h === pub.hand ? S.my.cards : null;
  show('mine', !!(me && me.inHand && !me.folded && my));
  if (me && my) $('mine').innerHTML = 'Your hand: <b>' + handWords(my, pub.board) + '</b>';
  // action buttons
  const myTurn = me && pub.toAct === S.mySeat && pub.L && !S.sent;
  show('acts', !!myTurn); show('clock', !!(me && pub.toAct === S.mySeat)); show('raiseRow', !!(myTurn && pub.L.raise && pub.L.minTo < pub.L.maxTo));
  let wait = '';
  const points = pub.server && pub.mode === 'points', shared = pub.server && pub.mode !== 'droids';
  if (!me) wait = pub.queued ? 'You get a seat as soon as this hand ends.' : pub.seats.every(Boolean) && !pub.droids ? 'The table is full. You are watching.' : shared ? 'You are watching this table.' : 'Taking a seat...';
  else if (me.out) wait = '';
  else if (pub.street === 'idle') wait = pub.seats.filter(Boolean).length < 2 ? 'Waiting for another player. Share the table code to invite friends.' : 'Next hand is starting...';
  else if (!me.inHand) wait = 'You join in the next hand.';
  else if (me.folded && !done) wait = 'You folded. Next hand soon.';
  $('wait').textContent = wait; show('wait', !!wait && !myTurn);
  // a points table: take a seat, or buy in again once the chips are gone
  const canSit = !me && !pub.queued && (!pub.seats.every(Boolean) || pub.droids);
  const offer = shared && !S.sent ? (canSit ? 'sit' : points && me && me.stack === 0 && (!me.inHand || done || pub.street === 'idle') ? 'rebuy' : '') : '';
  if (offer) { show('acts'); show('raiseRow', false); $('aFold').hidden = $('aCall').hidden = true; $('aRaise').disabled = false; $('aRaise').textContent = (offer === 'sit' ? 'Take a seat' : 'Buy in again') + (points ? ' · ' + fmt(pub.buy) + ' pts' : ''); $('aRaise').dataset.mode = offer; return; }
  if (me && me.out && !pub.server) { show('acts'); $('aFold').hidden = $('aCall').hidden = true; $('aRaise').textContent = "I'm back"; $('aRaise').dataset.mode = 'back'; return; }
  $('aFold').hidden = $('aCall').hidden = false;
  if (myTurn) {
    const L = pub.L;
    $('aCall').textContent = L.check ? 'Check' : (L.call >= me.stack ? 'All in ' : 'Call ') + fmt(L.call);
    $('aFold').disabled = false; $('aRaise').disabled = !L.raise; $('aRaise').dataset.mode = 'raise';
    const sl = $('rSlide'); const tk = [pub.hand, pub.street, pub.curBet, pub.toAct].join(); if (sl.dataset.for !== tk) { sl.min = L.minTo; sl.max = L.maxTo; sl.step = pub.sb >= 25 ? 25 : 5; sl.value = L.minTo; sl.dataset.for = tk; }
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
$('aCall').onclick = () => S.pub && S.pub.L && send(S.pub.L.check ? 'check' : 'call');
$('aRaise').onclick = () => {
  const mode = $('aRaise').dataset.mode;
  if (mode === 'back') { S.net.toHost({ a: 'back' }); play('ui'); return; }
  if (mode === 'sit' || mode === 'rebuy') { if (S.sent) return; S.sent = true; play('ui'); show('acts', false); ask(mode, S.srv).then((v) => { S.sent = false; takeView(v); hud(); }); return; }
  send('raise', raiseValue());
};
$('rSlide').oninput = raiseLabel;
for (const b of document.querySelectorAll('#raiseRow button')) b.onclick = () => {
  const pub = S.pub, L = pub.L, me = pub.seats[S.mySeat], p = b.dataset.p; play('ui');
  const all = pub.pot + pub.seats.reduce((a, s) => a + (s ? s.bet : 0), 0), owe = pub.curBet - me.bet;
  $('rSlide').value = p === 'min' ? L.minTo : p === 'max' ? L.maxTo : Math.max(L.minTo, Math.min(L.maxTo, pub.curBet + Math.round((all + owe) * Number(p) / 25) * 25));
  raiseLabel();
};
addEventListener('keydown', (e) => {
  if ($('acts').hidden || !S.pub || !S.pub.L || $('aRaise').dataset.mode !== 'raise') return;
  if (e.key === 'f') $('aFold').click(); else if (e.key === 'c' || e.key === ' ') $('aCall').click(); else if (e.key === 'r' && !$('aRaise').disabled) $('aRaise').click();
});

// ---------- menus ----------
$('bSolo').onclick = () => (embedded && !S.told ? (toast('The table is not ready yet. Try again in a moment.'), toSite({ channel: 'droid-holdem-hello' })) : S.bridge ? startServer('sit', { table: 'droids' }) : start('solo'));
$('bOnline').onclick = () => { unlock(); play('ui'); if (embedded && S.told && !S.bridge) { toast(FOR_MEMBERS); return; } show('menu', false); show('online'); $('oMsg').textContent = ''; pickStake(stake); listTables(); };
$('oBack').onclick = () => { play('ui'); show('online', false); show('menu'); clearInterval(S.listT); };
// The list of open tables (on Rarible Droid, where every table runs on the server).
function listTables() {
  clearInterval(S.listT);
  $('oList').hidden = !S.bridge; if (!S.bridge) return;
  S.listSig = null;
  const load = async () => {
    if ($('online').hidden || S.net) { clearInterval(S.listT); return; }
    const v = await ask('list');
    if ($('online').hidden || S.net) return;
    renderTables(v && v.ok ? v.tables : null, v && v.seatedAt);
  };
  load(); S.listT = setInterval(load, 4000);
}
function renderTables(rows, seatedAt) {
  const box = $('oRows');
  const good = Array.isArray(rows) ? rows.filter((r) => r && /^[A-Z0-9]{6}$/.test(String(r.code))).slice(0, 30) : null;
  const sig = JSON.stringify([good, seatedAt]);
  if (sig === S.listSig) return;   // unchanged: leave the buttons alone so a tap is never lost
  S.listSig = sig; box.textContent = '';
  const note = (text) => { const d = document.createElement('div'); d.className = 'none'; d.textContent = text; box.appendChild(d); };
  if (!good) { note('The list could not be loaded. You can still open a table or join with a code.'); return; }
  if (!good.length) { note('No open tables right now. Open one and others can join.'); return; }
  for (const r of good) {
    const row = document.createElement('div'); row.className = 'trow';
    const who = document.createElement('div'); who.className = 'who';
    const nm = document.createElement('b'); nm.textContent = String(r.host || 'Player').slice(0, 18) + "'s table";
    const sub = document.createElement('span');
    sub.textContent = (r.mode === 'points' ? `Discord points · buy-in ${fmt(r.buy)}` : 'Play chips' + (r.droids ? ' · droids' : '')) + ` · ${Math.max(1, r.players | 0)}/${r.max | 0 || 8} players`;
    who.append(nm, sub);
    const j = document.createElement('button'); j.className = 'btn small ' + (r.mode === 'points' ? 'go' : 'cy');
    j.textContent = r.code === seatedAt ? 'Back' : 'Join';
    j.onclick = () => { play('ui'); clearInterval(S.listT); startServer('sit', { code: String(r.code) }); };
    row.append(who, j); box.appendChild(row);
  }
}
// Whoever opens a table chooses what it is played for.
let stake = 'chips';
function pickStake(kind) {
  stake = kind === 'points' && S.bridge ? 'points' : 'chips';
  $('mChips').classList.toggle('on', stake === 'chips'); $('mPoints').classList.toggle('on', stake === 'points');
  $('mPoints').disabled = !S.bridge;
  $('oBotsRow').hidden = stake === 'points';
  $('oNote').textContent = stake === 'points'
    ? 'Buy-in 10,000 Discord points, blinds 50/100. You play each other for real points: what you win is paid out when you leave. Members only, no droids.'
    : (S.bridge ? 'Free play chips. No Discord points are won or lost.' : 'Free play chips. Discord points tables are only on Rarible Droid.');
}
$('mChips').onclick = () => { play('ui'); pickStake('chips'); };
$('mPoints').onclick = () => { play('ui'); pickStake('points'); };
const playroomKind = () => (Q.get('mp') === 'local' ? 'local' : 'online');
$('oCreate').onclick = () => {
  if (stake === 'points') { startServer('open', {}); return; }
  // on Rarible Droid chips tables run on the server too, so nobody's tab has to stay open for the game to go on
  if (S.bridge) { startServer('open', { mode: 'chips', bots: $('oBots').checked }); return; }
  $('oMsg').textContent = 'Opening a table...'; start(playroomKind(), { bots: $('oBots').checked, room: Q.get('room') });
};
$('oJoin').onclick = () => {
  const code = $('oCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 3) { $('oMsg').textContent = 'Type the table code first.'; return; }
  // on Rarible Droid every table lives on the server; elsewhere chips tables are Playroom rooms
  if (S.bridge) { startServer('sit', { code }); return; }
  $('oMsg').textContent = 'Joining...'; start(playroomKind(), { code, room: Q.get('room') });
};
$('bHow').onclick = () => { unlock(); play('ui'); show('menu', false); show('how'); };
$('hBack').onclick = () => { play('ui'); show('how', false); show('menu'); };
$('iLeave').onclick = () => { play('ui'); toMenu(); };
// Close-ups: "Table cards" brings the camera down over the shared cards, "My cards" behind your
// own hand. Pressing the lit button again goes back to the whole table. Keys: T, M, Esc.
function setClose(view) {
  if (view === 'hand' && !(S.mySeat >= 0)) view = null;
  scene.close = view || null;
  for (const [id, v] of [['vBoard', 'board'], ['vHand', 'hand']]) { $(id).classList.toggle('on', scene.close === v); $(id).setAttribute('aria-pressed', String(scene.close === v)); }
  $('hud').classList.toggle('close-up', !!scene.close);
}
$('vBoard').onclick = () => { play('ui'); setClose(scene.close === 'board' ? null : 'board'); };
$('vHand').onclick = () => { play('ui'); setClose(scene.close === 'hand' ? null : 'hand'); };
addEventListener('keydown', (e) => {
  if (!S.net || /INPUT|TEXTAREA/.test((document.activeElement && document.activeElement.tagName) || '')) return;
  if (e.key === 't' || e.key === 'T') setClose(scene.close === 'board' ? null : 'board');
  else if (e.key === 'm' || e.key === 'M') setClose(scene.close === 'hand' ? null : 'hand');
  else if (e.key === 'Escape') setClose(null);
});
const icons = () => { $('iMusic').classList.toggle('off', !audio.musicOn); $('iSfx').classList.toggle('off', !audio.on); };
$('iMusic').onclick = () => { unlock(); setMusic(!audio.musicOn); icons(); };
$('iSfx').onclick = () => { unlock(); setSfx(!audio.on); icons(); play('ui'); };
addEventListener('pointerdown', unlock, { once: true });

// The Rarible Droid site tells the game who is playing (name and picture).
addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || !ev.data) return;
  if (ev.data.channel === 'droid-holdem-room-view') { const done = asking.get(ev.data.id); if (done) { asking.delete(ev.data.id); done(ev.data.view || { ok: false, stale: true }); } return; }
  if (ev.data.channel !== 'droid-holdem-member') return;
  S.told = true; S.bridge = ev.data.rooms === true; $('soloSub').hidden = !S.bridge;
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

// ---------- filming (used only to make the promo video: index.html?film) ----------
// A fixed eight-second hand played to a script, with the camera on rails. DroidHoldem.film(t)
// advances to time t one frame at a time and returns that frame as a JPEG.
function filmKit() {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), mix = (a, b, k) => a + (b - a) * k, sm = (x) => x * x * (3 - 2 * x);
  const names = ['You', 'Sprocket', 'Vega', 'Null', 'Pixel', 'Cobalt', 'Hex', 'Ratchet'], cols = ['#fbf000', '#38e8ff', '#ff4d6d', '#7cff6b', '#b388ff', '#ff9f1c', '#ff6ad5', '#e8ecf4'];
  const seat = (i, o = {}) => ({ id: 's' + i, name: names[i], bot: i > 0, col: cols[i], av: '', stack: [9400, 12800, 7600, 15200, 8800, 11000, 6900, 9900][i], bet: 0, put: 0, folded: false, allin: false, inHand: true, last: '', cards: null, ...o });
  const base = (o) => ({ hand: 1, street: 'pre', button: 6, sb: 50, bb: 100, board: [], pot: 0, toAct: -1, left: 0, turnMs: 25000, curBet: 0, L: null, ev: [], result: null, ...o });
  const royal = [48, 44, 40, 36, 32];
  const script = [
    [0.0, () => scene.sync(base({ seats: names.map((n, i) => seat(i, { inHand: false })) }), null, true)],
    [0.25, () => scene.sync(base({ seats: names.map((n, i) => seat(i, { bet: i === 7 ? 50 : i === 0 ? 100 : 0 })) }), [48, 44])],
    [2.2, () => { scene.fxBet(3, true); scene.fxBet(5); }],
    [2.4, () => scene.sync(base({ seats: names.map((n, i) => seat(i, { bet: [100, 0, 0, 400, 0, 400, 0, 50][i], folded: [1, 2, 6].includes(i) })) }), [48, 44])],
    [3.0, () => { scene.fxCollect(scene.pub); scene.fxStreet(); scene.sync(base({ street: 'flop', pot: 1350, board: [40, 36, 2], seats: names.map((n, i) => seat(i, { folded: [1, 2, 6, 7].includes(i) })) }), [48, 44]); }],
    [4.0, () => { scene.fxStreet(); scene.sync(base({ street: 'turn', pot: 1350, board: [40, 36, 2, 32], seats: names.map((n, i) => seat(i, { folded: [1, 2, 6, 7].includes(i) })) }), [48, 44]); }],
    [4.8, () => { scene.sync(base({ street: 'river', pot: 1350, board: [40, 36, 2, 32, 21], toAct: 4, seats: names.map((n, i) => seat(i, { folded: [1, 2, 6, 7].includes(i) })) }), [48, 44]); }],
    [5.5, () => { scene.fxAllIn(4); scene.sync(base({ street: 'river', pot: 1350, board: [40, 36, 2, 32, 21], toAct: 0, seats: names.map((n, i) => seat(i, { folded: [1, 2, 3, 5, 6, 7].includes(i), bet: i === 4 ? 8800 : 0, stack: i === 4 ? 0 : undefined, allin: i === 4 })).map((s2, i) => ({ ...s2, stack: s2.stack === undefined ? seat(i).stack : s2.stack })) }), [48, 44]); }],
    [6.3, () => { const seats = names.map((n, i) => seat(i, { folded: [1, 2, 3, 5, 6, 7].includes(i), cards: i === 4 ? [51, 50] : null, stack: i === 0 ? 28350 : i === 4 ? 0 : seat(i).stack }));
      scene.sync(base({ street: 'done', board: [40, 36, 2, 32, 21], seats, result: { showdown: true, pots: [{ amt: 18950, wins: [{ s: 0, a: 18950 }], name: 'Royal Flush', best: royal }], hands: { 0: 'Royal Flush', 4: 'Pair of Aces' } } }), [48, 44]); scene.fxWin(0, true, 0); }],
  ];
  const cam = (t) => {
    if (t < 3.0) { const k = sm(t / 3.0); return { pos: V(mix(-0.62, 0.42, k), mix(0.98, 1.04, k), mix(1.28, 1.2, k)), tgt: V(mix(-0.1, 0.1, k), 0.79, 0.12), fov: 40 }; }
    if (t < 5.5) { const k = sm((t - 3.0) / 2.5); return { pos: V(mix(-0.42, 0.34, k), mix(1.5, 1.32, k), mix(1.05, 0.86, k)), tgt: V(mix(-0.05, 0.05, k), 0.77, -0.02), fov: 36 }; }
    const k = sm((t - 5.5) / 2.5), a = mix(-0.5, 0.25, k), r = mix(2.05, 2.55, k);
    return { pos: V(Math.sin(a) * r, mix(1.25, 1.7, k), Math.cos(a) * r), tgt: V(0, 0.84, 0.18), fov: 40 };
  };
  let at = 0, next = 0, started = false;
  return (t, render = true) => {
    if (!started) {
      started = true;
      for (const id of ['menu', 'hud', 'online', 'how', 'toast', 'load']) show(id, false);
      scene.mode = 'film'; scene.mySeat = 0; scene.viewSlot = 0; scene.layout(); scene.aim();
      scene.seatG[0].g.visible = false;
      // the left third of the picture is left for the title, so the action is framed to the right
      scene.camera.setViewOffset(scene.w * 1.34, scene.h, 0, 0, scene.w, scene.h);
    }
    const dt = 1 / 30;
    while (at < t - 1e-6) {
      while (next < script.length && script[next][0] <= at + 1e-6) script[next++][1]();
      scene.filmCam = cam(at);
      scene.skipRender = !(render && at + dt >= t - 1e-6);
      scene.frame(dt); at += dt;
    }
    scene.skipRender = false;
    return render ? $('gl').toDataURL('image/jpeg', 0.92) : '';
  };
}
window.DroidHoldem.film = null;

setInterval(() => { try { poll(); } catch (e) {} }, 400);   // keeps a background tab in step (animation frames pause there)
document.addEventListener('visibilitychange', () => { if (!document.hidden) { S.pubKey = ''; try { poll(); } catch (e) {} } });

(async () => {
  await scene.init();
  if (Q.has('film')) { scene.sync(demoPub(), null, true); scene.resize(); window.DroidHoldem.film = filmKit(); show('load', false); return; }
  scene.sync(demoPub(), null, true);
  addEventListener('resize', () => scene.resize());
  if (window.ResizeObserver) new ResizeObserver(() => scene.resize()).observe($('gl'));
  icons(); requestAnimationFrame(frame);
  $('load').style.opacity = 0; setTimeout(() => show('load', false), 500);
  toSite({ channel: 'droid-holdem-hello' }); status();
  const invite = /[#&]p=([A-Za-z0-9]{6})/.exec(location.hash);
  if (invite) setTimeout(() => startServer('sit', { code: invite[1].toUpperCase() }), 600);   // an invite to a points table (wait for the site to say who is playing)
  else if (/[#&]r=/.test(location.hash)) start('online');   // an invite to a chips table
  else if (Q.has('solo')) start('solo');
})().catch((e) => { $('load').textContent = 'COULD NOT START 3D'; console.error(e); });
