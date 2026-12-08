// ============================================================================
// Input, side panels, main loop
// ============================================================================
const PLUNGE = { base: 1250, range: 400, lo: 0.31, hi: 0.44 };
let paused = false;
let nudgeSide = 1;
function setPaused(next) {
  paused = !!next;
  if (paused) { flip('L', false); flip('R', false); plungeUp(); }
  try { parent.postMessage({ channel: 'pinball-status', paused }, '*'); } catch (e) { /* standalone */ }
}
function parentControl(event) {
  if (event.origin !== location.origin || event.source !== parent) return;
  const data = event.data;
  if (!data || data.channel !== 'pinball-control') return;
  const pressed = data.pressed === true;
  if (data.command === 'left') flip('L', pressed, performance.now());
  else if (data.command === 'right') flip('R', pressed, performance.now());
  else if (data.command === 'launch') { if (pressed) plungeDown(false); else plungeUp(); }
  else if (data.command === 'nudge' && pressed) { nudge(nudgeSide); nudgeSide = -nudgeSide; }
  else if (data.command === 'pause' && pressed) setPaused(!paused);
}
window.addEventListener('message', parentControl);
function shooterBall() { return balls.find((b) => inShooter(b) && b.y > 940 && !b.auto && Math.abs(b.vy) < 60); }
const inputQ = [];
function flip(side, on, ts) { if (on) audioInit(); inputQ.push({ t: ts || performance.now(), side, on }); }
function doFlip(side, on) {
  if (S.mode !== 'play' || !S.inPlay || S.tilt.on) { FL.on = FR.on = FU.on = false; return; }
  if (side === 'L') { if (on && !FL.on) { sfx('flip'); laneChange(-1); } else if (!on && FL.on) sfx('flipDown'); FL.on = on; }
  else { if (on && !FR.on) { sfx('flip'); laneChange(1); } else if (!on && FR.on) sfx('flipDown'); FR.on = FU.on = on; }
}
function plungeDown(allowNudge) {
  audioInit();
  if (S.mode === 'attract' || (S.mode === 'over' && S.over > 1.2)) { beginGame(); return; }
  if (S.mode !== 'play') return;
  if (shooterBall()) { plunger.held = true; }
  else if (allowNudge) nudge(Math.random() < 0.5 ? -1 : 1);
}
function plungeUp() {
  if (!plunger.held) return;
  const b = shooterBall(); if (b) launchBall(b, PLUNGE.base + PLUNGE.range * plunger.charge);
  plunger.held = false; plunger.charge = 0;
}
function beginGame() { audioInit(); $('#overlay').classList.add('hidden'); startGame(); }
function onGameOver() {
  const o = $('#overlay'); o.classList.remove('hidden');
  $('#ovTitle').textContent = S.newHi ? 'New high score' : 'Game over';
  $('#ovText').textContent = fmt(S.score) + ' points · ' + S.won + ' of 6 drops sold out';
  $('#btnStart').textContent = 'PLAY AGAIN';
  try {
    parent.postMessage({ channel: 'pinball-run-end', source: 'pinball', run: Date.now(), score: S.score }, '*');
  } catch (e) { /* standalone */ }
}
const KEYS = { ArrowLeft: 'L', KeyZ: 'L', KeyA: 'L', ShiftLeft: 'L', ArrowRight: 'R', Slash: 'R', KeyL: 'R', KeyM: 'R', ShiftRight: 'R' };
window.addEventListener('keydown', (e) => {
  if (e.repeat) { if (KEYS[e.code] || e.code === 'Space' || e.code === 'ArrowDown') e.preventDefault(); return; }
  if (KEYS[e.code]) { flip(KEYS[e.code], true, e.timeStamp); e.preventDefault(); }
  else if (e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'Enter') { plungeDown(e.code === 'Space'); e.preventDefault(); }
  else if (e.code === 'KeyX') nudge(-1); else if (e.code === 'KeyN') nudge(1);
  else if (e.code === 'KeyP') setPaused(!paused);
});
window.addEventListener('keyup', (e) => {
  if (KEYS[e.code]) flip(KEYS[e.code], false, e.timeStamp);
  else if (e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'Enter') plungeUp();
});
window.addEventListener('blur', () => { flip('L', false); flip('R', false); plungeUp(); });
// touch / pointer: left half = left flipper, right half = right flippers + plunger
const ptr = {};
const stageEl = $('#stage');
stageEl.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const r = glCv.getBoundingClientRect(), side = e.clientX < r.left + r.width * 0.5 ? 'L' : 'R';
  ptr[e.pointerId] = side; e.preventDefault();
  if (S.mode !== 'play') return;
  flip(side, true);
  if (side === 'R' && shooterBall()) plungeDown(false);
});
const ptrUp = (e) => { const side = ptr[e.pointerId]; if (!side) return; delete ptr[e.pointerId]; if (!Object.values(ptr).includes(side)) flip(side, false); if (side === 'R') plungeUp(); };
window.addEventListener('pointerup', ptrUp); window.addEventListener('pointercancel', ptrUp);
stageEl.addEventListener('contextmenu', (e) => e.preventDefault());
$('#btnStart').addEventListener('click', beginGame);
$('#btnSound').addEventListener('click', (e) => { audioInit(); AU.sfxOn = !AU.sfxOn; e.currentTarget.setAttribute('aria-pressed', AU.sfxOn); e.currentTarget.textContent = 'Sound ' + (AU.sfxOn ? 'on' : 'off'); });
$('#btnMusic').addEventListener('click', (e) => { audioInit(); AU.musicOn = !AU.musicOn; e.currentTarget.setAttribute('aria-pressed', AU.musicOn); e.currentTarget.textContent = 'Music ' + (AU.musicOn ? 'on' : 'off'); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { setPaused(true); if (AU.ctx) AU.ctx.suspend(); } else { setPaused(false); if (AU.ctx) AU.ctx.resume(); last = performance.now(); } });

// ---------------- side panels ----------------
const rosterEl = $('#roster'), objEl = $('#objectives'), stripEl = $('#strip'), ringsEl = $('#rings');
MODES.forEach((M, i) => {
  const li = document.createElement('li'); li.innerHTML = '<em>' + (i + 1) + '</em><div><b>' + M.n + '</b><span></span></div>';
  rosterEl.appendChild(li); const d = document.createElement('i'); d.title = M.n; stripEl.appendChild(d);
});
const pips = (n, of, col) => { let s = '<span class="pips">'; for (let i = 0; i < of; i++) s += '<i' + (i < n ? ' class="on" style="--c:' + col + '"' : '') + '></i>'; return s + '</span>'; };
const low1 = (t) => t.charAt(0) + t.slice(1).toLowerCase();
let panelKey = '', ringKey = '';
function updatePanels() {
  const pl = S.mode !== 'attract', c = S.cur, li = rosterEl.children, st = stripEl.children, nx = pl && !c && S.modeLit ? nextMode() : -1;
  for (let i = 0; i < 6; i++) {
    const state = c && c.i === i ? 'hunt' : S.p[i] === 2 ? 'in' : nx === i ? 'next' : S.p[i] === 1 ? 'fail' : '';
    const txt = { in: 'Sold out', hunt: c ? low1(MODES[i].d) + ' · ' + Math.ceil(c.t) + 's' : '', fail: 'Played. Replay it to sell out', next: 'Live at the Ring', '': low1(MODES[i].d) }[state];
    if (li[i].dataset.s !== state) { li[i].dataset.s = state; st[i].dataset.s = state; }
    const sp = li[i].querySelector('span'); if (sp.textContent !== txt) sp.textContent = txt;
  }
  const it = S.it || { L: 0, R: 0, C: 0 };
  const rk = [['Legendary', 'L', 'Lights the next Drop at the Ring'], ['Rare', 'R', 'Lights Mystery at the Vault'], ['Common', 'C', 'Lights Floor Sweep at the Sweeper']]
    .map(([n, t, d]) => '<li><div><b>' + n + ' ' + it[t] + '/' + TYPES[t].need + '</b><span>' + d + '</span></div>' + pips(it[t], TYPES[t].need, TYPES[t].c) + '</li>').join('');
  if (rk !== ringKey) { ringKey = rk; ringsEl.innerHTML = rk; }
  const o = [], colN = Object.keys(S.col || {}).length;
  o.push(['The Ring', !pl ? 'Starts each Drop' : !BGATE.off ? 'Gate shut. Bash it ' + (2 - S.gateHits) + ' more' : S.wizLit ? 'The Grand Mint is ready' : S.modeLit && !c ? 'Drop is live. Shoot it' : 'Collect 3 Legendaries', pips(pl && BGATE.off && (S.wizLit || (S.modeLit && !c)) ? 1 : 0, 1, C_YEL)]);
  o.push(['Collection multiball', S.colLit ? 'Lit at the left orbit' : 'Hit 9 different features', pips(S.colLit ? 9 : colN, 9, C_ORG)]);
  o.push(['Cross-Chain multiball', S.lockLit ? 'Lock lit at the Bridge Ramp' : 'Inlane lights lock, Bridge Ramp locks', pips(S.locks || 0, 3, C_GRN)]);
  o.push(['Airdrop multiball', S.airLit ? 'Lit at either orbit' : fmt(S.pts || 0) + ' of 5,000 points. Rip the spinners', pips(S.airLit ? 5 : Math.floor((S.pts || 0) / 1000), 5, C_ICE)]);
  o.push(['Floor Sweep multiball', S.sweepLit ? 'Lit at the Sweeper' : 'Collect 9 Commons', pips(S.sweepLit ? 1 : 0, 1, C_VIO)]);
  o.push(['The Grand Mint', S.wizLit ? 'Ready at the Ring' : 'Play all 6 Drops and 3 multiballs', pips(S.p.filter((v) => v > 0).length + ['col', 'chain', 'air'].filter((k) => (S.mbp || {})[k]).length, 9, C_YEL)]);
  const html = o.map((r) => '<li><div><b>' + r[0] + '</b><span>' + r[1] + '</span></div>' + r[2] + '</li>').join('');
  if (html !== panelKey) { panelKey = html; objEl.innerHTML = html; }
  $('#hi').textContent = fmt(Math.max(hiScore, S.score || 0));
}
// ---------------- loop ----------------
let last = performance.now(), acc = 0, panelT = 0;
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (!paused) {
    now += dt; acc += dt; let n = 0;
    // inputs are applied on the physics frame they happened in (flipper timing is not tied to the display rate)
    while (acc >= FRAME && n < 8) { const at = t - (acc - FRAME) * 1000; while (inputQ.length && inputQ[0].t <= at) { const i = inputQ.shift(); doFlip(i.side, i.on); } engineFrame(); rulesFrame(FRAME); acc -= FRAME; n++; }
    if (n === 8) acc = 0;
  }
  draw();
  if ((panelT += dt) > 0.2) { panelT = 0; updatePanels(); }
  requestAnimationFrame(loop);
}
resize(); updatePanels();
window.addEventListener('resize', resize);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { drawStatic(); });
requestAnimationFrame(loop);
// debug / test hooks
window.__pin = { get S() { return S; }, get balls() { return balls; }, engineFrame, rulesFrame, newBall, events, flippers, startGame, launchBall, FRAME, segs, PLUNGE, shot, handle, FL, FR, PATHS, startPath, doFlip, BGATE, MODES, collect, set tap(f) { TAP = f; },
  sim(sec, fn) { const n = Math.round(sec / FRAME); for (let i = 0; i < n; i++) { if (fn) fn(i * FRAME); engineFrame(); rulesFrame(FRAME); } } };
