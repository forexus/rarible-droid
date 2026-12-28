// Droid Blackjack 3D: menus, the heads-up display, and the glue between the Rarible Droid server
// (which deals, decides and pays) and the 3D scene. At those tables this page never holds a hidden
// card: it only shows what the server sends and asks the server to act. Guests who have not verified
// play the dealer at a practice table that runs in the page (practice.js).
import { Scene3D } from './scene.js';
import { PracticeTable } from './practice.js';
import { audio, unlock, play, setSfx, setMusic } from './audio.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const embedded = Q.has('embed') && window.parent !== window;
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const scene = new Scene3D($('gl'));
const S = { bridge: false, told: false, practice: null, srv: null, net: false, pub: null, pubKey: '', mySeat: -1, lastEv: 0, deadline: 0, joined: false, sent: false, profile: { name: '', av: '' }, lastTick: 0, turnFor: '', bet: 0, lastBet: 50, betFor: '' };
window.DroidBlackjack = { S, scene };

// ---------- small helpers ----------
let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function show(id, on = true) { $(id).hidden = !on; }
function banner(big, sub, hold = 2600) {
  if (big) { const b = $('bBig'); b.textContent = big; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
  if (sub !== undefined) { const s = $('bSub'); s.textContent = sub; s.classList.toggle('show', !!sub); clearTimeout(banner.t); if (sub) banner.t = setTimeout(() => s.classList.remove('show'), hold); }
}
const toSite = (msg) => { if (embedded) try { window.parent.postMessage(msg, location.origin); } catch (e) {} };
const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };

// ---------- the table shown behind the menu ----------
function demoPub() {
  const names = ['Sprocket', 'Vega', 'Null', 'Pixel', 'Cobalt'], cols = ['#fbf000', '#38e8ff', '#ff9f1c', '#7cff6b', '#b388ff'];
  const cards = [[45, 30], [50, 23, 9], [36, 41], [28, 24], [48, 39]];
  return {
    round: 0, phase: 'play', min: 10, max: 500, dealer: [44, -1], dealerTotal: 10, turn: null, left: 0, turnMs: 20000, L: null, ask: false, ev: [], result: null, you: -1,
    seats: names.map((n, i) => ({ id: 'd' + i, name: n, bot: true, col: cols[i], av: '', stack: 6000 + ((i * 3700) % 9000), wager: 0, ready: true, inRound: true, out: false, last: '', ins: 0, net: 0,
      hands: [{ cards: cards[i], bet: [50, 100, 250, 20, 100][i], state: i === 4 ? 'bj' : 'stand', total: 0, soft: false, result: '', pay: 0 }] })),
  };
}
const emptyPub = () => ({ ...demoPub(), phase: 'idle', dealer: [], seats: new Array(5).fill(null) });

// ---------- tables run by the Rarible Droid server ----------
// The requests go through the site page around the game, which signs them as the member.
let askN = 0;
const asking = new Map();
function ask(action, body = {}) {
  if (S.practice) return Promise.resolve(S.practice.act(action, body));
  return new Promise((done) => {
    const id = ++askN; asking.set(id, done);
    toSite({ channel: 'droid-blackjack-room', id, action, body });
    setTimeout(() => { if (asking.delete(id)) done({ ok: false, stale: true }); }, 9000);
  });
}
const FOR_MEMBERS = 'Tables with other players are for verified members. Verify on this page to join them.';
async function startServer(action, where) {
  unlock(); play('whoosh');
  if (embedded && !S.told) { toast('The table is not ready yet. Try again in a moment.'); toSite({ channel: 'droid-blackjack-hello' }); return; }
  S.practice = !S.bridge && where.table === 'solo' ? new PracticeTable() : null;
  if (!S.bridge && !S.practice) { const msg = embedded ? FOR_MEMBERS : 'The blackjack tables run on Rarible Droid. Open the game there to play.'; $('oMsg').textContent = msg; toast(msg); return; }
  $('oMsg').textContent = action === 'open' ? 'Opening a table...' : 'Joining...';
  const view = await ask(action, where);
  if (!view || view.closed || !Array.isArray(view.seats) || (!view.ok && !(view.you >= 0))) { const msg = (view && view.error) || 'Could not reach the table. Try again in a moment.'; $('oMsg').textContent = msg; toast(msg); return; }
  show('menu', false); show('online', false);
  S.srv = view.mode === 'solo' ? { table: 'solo' } : { code: view.code };
  S.net = true; S.pub = null; S.pubKey = ''; S.lastEv = 0; S.joined = false; S.lastErr = ''; S.betFor = '';
  scene.mode = 'table'; scene.setView(-1);
  scene.sync(emptyPub(), true);
  show('hud'); status();
  clearLabels();
  takeView(view);
  if (view.error) toast(view.error);
  clearInterval(S.pollT);
  S.pollT = setInterval(async () => { if (!S.net || S.polling) return; S.polling = true; const v = await ask('state', S.srv); S.polling = false; takeView(v); }, 650);
}
function takeView(v) {
  if (!S.net || !v || v.stale) return;
  if (v.closed) { toast(v.error || 'The table has closed.'); toMenu(); return; }
  if (v.error) { if (v.error !== S.lastErr) toast(v.error); S.sent = false; }
  S.lastErr = v.error || '';
  if (!Array.isArray(v.seats) || !Array.isArray(v.ev) || !Array.isArray(v.dealer)) return;
  S.deadline = performance.now() + v.left;
  const key = JSON.stringify([v.round, v.phase, v.turn, v.seats, v.dealer, v.ev.length ? v.ev[v.ev.length - 1].n : 0, v.ask, v.L, v.you, v.limit]);
  if (key !== S.pubKey) { S.pubKey = key; onPub(v); } else if (v.error) hud();
}
function toMenu() {
  clearInterval(S.pollT);
  setClose(null);
  if (S.net && S.srv) ask('leave', S.srv);
  S.net = false; S.pub = null; scene.mode = 'menu'; scene.mySeat = -2; scene.setView(-1); scene.sync(demoPub(), true); scene.active = null;
  show('hud', false); show('menu'); status();
  S.srv = S.practice = null;
  if (/[#&]p=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
}
function status() { toSite({ channel: 'droid-blackjack-status', show: !!S.net }); }
function inviteLink() { return (embedded ? location.origin + '/play/blackjack' : location.href.split('#')[0]) + '#p=' + S.srv.code; }

// ---------- what the server says happened ----------
function onPub(pub) {
  S.pub = pub; S.sent = false;
  if (pub.you !== S.mySeat || scene.mySeat !== pub.you) { S.mySeat = pub.you; scene.setView(pub.you); }
  if (!S.joined) { S.joined = true; S.lastEv = pub.ev.length ? pub.ev[pub.ev.length - 1].n : 0; }   // do not replay what happened before I arrived
  const evs = pub.ev.filter((e) => e.n > S.lastEv); if (pub.ev.length) S.lastEv = Math.max(S.lastEv, pub.ev[pub.ev.length - 1].n);
  for (const [name, delay] of scene.sync(pub) || []) play(name, delay);
  hud();
  for (const e of evs) onEvent(e, pub);
  const turn = pub.round + ':' + JSON.stringify(pub.turn);
  if (pub.turn && pub.turn[0] === S.mySeat && S.turnFor !== turn) { play('turn'); buzz(30); }
  S.turnFor = turn;
}
const nameOf = (pub, s) => (pub.seats[s] ? (s === S.mySeat ? 'You' : pub.seats[s].name) : 'Player');
function onEvent(e, pub) {
  const mine = e.s === S.mySeat, hands = pub.seats[e.s] ? Math.max(1, pub.seats[e.s].hands.length) : 1;
  switch (e.t) {
    case 'bets': play('street'); if (S.mySeat >= 0) banner('', 'Place your bets', 1800); break;
    case 'bet': scene.fxBet(e.s, e.a >= 250); play('chip'); break;
    case 'shuffle': toast('The dealer shuffles a fresh shoe'); for (let k = 0; k < 6; k++) play('card', k * 0.07); break;
    case 'deal': {
      play('whoosh');
      const wait = 0.27 * (2 * e.seats.length + 2) + 0.35;
      pub.seats.forEach((s, i) => { if (s && s.hands[0] && s.hands[0].state === 'bj') scene.later(wait, () => { scene.fxBlackjack(i); if (i === S.mySeat) { banner('BLACKJACK!'); play('bigwin'); buzz([40, 60, 40]); } }); });
      break;
    }
    case 'insurance': if (pub.ask) { banner('', 'Dealer shows an ace: insurance?', 5000); play('turn'); } else banner('', 'Dealer shows an ace', 2000); break;
    case 'insure': play('chip'); if (!mine) toast(`${nameOf(pub, e.s)} takes insurance`); break;
    case 'peek': banner('', 'Dealer checks for blackjack', 1500); break;
    case 'stand': play('check'); break;
    case 'double': scene.fxBet(e.s, true); play('raise'); if (!mine) toast(`${nameOf(pub, e.s)} doubles down`); break;
    case 'split': scene.fxBet(e.s, true); play('chips'); if (!mine) toast(`${nameOf(pub, e.s)} splits`); break;
    case 'surrender': play('fold'); if (!mine) toast(`${nameOf(pub, e.s)} surrenders`); break;
    case 'bust': scene.fxBust(e.s, e.h, hands); play(mine ? 'lose' : 'fold', 0.25); if (mine) { banner('BUST'); buzz(80); } break;
    case 'reveal': scene.fxReveal(); break;
    case 'rebuy': if (mine && pub.mode !== 'points') toast('Out of chips: you were topped up'); break;
    case 'reward':
      if (!mine) break;
      if (e.a > 0) { banner('+' + fmt(e.a) + ' POINTS', 'Round won: ' + fmt(e.a) + ' Discord points', 4200); play('bigwin', 0.9); }
      else toast("You have reached today's points limit, so this win paid no points.");
      break;
    case 'sit': if (!mine && pub.seats[e.s] && !pub.seats[e.s].bot) toast(`${pub.seats[e.s].name} sat down`); break;
    case 'result': {
      const r = e.r;
      for (const row of r.seats) row.hands.forEach((hd, h) => scene.fxPay(row.s, h, row.hands.length, hd.r, h * 0.15));
      if (r.bust) scene.fxDealer();
      const me = r.seats.find((x) => x.s === S.mySeat);
      const house = r.bj ? 'Dealer has blackjack' : r.bust ? 'Dealer busts' : 'Dealer has ' + r.dealer;
      if (!me) { banner('', house, 3600); play('pot'); break; }
      const bj = me.hands.some((h) => h.r === 'bj');
      if (me.net > 0) { if (!bj) banner('YOU WIN'); banner('', `${house} · you win ${fmt(me.net)}`, 4200); play(bj || me.net >= 500 ? 'bigwin' : 'win', 0.3); buzz([40, 60, 40]); }
      else if (me.net < 0) { banner('', `${house} · you lose ${fmt(-me.net)}`, 4200); play('lose', 0.3); }
      else if (me.ins && r.bj) { banner('', `${house} · insurance covers your bet`, 4200); play('check'); }
      else { banner('PUSH'); banner('', `${house} · your bet comes back`, 4200); play('check'); }
      break;
    }
  }
}

// ---------- heads-up display ----------
const plates = [], labels = new Map();
function clearLabels() { $('plates').innerHTML = ''; plates.length = 0; labels.clear(); }
function plate(i) {
  if (!plates[i]) {
    const el = document.createElement('div'); el.className = 'plate';
    el.innerHTML = '<div class="av"></div><div><div class="nm"></div><div class="st"></div></div><div class="tagx" hidden></div><div class="bar" hidden><i></i></div>';
    $('plates').appendChild(el);
    plates[i] = { el, av: el.children[0], nm: el.querySelector('.nm'), st: el.querySelector('.st'), tag: el.querySelector('.tagx'), bar: el.querySelector('.bar'), fill: el.querySelector('.bar i') };
  }
  return plates[i];
}
function label(key) {
  let l = labels.get(key);
  if (!l) { l = document.createElement('div'); l.className = 'hl'; $('plates').appendChild(l); labels.set(key, l); }
  l.dataset.live = '1';
  return l;
}
const TAGS = { hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split', surrender: 'Surrender' };
function handText(hand, done) {
  if (done && hand.result) {
    if (hand.result === 'bj') return ['BJ +' + fmt(hand.pay - hand.bet), 'bj'];
    if (hand.result === 'win') return ['+' + fmt(hand.pay - hand.bet), 'win'];
    if (hand.result === 'push') return ['PUSH', 'push'];
    if (hand.result === 'surrender') return ['SURRENDER', 'lose'];
    return [hand.state === 'bust' ? 'BUST' : 'LOSE', 'lose'];
  }
  if (hand.state === 'bust') return ['BUST', 'bust'];
  if (hand.state === 'bj') return ['BLACKJACK', 'bj'];
  if (hand.state === 'surrender') return ['SURRENDER', 'lose'];
  return [hand.soft && hand.total < 21 && hand.state === 'play' ? (hand.total - 10) + ' / ' + hand.total : String(hand.total), ''];
}
function hud() {
  const pub = S.pub; if (!pub) return;
  const done = pub.phase === 'done', turn = pub.turn;
  for (const l of labels.values()) l.dataset.live = '';
  for (let i = 0; i < 5; i++) {
    const s = pub.seats[i], p = plate(i); p.el.hidden = !s; if (!s) continue;
    p.nm.textContent = i === S.mySeat ? 'You' : s.name; p.st.textContent = fmt(s.stack);
    if (p.avFor !== s.av + s.col) { p.avFor = s.av + s.col; p.av.style.background = s.av ? `#3a1018 center/cover url("${s.av.replace(/["\\)]/g, '')}")` : s.col; p.av.textContent = s.av ? '' : (s.bot ? '🤖' : (s.name[0] || '?').toUpperCase()); }
    let tag = '', cls = '';
    if (s.out) { tag = 'Away'; cls = 'fold'; }
    else if (done && s.inRound) { tag = s.net > 0 ? '+' + fmt(s.net) : s.net < 0 ? fmt(s.net) : 'Push'; cls = s.net > 0 ? 'win' : s.net < 0 ? 'fold' : ''; }
    else if (pub.phase === 'bet') { tag = s.ready && s.wager ? 'Bet ' + fmt(s.wager) : ''; cls = 'bet'; }
    else if (s.ins && pub.phase !== 'play') { tag = 'Insured'; }
    else if (s.inRound && TAGS[s.last]) { tag = TAGS[s.last]; cls = s.last === 'double' || s.last === 'split' ? 'raise' : s.last === 'surrender' ? 'fold' : ''; }
    p.tag.hidden = !tag; p.tag.className = 'tagx ' + cls; p.tag.textContent = tag;
    const acting = !!turn && turn[0] === i;
    p.el.classList.toggle('mine', i === S.mySeat); p.el.classList.toggle('act', acting); p.el.classList.toggle('out', s.out || (!s.inRound && pub.phase !== 'bet' && pub.phase !== 'idle')); p.el.classList.toggle('winner', done && s.net > 0);
    p.bar.hidden = !acting;
    s.hands.forEach((hand, h) => {
      const l = label(i + ':' + h), [text, cls2] = handText(hand, done);
      l.textContent = text; l.className = 'hl ' + cls2 + (acting && turn[1] === h ? ' turn' : '') + (i === S.mySeat ? '' : ' sm');
      l.dataset.seat = i; l.dataset.hand = h; l.dataset.hands = s.hands.length;
    });
  }
  if (pub.dealer.length) {
    const l = label('dealer'), hidden = pub.dealer.includes(-1), r = pub.result;
    l.textContent = 'DEALER ' + (r && r.bj ? 'BLACKJACK' : r && r.bust ? 'BUST ' + r.dealer : pub.dealerTotal > 21 ? 'BUST ' + pub.dealerTotal : pub.dealerTotal + (hidden ? ' + ?' : ''));
    l.className = 'hl ' + (r && r.bust ? 'bust' : r && r.bj ? 'bj' : '');
  }
  for (const [key, l] of labels) if (!l.dataset.live) { l.remove(); labels.delete(key); }

  const me = S.mySeat >= 0 ? pub.seats[S.mySeat] : null, points = pub.mode === 'points', shared = pub.mode !== 'solo';
  $('vHand').disabled = !(me && me.hands.length); if (scene.close === 'hand' && $('vHand').disabled) setClose(null);
  const stakes = pub.practice ? ' · Practice with play chips' : pub.mode === 'solo' ? ' · <b style="color:var(--volt)">WIN A ROUND: +50 PTS</b>' : points ? ` · Buy-in ${fmt(pub.buy)} pts` + (typeof pub.limit === 'number' ? ` · Today's limit left: ${fmt(pub.limit)} pts` : '') : ' · Play chips';
  const code = shared && S.srv ? S.srv.code : '';
  $('info').innerHTML = `<b>BLACKJACK</b> · Bets ${pub.min}-${pub.max}${stakes}` + (code ? ` · <span class="code" id="copy">Table ${String(code).replace(/[<>&]/g, '')} ⧉</span>` : '');
  if (code) $('copy').onclick = async () => { const link = inviteLink(); try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch (e) { window.prompt('Copy this invite link', link); } };

  // the bar at the bottom: one of the bet chips, the insurance question, the moves, a single button, or a line of text
  let row = '', wait = '', clock = false;
  const one = (mode, text) => { row = 'oneRow'; $('aOne').dataset.mode = mode; $('aOne').textContent = text; };
  const others = pub.seats.some((s, i) => s && !s.bot && i !== S.mySeat && !s.ready && !s.out && s.stack >= pub.min);
  if (!me) {
    if (S.sent) wait = 'Taking a seat...';
    else if (pub.seats.some((s) => !s || s.bot)) one('sit', 'Take a seat' + (points ? ' · ' + fmt(pub.buy) + ' pts' : ''));
    else wait = 'The table is full. You are watching.';
  } else if (me.out) wait = 'Leaving the table...';
  else if (pub.phase === 'bet' || pub.phase === 'idle') {
    if (me.stack < pub.min) { if (points && !S.sent) one('rebuy', 'Buy in again · ' + fmt(pub.buy) + ' pts'); else wait = 'Getting chips...'; }
    else if (me.ready) wait = `Bet ${fmt(me.wager)} placed. ` + (others ? 'Waiting for the other players...' : 'Dealing...');
    else if (!S.sent) { row = 'betRow'; clock = pub.phase === 'bet'; startBet(pub, me); }
  } else if (pub.phase === 'insure' && pub.ask && !S.sent) { row = 'insRow'; clock = true; $('iYes').textContent = 'Insurance · ' + fmt(me.hands[0].bet / 2); }
  else if (pub.phase === 'play' && pub.L && turn && turn[0] === S.mySeat && !S.sent) {
    row = 'acts'; clock = true;
    $('aDouble').disabled = !pub.L.double; $('aSplit').disabled = !pub.L.split; $('aSurr').disabled = !pub.L.surrender;
  } else if (!done) {
    if (!me.inRound) wait = 'You join in the next round.';
    else if (pub.phase === 'play' && turn && turn[0] !== S.mySeat) wait = `${nameOf(pub, turn[0])} is playing...`;
    else if (pub.phase === 'dealer') wait = 'The dealer plays.';
    else if (pub.phase === 'insure') wait = 'Waiting for insurance bets...';
  }
  for (const id of ['betRow', 'insRow', 'acts', 'oneRow']) show(id, row === id);
  show('clock', clock); S.clock = clock;
  $('wait').textContent = wait; show('wait', !!wait);
  show('mine', row === 'betRow'); if (row === 'betRow') betLabel();
}
// ----- choosing a bet -----
function startBet(pub, me) {
  const key = S.srv && (S.srv.code || 'solo') + ':' + pub.round;
  if (S.betFor === key) return;
  S.betFor = key; S.bet = Math.max(0, Math.min(S.lastBet, pub.max, Math.floor(me.stack / 10) * 10));
}
function betLabel() {
  const pub = S.pub, me = pub.seats[S.mySeat];
  $('mine').innerHTML = S.bet ? 'Your bet: <b>' + fmt(S.bet) + '</b>' : 'Tap the chips to bet';
  $('bDeal').textContent = S.bet ? 'Deal · ' + fmt(S.bet) : 'Deal'; $('bDeal').disabled = S.bet < pub.min; $('bClear').disabled = !S.bet;
  for (const b of document.querySelectorAll('.chipB')) b.disabled = S.bet + Number(b.dataset.v) > Math.min(pub.max, me.stack);
}
for (const b of document.querySelectorAll('.chipB')) b.onclick = () => { unlock(); play('chip'); S.bet += Number(b.dataset.v); betLabel(); };
$('bClear').onclick = () => { play('ui'); S.bet = 0; betLabel(); };
$('bDeal').onclick = () => { if (S.bet < 10) return; S.lastBet = S.bet; send('bet', { amount: S.bet }); };
function send(action, extra = {}) {
  if (!S.net || !S.pub || S.sent) return;
  S.sent = true; play('ui'); hud();
  ask(action, { ...S.srv, ...extra }).then((v) => { S.sent = false; takeView(v); hud(); });
}
$('aHit').onclick = () => send('hit');
$('aStand').onclick = () => send('stand');
$('aDouble').onclick = () => send('double');
$('aSplit').onclick = () => send('split');
$('aSurr').onclick = () => send('surrender');
$('iYes').onclick = () => send('insure', { yes: true });
$('iNo').onclick = () => send('insure', { yes: false });
$('aOne').onclick = () => send($('aOne').dataset.mode);
addEventListener('keydown', (e) => {
  if (!S.net || /INPUT|TEXTAREA/.test((document.activeElement && document.activeElement.tagName) || '')) return;
  const k = e.key.toLowerCase(), press = (id) => { const b = $(id); if (!b.disabled && !b.parentElement.hidden) { b.click(); e.preventDefault(); } };
  if (k === 'h') press('aHit'); else if (k === 's') press('aStand'); else if (k === 'd') press('aDouble'); else if (k === 'p') press('aSplit'); else if (k === 'r') press('aSurr');
  else if (k === 'enter' || k === ' ') press('bDeal'); else if (k === 'y') press('iYes'); else if (k === 'n') press('iNo');
});

// ---------- menus ----------
$('bSolo').onclick = () => startServer('sit', { table: 'solo' });
$('bOnline').onclick = () => { unlock(); play('ui'); if (embedded && S.told && !S.bridge) { toast(FOR_MEMBERS); return; } show('menu', false); show('online'); $('oMsg').textContent = ''; pickStake(stake); listTables(); };
$('oBack').onclick = () => { play('ui'); show('online', false); show('menu'); clearInterval(S.listT); };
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
    sub.textContent = (r.mode === 'points' ? `Discord points · buy-in ${fmt(r.buy)}` : 'Play chips' + (r.droids ? ' · droids' : '')) + ` · ${Math.max(1, r.players | 0)}/${r.max | 0 || 5} players`;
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
    ? 'Buy-in 10,000 Discord points, bets 10 to 500. You play the dealer for real points: your chips turn back into points when you leave. Winnings count toward the daily limit of 20,000 points from games.'
    : (S.bridge ? 'Free play chips. No Discord points are won or lost.' : 'Free play chips. The tables run on Rarible Droid.');
}
$('mChips').onclick = () => { play('ui'); pickStake('chips'); };
$('mPoints').onclick = () => { play('ui'); pickStake('points'); };
$('oCreate').onclick = () => startServer('open', stake === 'points' ? {} : { mode: 'chips', bots: $('oBots').checked });
$('oJoin').onclick = () => {
  const code = $('oCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 3) { $('oMsg').textContent = 'Type the table code first.'; return; }
  startServer('sit', { code });
};
$('bHow').onclick = () => { unlock(); play('ui'); show('menu', false); show('how'); };
$('hBack').onclick = () => { play('ui'); show('how', false); show('menu'); };
$('iLeave').onclick = () => { play('ui'); toMenu(); };
// Close-ups: "Dealer cards" brings the camera down over the dealer's hand, "My cards" over your
// own. Pressing the lit button again goes back to the whole table. Keys: T, M, Esc.
function setClose(view) {
  if (view === 'hand' && $('vHand').disabled) view = null;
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

// The Rarible Droid site tells the game who is playing, and carries the requests to the server.
addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || !ev.data) return;
  if (ev.data.channel === 'droid-blackjack-room-view') { const done = asking.get(ev.data.id); if (done) { asking.delete(ev.data.id); done(ev.data.view || { ok: false, stale: true }); } return; }
  if (ev.data.channel !== 'droid-blackjack-member') return;
  S.told = true; S.bridge = ev.data.rooms === true; $('soloSub').hidden = !S.bridge;
  S.profile = { name: String(ev.data.name || '').slice(0, 18), av: /^https:\/\//.test(ev.data.avatar || '') ? String(ev.data.avatar).slice(0, 300) : '' };
});

// ---------- main loop ----------
let last = performance.now();
function place(el, v, lo = 64, hi = 150) { const a = scene.screen(v), hw = el.offsetWidth / 2 + 6; el.style.left = Math.max(hw, Math.min(scene.w - hw, a.x)) + 'px'; el.style.top = Math.max(lo, Math.min(scene.h - hi, a.y)) + 'px'; }
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(Q.has('low') ? 0.5 : 0.1, (now - last) / 1000); last = now;
  const pub = S.pub;
  if (pub && S.net) {
    const left = Math.max(0, S.deadline - now), fr = pub.turnMs ? left / pub.turnMs : 1;
    scene.activeFrac = pub.turn ? fr : 1;
    if (pub.turn && plates[pub.turn[0]]) plates[pub.turn[0]].fill.style.width = (fr * 100).toFixed(1) + '%';
    if (S.clock) {
      $('clock').firstElementChild.style.transform = `scaleX(${fr.toFixed(3)})`; $('clock').classList.toggle('low', left < 5000);
      const sec = Math.ceil(left / 1000); if (sec <= 5 && sec > 0 && sec !== S.lastTick && pub.phase !== 'bet') play('tick'); S.lastTick = sec;
    }
  }
  scene.frame(dt);
  if (pub && S.net) {
    for (let i = 0; i < 5; i++) if (pub.seats[i] && plates[i]) place(plates[i].el, scene.plateAnchor(i));
    for (const [key, l] of labels) place(l, key === 'dealer' ? scene.dealerAnchor() : scene.handAnchor(Number(l.dataset.seat), Number(l.dataset.hand), Number(l.dataset.hands)), 50, 40);
  }
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) S.pubKey = ''; });

// ---------- filming (used only to make the promo video: index.html?film) ----------
// A fixed eight-second round played to a script, with the camera on rails. DroidBlackjack.film(t)
// advances to time t one frame at a time and returns that frame as a JPEG.
function filmKit() {
  const V = (x, y, z) => scene.camPos.clone().set(x, y, z), mix = (a, b, k) => a + (b - a) * k, sm = (x) => x * x * (3 - 2 * x);
  const names = ['Sprocket', 'Vega', 'You', 'Null', 'Pixel'], cols = ['#fbf000', '#38e8ff', '#ff9f1c', '#7cff6b', '#b388ff'];
  const hand = (cards, bet, o = {}) => ({ cards, bet, state: 'stand', total: 0, soft: false, result: '', pay: 0, ...o });
  const seat = (i, hands, o = {}) => ({ id: 's' + i, name: names[i], bot: i !== 2, col: cols[i], av: '', stack: [9400, 12800, 9600, 15200, 8800][i], wager: 0, ready: true, inRound: hands.length > 0, out: false, last: '', ins: 0, net: 0, hands, ...o });
  const base = (o) => ({ round: 1, phase: 'play', min: 10, max: 500, dealer: [], dealerTotal: 0, turn: null, left: 0, turnMs: 20000, L: null, ask: false, ev: [], result: null, you: 2, ...o });
  const table = (mine, dealer, o = {}, so = {}) => base({ dealer, seats: [seat(0, []), seat(1, [hand([29, 27], 100)]), seat(2, mine, so), seat(3, [hand([50, 46], 250, { state: 'bj' })]), seat(4, [])], ...o });
  const script = [
    [0.0, () => scene.sync(base({ phase: 'bet', seats: [0, 1, 2, 3, 4].map((i) => seat(i, [], { wager: [0, 100, 200, 250, 0][i] })) }), true)],
    [0.2, () => scene.sync(table([hand([14, 19], 200, { state: 'play' })], [16, -1]))],
    [2.75, () => scene.fxBlackjack(3)],
    [3.3, () => { scene.fxBet(2, true); scene.sync(table([hand([14, 19, 44], 400, { state: 'double' })], [16, -1], {}, { stack: 9400 })); }],
    [4.3, () => { scene.fxReveal(); scene.sync(table([hand([14, 19, 44], 400, { state: 'double' })], [16, 33], {}, { stack: 9400 })); }],
    [5.1, () => { scene.sync(table([hand([14, 19, 44], 400, { state: 'double' })], [16, 33, 47], {}, { stack: 9400 })); }],
    [5.55, () => scene.fxDealer()],
    [5.9, () => {
      const pub = table([hand([14, 19, 44], 400, { state: 'double', result: 'win', pay: 800 })], [16, 33, 47], { phase: 'done' }, { stack: 10400, net: 400 });
      pub.seats[1].hands[0].result = 'win'; pub.seats[1].hands[0].pay = 200; pub.seats[1].net = 100; pub.seats[3].hands[0].result = 'bj'; pub.seats[3].hands[0].pay = 625; pub.seats[3].net = 375;
      scene.sync(pub); scene.fxPay(2, 0, 1, 'bj', 0); scene.fxPay(1, 0, 1, 'win', 0.2); scene.fxPay(3, 0, 1, 'win', 0.35); scene.later(0.5, () => scene.confetti(2));
    }],
  ];
  const cam = (t) => {
    if (t < 3.2) { const k = sm(t / 3.2); return { pos: V(mix(-0.55, 0.3, k), mix(1.0, 1.08, k), mix(1.3, 1.2, k)), tgt: V(mix(-0.08, 0.06, k), 0.78, 0.2), fov: 40 }; }
    if (t < 5.7) { const k = sm((t - 3.2) / 2.5); return { pos: V(mix(-0.3, 0.3, k), mix(1.42, 1.3, k), mix(0.95, 0.72, k)), tgt: V(mix(-0.04, 0.04, k), 0.8, -0.14), fov: 38 }; }
    const k = sm((t - 5.7) / 2.3), a = mix(-0.45, 0.25, k), r = mix(2.0, 2.5, k);
    return { pos: V(Math.sin(a) * r, mix(1.3, 1.7, k), Math.cos(a) * r), tgt: V(0, 0.84, 0.12), fov: 40 };
  };
  let at = 0, next = 0, started = false;
  return (t, render = true) => {
    if (!started) {
      started = true;
      for (const id of ['menu', 'hud', 'online', 'how', 'toast', 'load']) show(id, false);
      scene.mode = 'film'; scene.tall = false; scene.mySeat = 2; scene.layout(); scene.aim();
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
window.DroidBlackjack.film = null;

(async () => {
  await scene.init();
  if (Q.has('film')) { scene.sync(emptyPub(), true); scene.resize(); window.DroidBlackjack.film = filmKit(); show('load', false); return; }
  scene.sync(demoPub(), true);
  addEventListener('resize', () => scene.resize());
  if (window.ResizeObserver) new ResizeObserver(() => scene.resize()).observe($('gl'));
  icons(); requestAnimationFrame(frame);
  $('load').style.opacity = 0; setTimeout(() => show('load', false), 500);
  toSite({ channel: 'droid-blackjack-hello' }); status();
  const invite = /[#&]p=([A-Za-z0-9]{6})/.exec(location.hash);
  if (invite) setTimeout(() => startServer('sit', { code: invite[1].toUpperCase() }), 600);   // wait for the site to say who is playing
})().catch((e) => { $('load').textContent = 'COULD NOT START 3D'; console.error(e); });
