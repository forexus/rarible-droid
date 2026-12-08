// ============================================================================
// Rendering — flat black-and-yellow Rarible playfield, lamp inserts, toys, display
// ============================================================================
const $ = (s) => document.querySelector(s);
const cv = document.createElement('canvas'), ctx = cv.getContext('2d'); // flat playfield layer, used as a texture
const stat = document.createElement('canvas'), over = document.createElement('canvas');
const dmdCv = $('#dmd'), dmdX = dmdCv.getContext('2d');
const DW = 200, DH = 50; let DC = 4;
const low = document.createElement('canvas'); low.width = DW; low.height = DH; const lx = low.getContext('2d');
const dots = document.createElement('canvas');
let K = 0, now = 0;
const FONT = "'Chakra Petch','Arial Narrow',Arial,sans-serif";
const SAUC = { x: 388, y: 500 }, RINGS = { x: 245, y: 800 };
const markImg = new Image(), wordImg = new Image(); let imgN = 0;
markImg.onload = wordImg.onload = () => { imgN++; if (K) drawStatic(); };
markImg.src = MARK_SRC; wordImg.src = WORD_SRC;
document.querySelectorAll('img.mark').forEach((i) => (i.src = MARK_SRC)); // the supplied wordmark is white on black; the yellow brand panel needs it as black ink on a clear background
wordImg.addEventListener('load', () => { try { const t = document.createElement('canvas'); t.width = wordImg.naturalWidth; t.height = wordImg.naturalHeight; const q = t.getContext('2d'); q.drawImage(wordImg, 0, 0);
  const d = q.getImageData(0, 0, t.width, t.height), px = d.data; for (let i = 0; i < px.length; i += 4) { const l = (px[i] + px[i + 1] + px[i + 2]) / 3; px[i] = px[i + 1] = px[i + 2] = 10; px[i + 3] = l; }
  q.putImageData(d, 0, 0); const u = t.toDataURL('image/png'); document.querySelectorAll('img.word').forEach((i) => (i.src = u)); } catch (e) { /* keep the page usable without it */ } });

function seeded(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function polyPath(c, p) { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); }
function fillPoly(c, p, fill, stroke, lw) { polyPath(c, p); c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 1.5; c.stroke(); } }
function label(c, txt, x, y, rot, size, col) {
  c.save(); c.translate(x, y); c.rotate(rot || 0); c.font = '700 ' + (size || 9) + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.lineWidth = 3; c.strokeStyle = C_INK; c.lineJoin = 'round'; c.strokeText(txt, 0, 0); c.fillStyle = col || C_WHT; c.fillText(txt, 0, 0); c.restore();
}
// chamfered box: the cut corners echo the Rarible letterforms
function cham(c, x, y, w, h, k) { c.beginPath(); c.moveTo(x + k, y); c.lineTo(x + w - k, y); c.lineTo(x + w, y + k); c.lineTo(x + w, y + h - k); c.lineTo(x + w - k, y + h); c.lineTo(x + k, y + h); c.lineTo(x, y + h - k); c.lineTo(x, y + k); c.closePath(); }
function stripes(c, x, y, w, h, step, col) { c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.strokeStyle = col; c.lineWidth = step * 0.5; for (let i = -h; i < w + h; i += step) { c.beginPath(); c.moveTo(x + i, y + h); c.lineTo(x + i + h, y); c.stroke(); } c.restore(); }
// ---------------- static playfield ----------------
function drawStatic() {
  const c = stat.getContext('2d'); c.setTransform(K, 0, 0, K, 0, 0);
  c.fillStyle = '#050505'; c.fillRect(0, 0, W, H);
  const pf = new Path2D(); pf.moveTo(20, 1040); pf.lineTo(20, 270); pf.arc(270, 270, 250, Math.PI, TAU); pf.lineTo(520, 1040); pf.closePath();
  c.save(); c.clip(pf);
  c.fillStyle = '#0d0d0d'; c.fillRect(0, 0, W, H);
  // plus-sign field
  c.strokeStyle = '#242424'; c.lineWidth = 1;
  for (let y = 40; y < H; y += 30) for (let x = 35; x < 520; x += 30) { c.beginPath(); c.moveTo(x - 3, y); c.lineTo(x + 3, y); c.moveTo(x, y - 3); c.lineTo(x, y + 3); c.stroke(); }
  // yellow slab behind the bumper field, cut on the diagonal
  c.fillStyle = C_YEL; c.beginPath(); c.moveTo(62, 60); c.lineTo(478, 60); c.lineTo(478, 150); c.lineTo(62, 268); c.closePath(); c.fill();
  stripes(c, 62, 196, 420, 80, 14, 'rgba(250,255,0,.16)');
  c.fillStyle = 'rgba(10,10,10,.14)'; for (let y = 70; y < 250; y += 9) for (let x = 70 + (y % 18 ? 4.5 : 0); x < 470; x += 9) { c.beginPath(); c.arc(x, y, 1.1 + (250 - y) / 130, 0, TAU); c.fill(); }
  // orbit channel
  c.strokeStyle = '#171717'; c.lineWidth = 36; c.beginPath(); c.arc(270, 270, 229, Math.PI, TAU); c.stroke();
  c.fillStyle = '#171717'; c.fillRect(22, 270, 38, 252); c.fillRect(434, 270, 36, 252);
  // centre plate with the Rarible mark and wordmark
  c.fillStyle = '#141414'; cham(c, 163, 520, 164, 196, 26); c.fill(); c.strokeStyle = C_YEL; c.lineWidth = 2; c.stroke();
  c.strokeStyle = '#3a3a3a'; c.lineWidth = 1; cham(c, 171, 528, 148, 180, 21); c.stroke();
  if (markImg.complete && markImg.naturalWidth) c.drawImage(markImg, 191, 540, 108, 108);
  if (wordImg.complete && wordImg.naturalWidth) { const w2 = 124, h2 = w2 * wordImg.naturalHeight / wordImg.naturalWidth; c.fillStyle = '#0a0a0a'; c.fillRect(245 - w2 / 2 - 3, 662 - 3, w2 + 6, h2 + 6); c.drawImage(wordImg, 245 - w2 / 2, 662, w2, h2); }
  label(c, 'P I N B A L L', 245, 700, 0, 8, C_YEL);
  // ring dial above the flippers
  c.fillStyle = '#141414'; c.beginPath(); c.arc(RINGS.x, RINGS.y, 66, 0, TAU); c.fill();
  [[20, C_YEL], [38, '#8a8a8a'], [56, '#3f6f96']].forEach(([r, col]) => { c.strokeStyle = col; c.lineWidth = 1.2; c.beginPath(); c.arc(RINGS.x, RINGS.y, r, 0, TAU); c.stroke(); });
  // hazard bands
  stripes(c, 20, 1000, 500, 40, 16, 'rgba(250,255,0,.5)');
  c.restore();
  // shooter lane
  c.fillStyle = '#111'; c.fillRect(478, 300, 42, 706);
  c.fillStyle = C_YEL; for (let y = 380; y < 920; y += 46) { c.beginPath(); c.moveTo(488, y + 12); c.lineTo(499, y); c.lineTo(510, y + 12); c.lineTo(510, y + 17); c.lineTo(499, y + 5); c.lineTo(488, y + 17); c.closePath(); c.fill(); }
  c.fillStyle = '#050505'; c.fillRect(470, 300, 8, 745);
  // solid blocks
  const blk = '#181818';
  fillPoly(c, [62, 262, 120, 268, 120, 350, 114, 440, 114, 384, 62, 384], blk);
  fillPoly(c, [274, 270, 300, 271, 300, 350, 274, 350], blk); fillPoly(c, [356, 274, 384, 278, 384, 350, 356, 350], blk);
  fillPoly(c, [64, 386, 112, 386, 112, 440, 64, 440], '#000');
  // lane art: chevrons climb the ramps, the Ring lane is solid yellow
  [[120, 176, C_WHT], [300, 356, C_WHT]].forEach(([x0, x1, col]) => { c.fillStyle = '#1c1c1c'; c.fillRect(x0, 270, x1 - x0, 82); c.strokeStyle = col; c.lineWidth = 3; c.lineJoin = 'miter'; for (let y = 344; y > 282; y -= 13) { c.globalAlpha = (y - 270) / 80; c.beginPath(); c.moveTo(x0 + 10, y + 6); c.lineTo((x0 + x1) / 2, y - 2); c.lineTo(x1 - 10, y + 6); c.stroke(); } c.globalAlpha = 1; });
  c.fillStyle = C_YEL; c.fillRect(220, 270, 54, 82); stripes(c, 220, 270, 54, 82, 12, 'rgba(10,10,10,.85)');
  c.fillStyle = '#131313'; c.fillRect(176, 274, 44, 78); c.fillRect(384, 278, 48, 74);
  // apron
  fillPoly(c, [20, 978, 172, 1012, 172, 1040, 20, 1040], C_YEL, C_INK, 2); fillPoly(c, [470, 978, 318, 1012, 318, 1040, 470, 1040], C_YEL, C_INK, 2);
  c.save(); c.translate(92, 1020); c.rotate(0.22); c.font = '700 11px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = C_INK; c.fillText('RARIBLE DROID', 0, 0); c.restore();
  c.save(); c.translate(398, 1020); c.rotate(-0.22); c.font = '700 11px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = C_INK; c.fillText('PINBALL', 0, 0); c.restore();
  // printed labels
  label(c, 'LEFT ORBIT', 41, 400, -Math.PI / 2, 8.5); label(c, 'RIGHT ORBIT', 451, 400, -Math.PI / 2, 8.5);
  label(c, 'VAULT', 88, 372, 0, 9, C_YEL); label(c, 'LIST', 148, 300, -Math.PI / 2, 10, C_WHT); label(c, 'BRIDGE', 328, 300, -Math.PI / 2, 10, C_WHT);
  label(c, 'BUMPERS', 198, 312, -Math.PI / 2, 7.5, '#8a8a8a'); label(c, 'EXIT', 408, 312, -Math.PI / 2, 7.5, '#8a8a8a');
  label(c, 'SWEEPER', SAUC.x, SAUC.y + 27, 0, 8, C_VIO); label(c, 'DROPS', 122, 512, 0, 8, C_YEL); label(c, 'MULTIBALLS', 368, 548, 0, 7.5, C_YEL);
  label(c, 'COMMON', 287, 362, 0, 6.5, C_ICE); label(c, 'RARE', 370, 362, 0, 6.5, C_WHT); label(c, 'GUARD', 56, 700, 1.27, 7, C_GRN); label(c, 'GUARD', MX(56), 700, -1.27, 7, C_GRN);
  label(c, 'LEGENDARY 3 · RARE 7 · COMMON 9', RINGS.x, RINGS.y + 74, 0, 6.5, '#9a9a9a');
  c.fillStyle = '#3a3a3a';
  [[222, 82], [270, 82], [318, 82], [77, 816], [413, 816], [38, 852], [452, 852], [41, 302], [451, 302]].forEach(([x, y]) => { c.fillRect(x - 1.5, y - 9, 3, 18); });
  if (typeof pfTex !== 'undefined' && pfTex) pfTex.needsUpdate = true;
}
// ---------------- lamp inserts ----------------
const glows = {};
function glow(col) {
  if (glows[col]) return glows[col];
  const g = document.createElement('canvas'); g.width = g.height = 64; const q = g.getContext('2d');
  const r = q.createRadialGradient(32, 32, 2, 32, 32, 32); r.addColorStop(0, col); r.addColorStop(0.35, col + '99'); r.addColorStop(1, col + '00');
  q.fillStyle = r; q.fillRect(0, 0, 64, 64); return (glows[col] = g);
}
function glowAt(col, x, y, s, a) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a === undefined ? 0.5 : a; ctx.drawImage(glow(col), x - s, y - s, s * 2, s * 2); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
const INS = [];
function ins(x, y, r, fn, o) { INS.push(Object.assign({ x, y, r, fn }, o || {})); }
const playing = () => S.mode === 'play' || S.mode === 'bonus';
const bl = (hz) => (now * (hz || 3)) % 1 < 0.5;
const CYC = [C_YEL, C_WHT, C_ICE, C_ORG, C_GRN, C_VIO, C_RED];
function arrowCols(id) {
  const c = [], m = S.mb;
  if (S.frenzy) return [bl(6) ? C_YEL : C_WHT];
  if (m && mbLit(id)) c.push({ col: C_ORG, chain: C_GRN, air: C_ICE, sweep: C_VIO, mint: C_YEL }[m.kind], C_INK);
  if (S.cur && modeWants(id)) c.push(C_RED);
  if (S.skill && S.skill.t > 0 && id === 'ring' && !S.skill.got.ring) c.push(C_YEL);
  if (id === 'ring' && !m && (S.wizLit || (S.modeLit && !S.cur))) c.push(C_YEL, C_INK);
  if (id === 'orbitL' && S.colLit && !m) c.push(C_ORG, C_INK);
  if ((id === 'orbitL' || id === 'orbitR') && S.airLit && !m) c.push(C_ICE, C_INK);
  if (id === 'rampR' && S.lockLit && !m) c.push(C_GRN);
  if (id === 'vault' && (S.mystLit || S.ebLit)) c.push(C_WHT, C_GRN);
  if (id === 'sauc' && S.sweepLit && !m) c.push(C_VIO, C_INK);
  const t = S.st[id]; if (t && S.it[t] < TYPES[t].need) c.push(TYPES[t].c);
  return c;
}
function arrowFn(id, k) { return () => { if (!playing()) return CYC[Math.floor(now * 4 + k) % 7]; const c = arrowCols(id); const v = c.length ? c[Math.floor(now * 3.2) % c.length] : null; return v === C_INK ? null : v; }; }
ins(42, 560, 11, arrowFn('orbitL', 0), { arrow: -Math.PI / 2 });
ins(88, 470, 12, arrowFn('vault', 1), { arrow: -Math.PI / 2 });
ins(148, 392, 13, arrowFn('rampL', 2), { arrow: -Math.PI / 2 });
ins(247, 398, 15, arrowFn('ring', 3), { arrow: -Math.PI / 2 });
ins(328, 392, 13, arrowFn('rampR', 4), { arrow: -Math.PI / 2 });
ins(SAUC.x - 26, SAUC.y + 24, 9, arrowFn('sauc', 5), { arrow: -0.75 });
ins(MX(42) + 2, 560, 11, arrowFn('orbitR', 6), { arrow: -Math.PI / 2 });
// rarity rings above the flippers
[['L', 20], ['R', 38], ['C', 56]].forEach(([t, r]) => { const n = TYPES[t].need; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * TAU / n; ins(RINGS.x + Math.cos(a) * r, RINGS.y + Math.sin(a) * r, t === 'L' ? 6 : 5, () => {
  if (!playing()) return Math.floor(now * 8 + i + r) % 6 === 0 ? TYPES[t].c : null;
  if (S.frenzy) return bl(6) === (i % 2 === 0) ? TYPES[t].c : null;
  return i < S.it[t] ? TYPES[t].c : null; }, { tiny: 1 }); } });
// towers: drops on the left, multiballs on the right
MODES.forEach((M, i) => ins(122, 528 + i * 21, 8.5, () => { if (!playing()) return Math.floor(now * 5) % 6 === i ? C_YEL : null; if (S.p[i] === 2) return C_YEL; if (S.cur && S.cur.i === i) return bl(4) ? C_RED : null; if (S.p[i] === 1) return '#6b6b00'; return !S.cur && S.modeLit && nextMode() === i && bl(1.2) ? '#6b6b00' : null; }, { ch: String(i + 1) }));
['col', 'chain', 'air', 'sweep'].forEach((k, i) => ins(368, 566 + i * 21, 8.5, () => { if (!playing()) return Math.floor(now * 5) % 4 === i ? C_WHT : null; if (S.mb && S.mb.kind === k) return bl(5) ? C_WHT : C_YEL; return S.mbp[k] ? C_WHT : null; }, { ch: 'CXAS'[i] }));
ins(368, 650, 8.5, () => (playing() && (S.wizLit || (S.mb && S.mb.kind === 'mint')) ? (bl(4) ? C_YEL : C_WHT) : null), { ch: 'M' });
for (let i = 0; i < 3; i++) ins(222 + i * 48, 82, 8, () => { if (!playing()) return bl(2) ? C_WHT : null; if (S.skill && (S.skill.armed || (S.skill.t > 0 && !S.skill.got.lane)) && S.skill.lane === i) return bl(5) ? C_RED : C_WHT; return S.lanes[i] ? C_INK : null; }, { dark: 1 });
for (let i = 0; i < 9; i++) ins(203 + i * 11, 376, 3, () => (playing() && (S.colLit || i < Object.keys(S.col).length) ? C_ORG : null), { tiny: 1 });
for (let i = 0; i < 3; i++) ins(310 + i * 18, 372, 5, () => (playing() ? (i < S.locks ? C_GRN : (i === S.locks && S.lockLit && bl(3) ? C_GRN : null)) : null), { tiny: 1 });
for (let i = 0; i < 5; i++) { const f = () => (playing() && (S.airLit ? bl(4) : S.pts >= (i + 1) * 1000) ? C_ICE : null); ins(41, 506 - i * 13, 3.5, f, { tiny: 1 }); ins(451, 506 - i * 13, 3.5, f, { tiny: 1 }); }
ins(38, 822, 8, () => (playing() && S.saveL ? C_GRN : null), {}); ins(MX(38), 822, 8, () => (playing() && S.saveR ? C_GRN : null), {});
ins(77, 790, 7, () => (playing() && S.lockLit ? C_GRN : null), {}); ins(MX(77), 790, 7, () => (playing() && S.lockLit ? C_GRN : null), {});
ins(245, 986, 11, () => (playing() && (S.eb > 0 || (S.bsave > 0 && bl(S.bsave < 4 ? 6 : 2.5))) ? C_WHT : null), { ch: 'SAVE', tiny: 1 });
ins(RINGS.x, RINGS.y, 8, () => (playing() && S.x2 > 0 ? (S.x2 < 6 && !bl(5) ? null : C_RED) : null), { ch: '2X', tiny: 1 });

function drawInserts() {
  for (const n of INS) {
    const col = n.fn(), litc = col && col.length === 7 && col !== '#6b6b00' && col !== C_INK;
    ctx.save(); ctx.translate(n.x, n.y);
    if (n.arrow !== undefined) { ctx.rotate(n.arrow); ctx.beginPath(); ctx.moveTo(n.r, 0); ctx.lineTo(-n.r * 0.8, -n.r * 0.9); ctx.lineTo(-n.r * 0.8, n.r * 0.9); ctx.closePath(); ctx.rotate(-n.arrow); }
    else if (n.tiny && !n.ch) { ctx.beginPath(); ctx.arc(0, 0, n.r, 0, TAU); }
    else cham(ctx, -n.r, -n.r, n.r * 2, n.r * 2, n.r * 0.45);
    ctx.fillStyle = col ? col : (n.dark ? 'rgba(10,10,10,.35)' : '#1d1d1d'); ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = litc ? C_INK : (n.dark ? 'rgba(10,10,10,.6)' : '#3a3a3a'); ctx.stroke();
    if (n.ch) { ctx.font = '700 ' + (n.tiny ? Math.max(4.5, n.r * 0.8) : n.r * 1.15) + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = litc ? C_INK : '#6a6a6a'; ctx.fillText(n.ch, 0, 0.5); }
    ctx.restore();
    if (litc) glowAt(col, n.x, n.y, n.r * 3.2, 0.42);
  }
}
// ---------------- toys ----------------
function targetBar(s, col, lit) {
  const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2, len = Math.hypot(s.dx, s.dy), a = Math.atan2(s.dy, s.dx), hot = lit || s.flash > 0.05;
  ctx.save(); ctx.translate(mx, my); ctx.rotate(a);
  ctx.fillStyle = C_INK; ctx.fillRect(-len / 2 - 1.5, -5.5, len + 3, 11);
  ctx.fillStyle = s.flash > 0.05 ? C_YEL : col; ctx.globalAlpha = hot ? 1 : 0.7; ctx.fillRect(-len / 2, -4, len, 8); ctx.globalAlpha = 1;
  ctx.restore();
  if (hot) glowAt(col, mx, my, 26, 0.45);
}
function drawSpinner(sp, w) {
  const h = Math.abs(Math.cos(sp.a)) * 12 + 2;
  ctx.strokeStyle = '#8a8a8a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(sp.x - w / 2 - 3, sp.y); ctx.lineTo(sp.x + w / 2 + 3, sp.y); ctx.stroke();
  ctx.fillStyle = C_INK; ctx.fillRect(sp.x - w / 2 - 1.5, sp.y - h / 2 - 1.5, w + 3, h + 3);
  ctx.fillStyle = Math.cos(sp.a) > 0 ? C_YEL : C_WHT; ctx.fillRect(sp.x - w / 2, sp.y - h / 2, w, h);
  if (Math.abs(sp.v) > 2) glowAt(C_YEL, sp.x, sp.y, 26, Math.min(0.7, Math.abs(sp.v) / 14));
}
function oct(x, y, r, rot) { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (rot || 0) + Math.PI / 8 + i * TAU / 8; ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.closePath(); }
function drawToys() {
  const pl = playing();
  { const lit = pl && (S.sweepLit || (S.mb && mbLit('sauc'))), rot = now * (lit ? 2 : 0.3);
    ctx.fillStyle = C_INK; oct(SAUC.x, SAUC.y, 18, rot); ctx.fill(); ctx.strokeStyle = lit ? C_VIO : '#6a6a6a'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(SAUC.x, SAUC.y, 10, 0, TAU); ctx.fill(); if (lit) glowAt(C_VIO, SAUC.x, SAUC.y, 40, 0.5); }
  { const lit = pl && (S.mystLit || S.ebLit || (S.mb && mbLit('vault')));
    ctx.fillStyle = lit && bl(3) ? C_WHT : '#2a2a2a'; ctx.fillRect(70, 404, 38, 4); ctx.fillRect(70, 414, 38, 4); ctx.fillRect(70, 424, 38, 4); if (lit) glowAt(C_WHT, 89, 416, 36, 0.4); }
  for (const b of BUMPERS) glowAt(C_YEL, b.x, b.y, 50 + b.flash * 30, 0.25 + b.flash * 0.6);
}
function drawFlipper(f) {
  const c = Math.cos(f.a), s = Math.sin(f.a), x2 = f.px + c * f.len, y2 = f.py + s * f.len;
  const hull = (g0, g1, fill) => { const a = Math.atan2(s, c), off = Math.asin((g0 - g1) / f.len); ctx.beginPath(); ctx.arc(f.px, f.py, g0, a + Math.PI / 2 - off, a - Math.PI / 2 + off); ctx.arc(x2, y2, g1, a - Math.PI / 2 + off, a + Math.PI / 2 - off); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
  ctx.save(); ctx.translate(3, 5); hull(f.r0, f.r1, 'rgba(0,0,0,.45)'); ctx.restore();
  hull(f.r0 + 1.5, f.r1 + 1.5, C_INK); hull(f.r0 - 0.5, f.r1 - 0.5, C_WHT); hull(f.r0 - 4.2, Math.max(0.6, f.r1 - 3.4), C_YEL);
  ctx.fillStyle = C_INK; ctx.beginPath(); ctx.arc(f.px, f.py, f.r0 * 0.42, 0, TAU); ctx.fill();
}
function drawBall(b) {
  const sc = 1 + (b.h || 0) * 0.16, r = BR * sc, lift = (b.h || 0) * 9;
  ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.beginPath(); ctx.ellipse(b.x + 3 + lift * 0.6, b.y + 5 + lift, r, r * 0.92, 0, 0, TAU); ctx.fill();
  const g = ctx.createRadialGradient(b.x - r * 0.35, b.y - r * 0.4, r * 0.1, b.x, b.y, r);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.32, '#e6e6e6'); g.addColorStop(0.75, '#8c8c8c'); g.addColorStop(1, '#262626');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(250,255,0,.35)'; ctx.beginPath(); ctx.ellipse(b.x, b.y + r * 0.48, r * 0.72, r * 0.34, 0, 0, TAU); ctx.fill();
  const a = b.spin || 0; ctx.fillStyle = 'rgba(255,255,255,.65)'; ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * r * 0.45, b.y + Math.sin(a) * r * 0.45, r * 0.16, 0, TAU); ctx.fill();
}
function drawPlunger() {
  const y = 998 + plunger.charge * 26;
  ctx.fillStyle = C_INK; ctx.fillRect(490, y - 1, 18, 44); ctx.fillStyle = C_YEL; ctx.fillRect(491.5, y, 15, 6);
  ctx.strokeStyle = C_WHT; ctx.lineWidth = 1.6; ctx.beginPath();
  for (let i = 0; i < 6; i++) { const yy = y + 9 + i * (30 - plunger.charge * 22) / 6; ctx.moveTo(493, yy); ctx.lineTo(505, yy + 2); } ctx.stroke();
  const x = 524, y0 = 990, hgt = 150;
  ctx.fillStyle = '#1d1d1d'; ctx.fillRect(x, y0 - hgt, 7, hgt);
  ctx.fillStyle = 'rgba(250,255,0,.5)'; ctx.fillRect(x, y0 - hgt * PLUNGE.hi, 7, hgt * (PLUNGE.hi - PLUNGE.lo));
  if (plunger.charge > 0) { ctx.fillStyle = plunger.charge >= PLUNGE.lo && plunger.charge <= PLUNGE.hi ? C_YEL : C_WHT; ctx.fillRect(x + 1, y0 - hgt * plunger.charge, 5, hgt * plunger.charge); }
}
function bolt(x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); for (let i = 1; i < 6; i++) { const t = i / 6; ctx.lineTo(x0 + (x1 - x0) * t + rnd(-7, 7), y0 + (y1 - y0) * t + rnd(-7, 7)); } ctx.lineTo(x1, y1); ctx.stroke(); }
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(stat, 0, 0);
  ctx.setTransform(K, 0, 0, K, 0, 0);
  drawInserts(); drawToys();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of sparks) { ctx.globalAlpha = Math.min(1, p.t * 2.5); const s = 9; ctx.drawImage(glow(p.col), p.x - s, p.y - s, s * 2, s * 2); }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  if (flashAll > 0) { ctx.fillStyle = 'rgba(250,255,0,' + Math.min(0.2, flashAll * 0.25) * (bl(9) ? 1 : 0.3) + ')'; ctx.fillRect(0, 0, W, H); }
  if (playing() && S.tilt.on) { ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, 0, W, H); }
  draw3D();
  drawDMD();
}
// ---------------- dot-matrix display ----------------
function dText(t, x, y, size, col, align) { lx.font = '700 ' + size + 'px ' + FONT; lx.textAlign = align || 'center'; lx.textBaseline = 'middle'; lx.fillStyle = col; lx.fillText(t, x, y); }
function fitText(t, x, y, size, col, maxW) { lx.font = '700 ' + size + 'px ' + FONT; let s = size; const w = lx.measureText(t).width; if (w > maxW) s = Math.max(7, size * maxW / w); dText(t, x, y, s, col); }
function drawDMD() {
  lx.fillStyle = '#060606'; lx.fillRect(0, 0, DW, DH);
  const m = msgs[0], MW = DW - 10, cx = DW / 2;
  if (paused) { fitText('PAUSED', cx, 20, 22, C_YEL, MW); fitText('PRESS P TO RESUME', cx, 40, 11, C_WHT, MW); }
  else if (m) {
    const k = m.t % 0.5 < 0.36;
    lx.fillStyle = m.col; for (let i = 0; i < DW; i += 8) { const o = Math.floor(now * 14) % 8; lx.fillRect((i + o) % DW, 0, 4, 1); lx.fillRect(DW - 4 - (i + o) % DW, DH - 1, 4, 1); }
    if (m.b) { if (k) fitText(m.a, cx, 17, 20, m.col, MW); fitText(m.b, cx, 38, 11.5, C_WHT, MW); }
    else if (k) fitText(m.a, cx, 26, 26, m.col, MW);
  } else if (S.mode === 'attract' || S.mode === 'over') {
    const ph = Math.floor(now / 2.6) % 4;
    if (S.mode === 'over' && S.over < 6) { fitText('GAME OVER', cx, 16, 21, C_RED, MW); fitText((S.newHi ? 'NEW HIGH SCORE  ' : 'SCORE  ') + fmt(S.score), cx, 38, 13, C_YEL, MW); }
    else if (ph === 0) { fitText('RARIBLE DROID', cx, 18, 23, C_YEL, MW); fitText('P I N B A L L', cx, 39, 12, C_WHT, MW); }
    else if (ph === 1) { if (bl(1.6)) fitText('PRESS START', cx, 26, 25, C_WHT, MW); }
    else if (ph === 2) { fitText('HIGH SCORE', cx, 13, 12, C_WHT, MW); fitText(fmt(hiScore || 25000000), cx, 34, 24, C_YEL, MW); }
    else { fitText('COLLECT · DROP · MINT', cx, 16, 17, C_YEL, MW); fitText('SELL OUT ALL 6 DROPS', cx, 38, 12, C_WHT, MW); }
  } else if (S.mode === 'bonus') {
    const i = Math.min(S.bonus.lines.length - 1, Math.floor(S.bonus.t / 0.85)), l = S.bonus.lines[i];
    fitText(l[0], cx, 14, 13, C_WHT, MW); fitText(l[1], cx, 35, 24, C_YEL, MW);
  } else {
    dText('BALL ' + S.ball + '/3', 3, 6, 9.5, C_WHT, 'left');
    const tags = []; if (S.x2 > 0) tags.push('2X ' + Math.ceil(S.x2)); if (S.bsave > 0) tags.push('SAVE'); if (S.eb > 0) tags.push('EB');
    dText(tags.join(' '), cx, 6, 9.5, C_RED);
    dText('DROPS ' + S.won + '/6 X' + S.bx, DW - 3, 6, 9.5, C_WHT, 'right');
    fitText(fmt(S.score), cx, 25, 26, C_YEL, MW);
    const st = S.inPlay && balls.some(inShooter) && !balls.some((b) => !inShooter(b)) && !S.launchQ ? (plunger.held ? 'RELEASE TO LAUNCH' : 'HOLD TO PULL THE PLUNGER') : statusText();
    fitText(st, cx, 43, 11, C_WHT, DW - 6);
  }
  dmdX.imageSmoothingEnabled = false;
  dmdX.drawImage(low, 0, 0, DW * DC, DH * DC);
  dmdX.drawImage(dots, 0, 0);
}
function buildDots() {
  dots.width = DW * DC; dots.height = DH * DC; const q = dots.getContext('2d');
  q.clearRect(0, 0, dots.width, dots.height);
  if (DC < 4) { q.fillStyle = 'rgba(3,3,3,.55)'; for (let x = 0; x < DW; x++) q.fillRect(x * DC + DC - 1, 0, 1, dots.height); for (let y = 0; y < DH; y++) q.fillRect(0, y * DC + DC - 1, dots.width, 1); return; }
  q.fillStyle = '#030303'; q.fillRect(0, 0, dots.width, dots.height);
  q.globalCompositeOperation = 'destination-out';
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) q.fillRect(x * DC + 0.5, y * DC + 0.5, DC - 1, DC - 1);
}
function resize() {
  const stage = $('#stage'), box = getComputedStyle(stage);
  const padX = parseFloat(box.paddingLeft) + parseFloat(box.paddingRight);
  const padY = parseFloat(box.paddingTop) + parseFloat(box.paddingBottom);
  const ah = Math.max(0, stage.clientHeight - padY);
  const aw = Math.max(0, stage.clientWidth - padX);
  const w = Math.max(120, Math.min(aw, ah / (VIEW_H / VIEW_W)));
  const h = w * VIEW_H / VIEW_W;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  glCv.style.width = w + 'px'; glCv.style.height = h + 'px';
  const score = dmdCv.parentElement, sbox = getComputedStyle(score);
  const dw = Math.max(120, score.clientWidth - parseFloat(sbox.paddingLeft) - parseFloat(sbox.paddingRight));
  dmdCv.style.width = dw + 'px'; dmdCv.style.height = Math.round(dw / 4) + 'px';
  if (!K) { K = 2; cv.width = stat.width = W * K; cv.height = stat.height = H * K; init3D(); }
  R3.setPixelRatio(dpr); R3.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  const dc = Math.max(2, Math.min(6, Math.floor(dw * dpr / DW))); if (dc !== DC || !dots.width) { DC = dc; dmdCv.width = DW * DC; dmdCv.height = DH * DC; buildDots(); }
  drawStatic();
}
