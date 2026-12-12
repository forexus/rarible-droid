// Everything drawn in 3D: the Blender-built table and room, cards, chips, droids, lights and effects.
// It is told what the table looks like (sync) and what just happened (the fx calls); it decides nothing.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import glbBytes from '../models.glb';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const FELT_Y = 0.7604, TRACK_Y = 0.766, HALF = 0.65;
const A = 27.7 * Math.PI / 180, S = Math.sin(A), C = Math.cos(A);
// Eight places round the table, clockwise seen from above, starting at the middle of the near long side.
const FRAMES = [
  [0, 0, 0, 1], [-HALF, 0, -S, C], [-HALF, 0, -1, 0], [-HALF, 0, -S, -C],
  [0, 0, 0, -1], [HALF, 0, S, -C], [HALF, 0, 1, 0], [HALF, 0, S, C],
].map(([cx, cz, nx, nz]) => ({ c: V(cx, 0, cz), n: V(nx, 0, nz), t: V(nz, 0, -nx) }));
const DENOMS = [[25000, '#38e8ff', '#0b1230'], [5000, '#fbf000', '#111111'], [1000, '#d9a520', '#111111'], [500, '#7a3ff0', '#ffffff'], [100, '#17181f', '#ffffff'], [25, '#1e9e4a', '#ffffff']];
const CHIP_H = 0.0052;
const ease = (x) => 1 - Math.pow(1 - x, 3);
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// ---------- textures painted in code ----------
function suitPath(g, s, x, y, r) {
  g.beginPath();
  if (s === 1) { g.moveTo(x, y + r * 0.9); g.bezierCurveTo(x - r * 1.5, y - r * 0.1, x - r * 0.7, y - r * 1.1, x, y - r * 0.35); g.bezierCurveTo(x + r * 0.7, y - r * 1.1, x + r * 1.5, y - r * 0.1, x, y + r * 0.9); }
  else if (s === 2) { g.moveTo(x, y - r); g.lineTo(x + r * 0.75, y); g.lineTo(x, y + r); g.lineTo(x - r * 0.75, y); g.closePath(); }
  else if (s === 0) { g.moveTo(x, y - r); g.bezierCurveTo(x + r * 0.5, y - r * 0.4, x + r * 1.3, y + r * 0.1, x + r * 0.55, y + r * 0.6); g.bezierCurveTo(x + r * 0.3, y + r * 0.75, x + r * 0.1, y + r * 0.6, x + r * 0.08, y + r * 0.45); g.lineTo(x + r * 0.3, y + r); g.lineTo(x - r * 0.3, y + r); g.lineTo(x - r * 0.08, y + r * 0.45); g.bezierCurveTo(x - r * 0.1, y + r * 0.6, x - r * 0.3, y + r * 0.75, x - r * 0.55, y + r * 0.6); g.bezierCurveTo(x - r * 1.3, y + r * 0.1, x - r * 0.5, y - r * 0.4, x, y - r); }
  else { g.arc(x, y - r * 0.45, r * 0.42, 0, 7); g.moveTo(x - r * 0.05, y + r * 0.2); g.arc(x - r * 0.47, y + r * 0.2, r * 0.42, 0, 7); g.moveTo(x + r * 0.89, y + r * 0.2); g.arc(x + r * 0.47, y + r * 0.2, r * 0.42, 0, 7); g.moveTo(x + r * 0.1, y + r * 0.1); g.lineTo(x + r * 0.3, y + r); g.lineTo(x - r * 0.3, y + r); g.lineTo(x - r * 0.1, y + r * 0.1); }
  g.fill();
}
// The Rarible "R", traced from the logo, drawn into a box of the given width with its top-left at (x, y).
function logoR(g, x, y, w) {
  const k = w / 833, P = (px, py) => [x + (px - 383) * k, y + (py - 453) * k];
  const outer = [[383, 453], [1059, 453], [1185, 578], [1185, 784], [1091, 879], [1216, 1146], [1005, 1146], [896, 909], [593, 909], [593, 1146], [383, 1146]];
  const hole = [[593, 612], [941, 612], [980, 652], [980, 710], [941, 749], [593, 749]];
  g.beginPath();
  for (const poly of [outer, hole]) { poly.forEach((p, i) => { const [a, b] = P(p[0], p[1]); if (i) g.lineTo(a, b); else g.moveTo(a, b); }); g.closePath(); }
  g.fill('evenodd');
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
// the logo tile: a volt rounded square with the black R
function logoTile(g, cx, cy, size, bg = '#f8ff00', fg = '#0b0b0b') {
  g.fillStyle = bg; roundRect(g, cx - size / 2, cy - size / 2, size, size, size * 0.22); g.fill();
  g.fillStyle = fg; const w = size * 0.52; logoR(g, cx - w / 2, cy - w * 0.832 / 2, w);
}
const CW = 256, CH = 358;
const PIPS = {   // [column (0 left, 1 centre, 2 right), height 0..1]
  2: [[1, 0], [1, 1]], 3: [[1, 0], [1, 0.5], [1, 1]], 4: [[0, 0], [2, 0], [0, 1], [2, 1]], 5: [[0, 0], [2, 0], [1, 0.5], [0, 1], [2, 1]],
  6: [[0, 0], [2, 0], [0, 0.5], [2, 0.5], [0, 1], [2, 1]], 7: [[0, 0], [2, 0], [1, 0.25], [0, 0.5], [2, 0.5], [0, 1], [2, 1]],
  8: [[0, 0], [2, 0], [1, 0.25], [0, 0.5], [2, 0.5], [1, 0.75], [0, 1], [2, 1]],
  9: [[0, 0], [2, 0], [0, 1 / 3], [2, 1 / 3], [1, 0.5], [0, 2 / 3], [2, 2 / 3], [0, 1], [2, 1]],
  10: [[0, 0], [2, 0], [1, 1 / 6], [0, 1 / 3], [2, 1 / 3], [0, 2 / 3], [2, 2 / 3], [1, 5 / 6], [0, 1], [2, 1]],
};
// The top half of a court card: a king, queen or jack drawn in the classic flat style (the bottom
// half is the same picture turned round, as on real cards).
function courtHalf(g, rank, s, col) {
  const cx = CW / 2, red = s === 1 || s === 2;
  const RED = '#d3122a', GOLD = '#f2c230', BLUE = '#1e4fb0', INK = '#0b0b0b', SKIN = '#f7dcc0', HAIR = rank === 11 ? '#e8e2d2' : GOLD;
  const main = red ? RED : BLUE, second = red ? BLUE : RED;
  g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 2;
  const poly = (pts, fill) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = fill; g.fill(); g.stroke(); };
  const oval = (x, y, rx, ry, fill, stroke = true) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fillStyle = fill; g.fill(); if (stroke) g.stroke(); };
  // what they hold, behind the shoulder
  if (rank === 11) { g.lineWidth = 5; g.strokeStyle = INK; g.beginPath(); g.moveTo(176, 58); g.lineTo(176, 176); g.stroke(); g.lineWidth = 2.6; g.strokeStyle = '#dfe5ee'; g.beginPath(); g.moveTo(176, 59); g.lineTo(176, 150); g.stroke(); g.strokeStyle = INK; g.lineWidth = 2; poly([[166, 150], [186, 150], [186, 156], [166, 156]], GOLD); }
  else if (rank === 10) { g.strokeStyle = '#1c8a3c'; g.lineWidth = 3; g.beginPath(); g.moveTo(176, 176); g.quadraticCurveTo(180, 130, 174, 98); g.stroke(); g.strokeStyle = INK; g.lineWidth = 1.6; for (let k = 0; k < 5; k++) { const a = k * 1.257; oval(174 + Math.cos(a) * 7, 92 + Math.sin(a) * 7, 5.5, 5.5, red ? RED : '#ffffff'); } oval(174, 92, 4, 4, GOLD); g.lineWidth = 2; }
  else { g.lineWidth = 5; g.strokeStyle = INK; g.beginPath(); g.moveTo(80, 70); g.lineTo(80, 176); g.stroke(); g.lineWidth = 2.6; g.strokeStyle = '#b07a3a'; g.beginPath(); g.moveTo(80, 72); g.lineTo(80, 176); g.stroke(); g.strokeStyle = INK; g.lineWidth = 2; poly([[80, 52], [89, 70], [80, 78], [71, 70]], '#dfe5ee'); }
  // robe
  poly([[60, 182], [60, 152], [90, 134], [110, 128], [146, 128], [166, 134], [196, 152], [196, 182]], main);
  poly([[111, 128], [145, 128], [152, 182], [104, 182]], GOLD);
  poly([[128, 140], [135, 150], [128, 160], [121, 150]], second); poly([[128, 163], [134, 172], [128, 181], [122, 172]], second);
  g.lineWidth = 1.6; for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(cx + sx * 34, 140); g.lineTo(cx + sx * 44, 182); g.stroke(); poly([[cx + sx * 52, 150], [cx + sx * 58, 158], [cx + sx * 52, 166], [cx + sx * 46, 158]], GOLD); }
  g.lineWidth = 2;
  // collar
  if (rank === 11) { g.beginPath(); g.ellipse(cx, 131, 30, 9, 0, 0, 7); g.fillStyle = '#ffffff'; g.fill(); g.stroke(); g.fillStyle = INK; for (const dx of [-21, -11, 0, 11, 21]) { g.beginPath(); g.ellipse(cx + dx, 133 + Math.abs(dx) * -0.08, 1.8, 3, 0, 0, 7); g.fill(); } }
  else if (rank === 10) { g.beginPath(); g.ellipse(cx, 130, 24, 8, 0, 0, Math.PI); g.strokeStyle = INK; g.lineWidth = 5; g.stroke(); g.strokeStyle = '#ffffff'; g.lineWidth = 2.6; g.setLineDash([1, 5]); g.stroke(); g.setLineDash([]); g.strokeStyle = INK; g.lineWidth = 2; oval(cx, 139, 4, 4, second); }
  else poly([[cx - 24, 127], [cx + 24, 127], [cx + 12, 140], [cx, 132], [cx - 12, 140]], '#ffffff');
  // hair behind the face
  if (rank === 10) for (const sx of [-1, 1]) { oval(cx + sx * 21, 112, 10, 24, HAIR); g.lineWidth = 1.3; for (const dy of [-10, 0, 10]) { g.beginPath(); g.arc(cx + sx * 21, 112 + dy, 6, sx > 0 ? -0.6 : Math.PI - 0.6, sx > 0 ? 1.4 : Math.PI + 1.4); g.stroke(); } g.lineWidth = 2; }
  else for (const sx of [-1, 1]) { oval(cx + sx * 19, 106, 8, rank === 11 ? 17 : 15, HAIR); if (rank === 9) oval(cx + sx * 22, 118, 6, 6, HAIR); }
  // neck and face
  g.fillStyle = SKIN; g.fillRect(cx - 8, 116, 16, 14); g.strokeRect(cx - 8, 116, 16, 14);
  oval(cx, 103, 17, 21, SKIN);
  if (rank === 11) {   // the king's beard and moustache
    g.beginPath(); g.moveTo(cx - 17, 104); g.quadraticCurveTo(cx - 17, 130, cx, 136); g.quadraticCurveTo(cx + 17, 130, cx + 17, 104); g.quadraticCurveTo(cx + 9, 112, cx, 109); g.quadraticCurveTo(cx - 9, 112, cx - 17, 104); g.fillStyle = HAIR; g.fill(); g.stroke();
    g.lineWidth = 1.2; for (const dx of [-8, 0, 8]) { g.beginPath(); g.moveTo(cx + dx, 120); g.lineTo(cx + dx * 0.7, 131); g.stroke(); } g.lineWidth = 2;
  }
  g.lineWidth = 1.7;
  for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(cx + sx * 4, 96); g.quadraticCurveTo(cx + sx * 8, 93.5, cx + sx * 12, 96); g.stroke(); g.fillStyle = INK; g.beginPath(); g.ellipse(cx + sx * 7.5, 100, 2.3, 1.7, 0, 0, 7); g.fill(); }
  g.beginPath(); g.moveTo(cx + 1, 99); g.lineTo(cx - 2, 108); g.lineTo(cx + 2, 108); g.stroke();
  g.strokeStyle = RED; g.lineWidth = 2.4; g.beginPath(); g.moveTo(cx - 4.5, rank === 11 ? 114.5 : 114); g.quadraticCurveTo(cx, rank === 10 ? 117.5 : 116, cx + 4.5, rank === 11 ? 114.5 : 114); g.stroke();
  g.strokeStyle = INK; g.lineWidth = 2;
  if (rank === 10) for (const sx of [-1, 1]) oval(cx + sx * 12, 108, 3, 2, '#f2a6a6', false);
  // headwear
  if (rank === 11) {
    poly([[cx - 23, 88], [cx - 27, 58], [cx - 15, 70], [cx - 8, 52], [cx, 68], [cx + 8, 52], [cx + 15, 70], [cx + 27, 58], [cx + 23, 88]], GOLD);
    poly([[cx - 23, 80], [cx + 23, 80], [cx + 23, 88], [cx - 23, 88]], main);
    for (const [dx, dy] of [[-27, 56], [-8, 50], [8, 50], [27, 56]]) oval(cx + dx, dy, 3.6, 3.6, second); oval(cx, 84, 3, 3, GOLD);
  } else if (rank === 10) {
    poly([[cx - 21, 88], [cx - 24, 66], [cx - 12, 76], [cx, 58], [cx + 12, 76], [cx + 24, 66], [cx + 21, 88]], GOLD);
    for (const [dx, dy] of [[-24, 64], [0, 56], [24, 64]]) oval(cx + dx, dy, 3.4, 3.4, '#ffffff'); poly([[cx, 74], [cx + 5, 80], [cx, 86], [cx - 5, 80]], main);
  } else {
    g.beginPath(); g.moveTo(cx - 23, 88); g.quadraticCurveTo(cx - 30, 62, cx - 2, 62); g.quadraticCurveTo(cx + 30, 60, cx + 24, 88); g.closePath(); g.fillStyle = main; g.fill(); g.stroke();
    poly([[cx - 24, 84], [cx + 25, 84], [cx + 25, 91], [cx - 24, 91]], GOLD);
    g.beginPath(); g.moveTo(cx + 16, 80); g.quadraticCurveTo(cx + 44, 62, cx + 30, 46); g.quadraticCurveTo(cx + 30, 64, cx + 12, 72); g.closePath(); g.fillStyle = '#ffffff'; g.fill(); g.stroke();
  }
  g.fillStyle = col; suitPath(g, s, rank === 9 ? 176 : 80, 62, 11);
}
function cardAtlas() {
  const cv = document.createElement('canvas'); cv.width = CW * 13; cv.height = CH * 4;
  const g = cv.getContext('2d');
  for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) {
    const red = s === 1 || s === 2, col = red ? '#d3122a' : '#0b0b0b';
    g.save(); g.translate(r * CW, s * CH); g.beginPath(); g.rect(0, 0, CW, CH); g.clip();
    const bg = g.createLinearGradient(0, 0, CW, CH); bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#f1f0ea'); g.fillStyle = bg; g.fillRect(0, 0, CW, CH);
    const label = r === 8 ? '10' : '23456789TJQKA'[r];
    const corner = () => {
      g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `900 ${label === '10' ? 50 : 58}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
      if (label === '10') { g.save(); g.translate(36, 44); g.scale(0.78, 1); g.fillText('10', 0, 0); g.restore(); } else g.fillText(label, 36, 44);
      suitPath(g, s, 36, 92, 17);
    };
    corner(); g.save(); g.translate(CW, CH); g.rotate(Math.PI); corner(); g.restore();
    if (r <= 8) {   // 2..10: pips in the standard pattern, the lower ones upside down
      const top = 74, bot = CH - 74, xs = [92, CW / 2, CW - 92];
      for (const [c, f] of PIPS[r + 2]) { const x = xs[c], y = top + (bot - top) * f; g.save(); g.translate(x, y); if (f > 0.5) g.rotate(Math.PI); g.fillStyle = col; suitPath(g, s, 0, 0, 23); g.restore(); }
    } else if (r === 12) {   // ace: one large pip, larger on the ace of spades
      g.fillStyle = col; suitPath(g, s, CW / 2, CH / 2, s === 0 ? 92 : 62);
    } else {   // jack, queen, king: framed, the same picture at both ends
      const fx = 60, fy = 40, fw = CW - 120, fh = CH - 80;
      g.save(); roundRect(g, fx, fy, fw, fh, 8); g.clip();
      g.fillStyle = red ? '#fff2ee' : '#f1f3f6'; g.fillRect(fx, fy, fw, fh);
      g.strokeStyle = red ? '#d3122a22' : '#0b0b0b18'; g.lineWidth = 1.5; for (let i = -CH; i < CW + CH; i += 12) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + CH, CH); g.stroke(); }
      courtHalf(g, r, s, col); g.save(); g.translate(CW, CH); g.rotate(Math.PI); courtHalf(g, r, s, col); g.restore();
      g.fillStyle = '#f2c230'; g.fillRect(fx, CH / 2 - 3, fw, 6); g.fillStyle = '#0b0b0b'; g.fillRect(fx, CH / 2 - 4.5, fw, 1.5); g.fillRect(fx, CH / 2 + 3, fw, 1.5);
      g.restore(); g.strokeStyle = col; g.lineWidth = 3; roundRect(g, fx, fy, fw, fh, 8); g.stroke();
    }
    g.restore();
  }
  return cv;
}
function cardBack() {
  const W = 512, H = 716, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.save(); roundRect(g, 30, 30, W - 60, H - 60, 26); g.clip();
  g.fillStyle = '#0b0b0b'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#f8ff00';   // a field of small R's, every other row offset
  for (let row = 0, y = 44; y < H - 40; y += 34, row++) for (let x = 44 + (row % 2) * 19; x < W - 50; x += 38) logoR(g, x, y, 20);
  g.restore();
  g.strokeStyle = '#f8ff00'; g.lineWidth = 6; roundRect(g, 44, 44, W - 88, H - 88, 18); g.stroke();
  g.fillStyle = '#0b0b0b'; g.beginPath(); g.ellipse(W / 2, H / 2, 150, 150, 0, 0, 7); g.fill(); g.strokeStyle = '#f8ff00'; g.lineWidth = 6; g.stroke();
  logoTile(g, W / 2, H / 2, 190);
  return cv;
}
function feltCanvas() {
  const W = 2048, H = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const rg = g.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 900); rg.addColorStop(0, '#16407a'); rg.addColorStop(0.55, '#0d2a55'); rg.addColorStop(1, '#06142c');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H), d = img.data;   // felt grain
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const stadium = (r) => { g.beginPath(); g.moveTo(W / 2 - 520, H / 2 - r); g.lineTo(W / 2 + 520, H / 2 - r); g.arc(W / 2 + 520, H / 2, r, -Math.PI / 2, Math.PI / 2); g.lineTo(W / 2 - 520, H / 2 + r); g.arc(W / 2 - 520, H / 2, r, Math.PI / 2, 1.5 * Math.PI); g.closePath(); };
  g.shadowColor = '#fbf000'; g.shadowBlur = 18; g.strokeStyle = 'rgba(251,240,0,.75)'; g.lineWidth = 5; stadium(300); g.stroke();
  g.shadowBlur = 0; g.strokeStyle = 'rgba(56,232,255,.28)'; g.lineWidth = 2; stadium(318); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(255,255,255,.10)';
  g.font = '900 120px "Arial Black", Arial'; g.fillText('RARIBLE DROID', W / 2, H / 2 - 6);
  g.font = '700 30px Arial'; g.fillStyle = 'rgba(251,240,0,.38)'; g.fillText("NO-LIMIT TEXAS HOLD'EM", W / 2, H / 2 + 92);
  return cv;
}
function buttonCanvas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#fbf000'; g.lineWidth = 10; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke();
  g.fillStyle = '#0b1230'; g.font = '900 70px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('D', 64, 68);
  return cv;
}
const tex = (cv, aniso = 8) => { const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };

const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAb: { value: 0.0008 }, uVig: { value: 1.05 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uAb, uVig; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main(){ vec2 d = vUv - 0.5; float r2 = dot(d, d);
      vec3 c = vec3(texture2D(tDiffuse, vUv + d * uAb * (1.0 + r2 * 6.0)).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - d * uAb * (1.0 + r2 * 6.0)).b);
      c *= 1.0 - smoothstep(0.18, 0.95, r2 * uVig * 1.6) * 0.78;
      c += (h(vUv * 800.0) - 0.5) * 0.022;
      gl_FragColor = vec4(c, 1.0); }`,
};

export class Scene3D {
  constructor(canvas) {
    this.canvas = canvas; this.tweens = []; this.cards = new Map(); this.sig = new Map(); this.flyers = []; this.rings = [];
    this.mySeat = -1; this.viewSlot = 0; this.mode = 'menu'; this.time = 0; this.punch = 0; this.shake = 0; this.active = -1; this.activeFrac = 1;
    this.seatState = []; this.lastHand = -1;
  }
  slot(seat) { return this.mySeat >= 0 ? (seat - this.mySeat + this.viewSlot + 8) % 8 : seat; }
  at(seat, r, y = FELT_Y, side = 0) { const f = FRAMES[this.slot(seat)]; return V(f.c.x + f.n.x * r + f.t.x * side, y, f.c.z + f.n.z * r + f.t.z * side); }
  frameOf(seat) { return FRAMES[this.slot(seat)]; }
  get me() { return FRAMES[this.viewSlot]; }
  get portrait() { return this.viewSlot === 2; }
  boardPos(i) { const m = this.me, off = this.portrait ? 0.30 : 0; return V(m.n.x * off + m.t.x * (i - 2) * 0.178, FELT_Y, m.n.z * off + m.t.z * (i - 2) * 0.178); }
  potPos() { return this.portrait ? V(0.12, FELT_Y, 0) : V(-0.64, FELT_Y, 0); }
  deckPos() { return this.portrait ? V(0.5, FELT_Y + 0.02, 0) : V(0.64, FELT_Y + 0.02, 0); }

  async init() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.mobile = matchMedia('(pointer: coarse)').matches;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0x020308); sc.fog = new THREE.FogExp2(0x020308, 0.045);
    const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 60);

    const loader = new GLTFLoader();
    const buf = glbBytes.buffer.slice(glbBytes.byteOffset, glbBytes.byteOffset + glbBytes.byteLength);
    const gltf = await new Promise((res, rej) => loader.parse(buf, '', res, rej));
    const node = (n) => gltf.scene.children.find((c) => c.name === n);
    const prep = (o, cast = true, recv = true) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = recv; m.material.envMapIntensity = 0.22; } }); return o; };
    const byMat = (o, name) => { let hit = null; o.traverse((m) => { if (m.isMesh && m.material.name === name) hit = m; }); return hit; };

    // room + table
    const room = prep(node('Room'), false, true); sc.add(room);
    const table = this.table = prep(node('Table')); sc.add(table);
    const felt = byMat(table, 'Felt'); felt.material.map = tex(feltCanvas(), r.capabilities.getMaxAnisotropy()); felt.material.color.set(0xffffff); felt.material.roughness = 0.96; felt.material.envMapIntensity = 0.05; felt.castShadow = false;
    this.leds = []; sc.traverse((m) => { if (m.isMesh && /^Led|SeatGlow|LampGlow/.test(m.material.name)) this.leds.push(m.material); });

    // lights
    sc.add(new THREE.HemisphereLight(0x8fa6ff, 0x05060a, 0.16));
    const key = this.key = new THREE.SpotLight(0xfff1d6, 13, 9, 0.9, 0.75, 1.4); key.position.set(0, 3.1, 0); key.target.position.set(0, 0.7, 0);
    key.castShadow = true; key.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048); key.shadow.bias = -0.0004; key.shadow.radius = 5; key.shadow.camera.near = 0.5; key.shadow.camera.far = 5;
    sc.add(key, key.target);
    const rimA = new THREE.PointLight(0x38e8ff, 5, 12); rimA.position.set(-4.5, 2.2, -3); const rimB = new THREE.PointLight(0xfbf000, 3.5, 12); rimB.position.set(4.5, 2.0, 3.2); sc.add(rimA, rimB);
    const under = new THREE.PointLight(0xfbf000, 0.8, 3.5); under.position.set(0, 0.25, 0); sc.add(under);
    const act = this.actLight = new THREE.SpotLight(0xffffff, 0, 6, 0.24, 0.55, 1.2); act.position.set(0, 2.6, 0); sc.add(act, act.target);

    // seats: chair + droid, one set per seat with its own colour
    const chair = node('Chair'), body = node('DroidBody'), head = node('DroidHead');
    this.seatG = [];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group(), mats = {};
      const own = (o) => { const c = o.clone(); c.traverse((m) => { if (m.isMesh && ['Suit', 'Eye', 'SeatGlow'].includes(m.material.name)) { mats[m.material.name] = mats[m.material.name] || m.material.clone(); m.material = mats[m.material.name]; } }); return prep(c); };
      const ch = own(chair), bd = own(body), hd = own(head); hd.position.set(0, 1.07, -0.02);
      const droid = new THREE.Group(); droid.add(bd, hd); g.add(ch, droid);
      g.visible = false; sc.add(g);
      this.seatG.push({ g, droid, head: hd, mats, look: new THREE.Quaternion(), bounce: 0, droop: 0 });
    }

    // cards
    const cardNode = node('Card');
    this.atlasCanvas = cardAtlas(); this.backCanvas = cardBack();
    this.atlas = tex(this.atlasCanvas, r.capabilities.getMaxAnisotropy());
    this.backMat = new THREE.MeshStandardMaterial({ map: tex(this.backCanvas, r.capabilities.getMaxAnisotropy()), roughness: 0.6, color: 0xb0b0b0, envMapIntensity: 0.05 });
    this.edgeMat = new THREE.MeshStandardMaterial({ color: 0x8c8c8c, roughness: 0.6 });
    this.cardGeo = { front: byMat(cardNode, 'CardFront').geometry, back: byMat(cardNode, 'CardBack').geometry, edge: byMat(cardNode, 'CardEdge').geometry };
    this.glowGeo = new THREE.PlaneGeometry(0.102, 0.138).rotateX(-Math.PI / 2);
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0.0, depthWrite: false });

    // dealer button
    const btn = this.button = prep(node('Button')); byMat(btn, 'ButtonTop').material.map = tex(buttonCanvas()); btn.visible = false; sc.add(btn);

    // chips: one instanced mesh per value, colours baked into the vertices
    const chipNode = node('Chip'); this.chips = [];
    for (const [value, base, stripe] of DENOMS) {
      const parts = []; chipNode.traverse((m) => {
        if (!m.isMesh) return; const gq = m.geometry.clone(); const n = gq.attributes.position.count, col = new Float32Array(n * 3);
        const c = new THREE.Color(m.material.name === 'ChipBase' ? base : m.material.name === 'ChipStripe' ? stripe : base).convertSRGBToLinear();
        if (m.material.name === 'ChipInlay') c.lerp(new THREE.Color(stripe).convertSRGBToLinear(), 0.18);
        for (let k = 0; k < n; k++) { col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
        gq.setAttribute('color', new THREE.BufferAttribute(col, 3)); gq.deleteAttribute('uv'); parts.push(gq);
      });
      const geo = mergeGeometries(parts, false);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.05, envMapIntensity: 0.25 });
      const im = new THREE.InstancedMesh(geo, mat, 420); im.castShadow = true; im.receiveShadow = true; im.count = 0; im.frustumCulled = false; sc.add(im);
      this.chips.push({ value, im, geo, mat });
    }
    for (let i = 0; i < 36; i++) { const m = new THREE.Mesh(this.chips[1].geo, this.chips[1].mat); m.visible = false; m.castShadow = true; sc.add(m); this.flyers.push({ m, t: 1 }); }

    // turn timer: a glowing arc on the felt round the player's cards
    this.ringGeo = new THREE.RingGeometry(0.155, 0.172, 72, 1, Math.PI / 2, Math.PI * 2);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(this.ringGeo, this.ringMat); this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; sc.add(this.ring);
    this.ringBg = new THREE.Mesh(new THREE.RingGeometry(0.155, 0.172, 72), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false })); this.ringBg.rotation.x = -Math.PI / 2; this.ringBg.visible = false; sc.add(this.ringBg);
    // shockwaves and the winner's beam
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.visible = false; sc.add(m); this.rings.push({ m, t: 1 }); }
    const beamGeo = new THREE.CylinderGeometry(0.05, 0.42, 2.6, 32, 1, true); beamGeo.translate(0, 1.3, 0);
    this.beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); this.beam.visible = false; sc.add(this.beam);

    // particles
    const N = this.pN = 700; this.pPos = new Float32Array(N * 3); this.pCol = new Float32Array(N * 3); this.pVel = new Float32Array(N * 3); this.pLife = new Float32Array(N); this.pNext = 0;
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3)); pg.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    const dot = document.createElement('canvas'); dot.width = dot.height = 64; const dg = dot.getContext('2d'); const grd = dg.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, '#fff'); grd.addColorStop(0.3, 'rgba(255,255,255,.7)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); dg.fillStyle = grd; dg.fillRect(0, 0, 64, 64);
    this.points = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.05, map: new THREE.CanvasTexture(dot), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); this.points.frustumCulled = false; sc.add(this.points);
    for (let i = 0; i < N; i++) this.pPos[i * 3 + 1] = -50;
    // dust in the lamp light
    const dn = 260, dp = new Float32Array(dn * 3); for (let i = 0; i < dn; i++) { dp[i * 3] = (Math.random() - 0.5) * 5; dp[i * 3 + 1] = 0.8 + Math.random() * 2.2; dp[i * 3 + 2] = (Math.random() - 0.5) * 4; }
    const dgeo = new THREE.BufferGeometry(); dgeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dust = new THREE.Points(dgeo, new THREE.PointsMaterial({ size: 0.012, color: 0xfff3c8, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })); sc.add(this.dust);

    // post-processing: bloom, then lens (vignette, grain, a touch of colour fringing)
    const comp = this.composer = new EffectComposer(r);
    comp.addPass(new RenderPass(sc, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.7, 1.0); comp.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader); comp.addPass(this.final);
    comp.addPass(new OutputPass());
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    this.camPos = V(3.6, 2.2, 3.6); this.camTgt = V(0, 0.8, 0);
    this.setQuality(/[?&]low/.test(location.search) ? 0 : 3);
    this.resize(); this.layout();
  }
  // 3 = everything, 2 = lighter shadows and resolution, 1 = no shadows, 0 = no post effects either
  setQuality(q) {
    this.quality = q; const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, q >= 3 ? (this.mobile ? 1.5 : 2) : q === 2 ? 1.25 : 1));
    r.shadowMap.enabled = q >= 2; this.key.castShadow = q >= 2; this.dust.visible = q >= 2;
    this.scene.traverse((m) => { if (m.material) m.material.needsUpdate = true; });
    if (this.w) { r.setSize(this.w, this.h, false); this.composer.setSize(this.w, this.h); }
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.w = w; this.h = h; this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    const wantPortrait = h > w * 1.05;
    if (wantPortrait !== this.portrait) { this.viewSlot = wantPortrait ? 2 : 0; this.layout(); if (this.pub) this.sync(this.pub, this.myCards, true); }
    this.aim();
  }
  // where the camera sits for the table view
  aim() {
    const m = this.me, asp = this.camera.aspect, p = this.portrait;
    const back = p ? 2.5 : 2.7, up = p ? 3.05 : 2.25;
    this.basePos = V(m.c.x + m.n.x * back, up, m.c.z + m.n.z * back);
    this.baseTgt = p ? V(0.1, 0.72, 0) : V(0, 0.95, 0.1);
    const hHalf = (p ? 21 : 31) * Math.PI / 180;
    this.baseFov = Math.min(p ? 68 : 62, Math.max(p ? 50 : 36, 2 * Math.atan(Math.tan(hHalf) / asp) * 180 / Math.PI));
    // Close-ups (the "Table cards" and "My cards" buttons): the camera comes down over the shared
    // cards, or behind your own two cards.
    const board = this.boardPos(2), hand = this.at(this.mySeat >= 0 ? this.mySeat : 0, p ? 0.5 : 0.455, 0.83);
    const fit = (half) => 2 * Math.atan(Math.tan(half * Math.PI / 180) / asp) * 180 / Math.PI;
    this.views = {
      // a tall phone screen is narrow, so there the camera stands further back to fit all five cards
      board: { pos: board.clone().add(V(m.n.x * (p ? 1.05 : 0.5), p ? 1.5 : 0.72, m.n.z * (p ? 1.05 : 0.5))), tgt: board.clone().add(V(-m.n.x * 0.04, 0.0, -m.n.z * 0.04)), fov: p ? 66 : Math.max(24, fit(32)) },
      hand: { pos: hand.clone().add(V(m.n.x * (p ? 0.74 : 0.44), p ? 0.62 : 0.36, m.n.z * (p ? 0.74 : 0.44))), tgt: hand.clone().add(V(-m.n.x * 0.02, p ? -0.06 : -0.02, -m.n.z * 0.02)), fov: p ? 62 : Math.max(22, fit(27)) },
    };
    const k = p ? 0.1 : 0;   // leave room at the bottom for the action buttons
    this.camera.setViewOffset(this.w, this.h * (1 + k), 0, this.h * k, this.w, this.h);
  }
  setView(mySeat) { if (mySeat === this.mySeat) return; this.mySeat = mySeat; this.layout(); this.aim(); }
  layout() {
    for (let i = 0; i < 8; i++) { const s = this.seatG[i]; const f = this.frameOf(i); s.g.position.copy(this.at(i, 1.1, 0)); s.g.rotation.y = Math.atan2(-f.n.x, -f.n.z); }
    this.sig.clear();
  }

  // ---------- tweens ----------
  tween(o, to, dur, delay = 0, arc = 0, done) {
    this.tweens = this.tweens.filter((t) => t.o !== o);
    this.tweens.push({ o, p0: null, to, dur, t: -delay, arc, done });
  }
  runTweens(dt) {
    for (const t of this.tweens) {
      t.t += dt; if (t.t < 0) continue;
      if (!t.p0) { t.p0 = t.o.position.clone(); t.q0 = t.o.quaternion.clone(); t.s0 = t.o.scale.x; if (t.to.show) t.o.visible = true; }
      const x = Math.min(1, t.t / t.dur), e = easeIO(x);
      t.o.position.lerpVectors(t.p0, t.to.pos, e); t.o.position.y += Math.sin(Math.PI * x) * t.arc;
      if (t.to.quat) t.o.quaternion.slerpQuaternions(t.q0, t.to.quat, e);
      if (t.to.scale) t.o.scale.setScalar(t.s0 + (t.to.scale - t.s0) * e);
      if (x >= 1) { t.dead = true; if (t.done) t.done(); }
    }
    this.tweens = this.tweens.filter((t) => !t.dead);
  }

  // ---------- cards ----------
  makeCard() {
    const g = new THREE.Group();
    const fm = new THREE.MeshStandardMaterial({ map: this.atlas.clone(), roughness: 0.6, envMapIntensity: 0.05, color: 0x9e9e9e }); fm.map.repeat.set(1 / 13, 1 / 4);
    const f = new THREE.Mesh(this.cardGeo.front, fm), b = new THREE.Mesh(this.cardGeo.back, this.backMat), e = new THREE.Mesh(this.cardGeo.edge, this.edgeMat);
    const glow = new THREE.Mesh(this.glowGeo, this.glowMat.clone()); glow.position.y = -0.0006; glow.renderOrder = 2;
    for (const m of [f, b, e]) { m.castShadow = true; m.receiveShadow = true; }
    g.add(f, b, e, glow); this.scene.add(g);
    return { g, fm, glow, card: -2 };
  }
  face(c, card) { if (c.card === card) return; c.card = card; if (card >= 0) c.fm.map.offset.set((card >> 2) / 13, (card & 3) / 4); }
  cardQuat(n, up, tilt = 0, fan = 0) {
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(n.x, n.z) + fan);
    if (tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), tilt));
    if (!up) q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), Math.PI));
    return q;
  }

  /** Make the table look like `pub`. `my` = my own two cards (only I know them). */
  sync(pub, my, instant = false) {
    this.pub = pub; this.myCards = my;
    const want = new Map(), win = new Set(), done = pub.street === 'done', res = pub.result;
    if (done && res && res.showdown) for (const p of res.pots) for (const c of p.best) win.add(c);
    const winners = new Set(); if (done && res) for (const p of res.pots) for (const w of p.wins) winners.add(w.s);
    pub.seats.forEach((s, i) => {
      const st = this.seatG[i]; st.g.visible = !!s && i !== this.mySeat;
      if (s && (st.col !== s.col)) { st.col = s.col; st.mats.Suit.color.set(s.col).lerp(new THREE.Color(0xffffff), 0.3); st.mats.Eye.emissive.set(s.col); st.mats.Eye.color.set(s.col); st.mats.SeatGlow.emissive.set(s.col); st.mats.SeatGlow.color.set(s.col); }
      if (s) { st.folded = s.folded || !s.inHand; st.winner = winners.has(i); }
      if (!s || !s.inHand || s.folded) return;
      const mine = i === this.mySeat, known = mine && my ? my : s.cards, f = this.frameOf(i);
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1; let pos, quat, scale;
        if (mine) { scale = this.portrait ? 2.0 : 1.75; pos = this.at(i, this.portrait ? 0.5 : 0.455, FELT_Y + 0.075 * scale / 1.75 + 0.012, side * 0.05 * scale); quat = this.cardQuat(f.n, true, 0.95, -side * 0.05); }
        else if (known) { scale = 1.45; pos = this.at(i, 0.37, FELT_Y + 0.004 + k * 0.002, side * 0.068); quat = this.cardQuat(f.n.clone().negate(), true, 0, 0); }
        else { scale = 1; pos = this.at(i, 0.4, FELT_Y + 0.002 + k * 0.0016, side * 0.03); quat = this.cardQuat(f.n, false, 0, side * 0.12); }
        if (known && !mine) quat = this.cardQuat(this.me.n, true);   // shown hands turn to face whoever is watching
        const c = known ? known[k] : -1; if (win.has(c)) pos.y += mine ? 0.02 : 0.03;
        want.set('h' + i + k, { card: c, pos, quat, scale, glow: win.has(c), dim: done && res && res.showdown && !win.has(c), order: ((i - pub.button + 7) % 8) + k * 8 });
      }
    });
    pub.board.forEach((c, k) => { const pos = this.boardPos(k); if (win.has(c)) pos.y += 0.035; want.set('b' + k, { card: c, pos, quat: this.cardQuat(this.me.n, true), scale: 1.85, glow: win.has(c), dim: done && res && res.showdown && !win.has(c), order: k, board: true }); });

    const fresh = this.lastHand !== pub.hand; this.lastHand = pub.hand;
    let dealt = 0; const sounds = [];
    for (const [key, c] of this.cards) {
      if (want.has(key)) continue;
      this.cards.delete(key); this.sig.delete(key);
      const kill = () => { this.scene.remove(c.g); c.fm.map.dispose(); c.fm.dispose(); c.glow.material.dispose(); };
      if (instant) kill(); else this.tween(c.g, { pos: fresh ? this.deckPos() : this.potPos().add(V((Math.random() - 0.5) * 0.1, 0.004, (Math.random() - 0.5) * 0.1)), quat: this.cardQuat(this.me.n, false, 0, Math.random() * 3), scale: 1 }, 0.4, Math.random() * 0.1, 0.05, kill);
    }
    const newHole = [...want].filter(([k]) => !this.cards.has(k) && k[0] === 'h').sort((a, b) => a[1].order - b[1].order);
    const rank = new Map(newHole.map(([k], idx) => [k, idx]));
    for (const [key, w] of want) {
      let c = this.cards.get(key); const isNew = !c;
      if (isNew) { c = this.makeCard(); this.cards.set(key, c); c.g.position.copy(this.deckPos()); c.g.quaternion.copy(this.cardQuat(this.me.n, false)); c.g.visible = false; }
      if (w.card >= 0) this.face(c, w.card);
      const sig = [w.card, w.pos.x.toFixed(3), w.pos.y.toFixed(3), w.pos.z.toFixed(3), w.scale, w.glow].join();
      c.fm.color.setScalar(w.dim ? 0.3 : 0.62); c.wantGlow = w.glow ? 1 : 0;
      if (this.sig.get(key) === sig) continue;
      const flipped = !isNew && c.shownCard !== w.card && w.card >= 0; c.shownCard = w.card;
      this.sig.set(key, sig);
      if (instant) { this.tweens = this.tweens.filter((t) => t.o !== c.g); c.g.visible = true; c.g.position.copy(w.pos); c.g.quaternion.copy(w.quat); c.g.scale.setScalar(w.scale); continue; }
      const delay = isNew ? (w.board ? 0.15 + dealt++ * 0.16 : rank.get(key) * 0.1) : (w.glow ? 0.3 : 0);
      this.tween(c.g, { pos: w.pos, quat: w.quat, scale: w.scale, show: true }, isNew ? 0.42 : 0.5, delay, isNew ? 0.12 : flipped ? 0.07 : 0.01);
      if (isNew) sounds.push(['card', delay]); else if (flipped) sounds.push(['flip', delay]);
    }
    this.drawChips(pub);
    const b = pub.seats[pub.button];
    if (b && pub.hand > 0) { const p = this.at(pub.button, 0.33, FELT_Y, 0.2); if (!this.button.visible) { this.button.visible = true; this.button.position.copy(p); } else if (this.button.position.distanceTo(p) > 0.01) this.tween(this.button, { pos: p }, 0.7, 0, 0.08); }
    this.active = pub.toAct;
    return sounds;
  }

  // ---------- chips ----------
  drawChips(pub) {
    for (const d of this.chips) d.n = 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = V(1, 1, 1), up = V(0, 1, 0);
    const pile = (base, t, amount, maxCols, seed) => {
      let col = 0, rest = Math.max(0, Math.round(amount));
      for (const d of this.chips) {
        let n = Math.floor(rest / d.value); if (!n) continue; rest -= n * d.value;
        while (n > 0 && col < maxCols) {
          const k = Math.min(n, 14); n -= k;
          const off = (col - (maxCols - 1) / 2) * 0.053, zig = (col % 2) * 0.012;
          for (let j = 0; j < k && d.n < 420; j++) {
            const a = Math.sin(seed * 12.9 + col * 7.1 + j * 3.7) * 43758.5; const jx = ((a % 1) - 0.5) * 0.003;
            q.setFromAxisAngle(up, a % 6.28);
            m4.compose(V(base.x + t.x * off + jx, base.y + j * CHIP_H, base.z + t.z * off + zig + jx), q, s1);
            d.im.setMatrixAt(d.n++, m4);
          }
          col++;
        }
      }
    };
    pub.seats.forEach((s, i) => {
      if (!s) return; const f = this.frameOf(i);
      pile(this.at(i, 0.546, TRACK_Y), f.t, s.stack, 5, i + 1);
      if (s.bet > 0) pile(this.at(i, 0.25, FELT_Y, 0), f.t, s.bet, 4, i + 11);
    });
    if (pub.street !== 'done' && pub.pot > 0) pile(this.potPos(), this.me.t, pub.pot, 5, 99);
    for (const d of this.chips) { d.im.count = d.n; d.im.instanceMatrix.needsUpdate = true; }
  }
  fly(from, to, n = 5, delay = 0) {
    let k = 0;
    for (const f of this.flyers) { if (f.t < 1 || k >= n) continue; f.t = -delay - k * 0.035; f.from = from.clone().add(V((Math.random() - 0.5) * 0.04, 0.01 + k * 0.004, (Math.random() - 0.5) * 0.04)); f.to = to.clone().add(V((Math.random() - 0.5) * 0.06, 0.01, (Math.random() - 0.5) * 0.06)); f.spin = Math.random() * 6; k++; }
  }
  // ---------- effects ----------
  burst(pos, color, n = 60, speed = 1.4, up = 1.6) {
    const c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = this.pNext = (this.pNext + 1) % this.pN, a = Math.random() * 6.283, s = speed * (0.3 + Math.random());
      this.pPos.set([pos.x, pos.y, pos.z], i * 3); this.pVel.set([Math.cos(a) * s, up * (0.4 + Math.random()), Math.sin(a) * s], i * 3);
      const w = Math.random() < 0.25 ? 1 : 0; this.pCol.set([c.r + (1 - c.r) * w, c.g + (1 - c.g) * w, c.b + (1 - c.b) * w], i * 3); this.pLife[i] = 0.9 + Math.random() * 0.9;
    }
  }
  shock(pos, color = 0xfbf000, size = 1.4) { const r = this.rings.find((x) => x.t >= 1) || this.rings[0]; r.t = 0; r.size = size; r.m.position.copy(pos).y += 0.004; r.m.material.color.set(color); r.m.visible = true; }
  fxBet(seat, big) { this.fly(this.at(seat, 0.546, TRACK_Y), this.at(seat, 0.25), big ? 9 : 4); }
  fxAllIn(seat) { this.fxBet(seat, true); this.shock(this.at(seat, 0.25), 0xff4d6d, 2.2); this.shake = 1; this.punch = 1; this.burst(this.at(seat, 0.25, FELT_Y + 0.05), 0xff4d6d, 50, 1.2, 1.2); }
  fxCollect(pub) { pub.seats.forEach((s, i) => { if (s && s.bet > 0) this.fly(this.at(i, 0.25), this.potPos(), 4, 0.05); }); }
  fxStreet() { this.shock(V(0, FELT_Y, 0), 0x38e8ff, 1.0); }
  fxWin(seat, big, delay = 0) {
    const to = this.at(seat, 0.546, TRACK_Y);
    this.fly(this.potPos(), to, big ? 14 : 8, delay);
    this.later(delay + 0.45, () => { this.burst(to.clone().setY(0.9), 0xfbf000, big ? 160 : 70, big ? 2 : 1.3, big ? 2.6 : 1.8); this.shock(this.at(seat, 0.4), 0xfbf000, big ? 2 : 1.2); const s = this.seatG[seat]; s.bounce = 1; this.beamT = 0; this.beam.position.copy(this.at(seat, 0.75, 0.8)); this.beam.visible = true; if (big) { this.punch = 0.7; this.confetti(seat); } });
  }
  // run something a little later, on the scene's own clock (so a filmed take is repeatable)
  later(delay, fn) { (this.queue = this.queue || []).push({ at: this.time + delay, fn }); }
  confetti(seat) { const p = this.at(seat, 0.6, 2.2); for (const col of [0xfbf000, 0x38e8ff, 0xff4d6d, 0x7cff6b, 0xffffff]) this.burst(p, col, 45, 1.6, -0.2); }
  fxFold(seat) { const s = this.seatG[seat]; if (s) s.droop = 1; }

  /** Screen position (CSS pixels) of a table point; z < 1 when in front of the camera. */
  screen(v) { const p = v.clone().project(this.camera); return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, ok: p.z < 1 }; }
  plateAnchor(seat) { return seat === this.mySeat ? this.at(seat, 0.72, 0.83) : this.at(seat, 1.02, 1.62); }
  betAnchor(seat) { return this.at(seat, 0.25, FELT_Y + 0.07); }

  frame(dt) {
    this.time += dt; const t = this.time, cam = this.camera;
    this.runTweens(dt);
    if (this.queue && this.queue.length) { const due = this.queue.filter((q) => q.at <= this.time); this.queue = this.queue.filter((q) => q.at > this.time); for (const q of due) q.fn(); }
    // camera: slow orbit on the menu, a breathing seat view at the table
    let pos, tgt, fov;
    if (this.mode === 'menu') { const a = t * 0.11; pos = V(Math.cos(a) * 3.5, 1.75 + Math.sin(t * 0.2) * 0.2, Math.sin(a) * 3.5); tgt = V(0, 0.8, 0); fov = this.camera.aspect < 1 ? 62 : 42; }
    else if (this.close && this.views && this.views[this.close]) { const c = this.views[this.close]; pos = c.pos.clone().add(V(Math.sin(t * 0.31) * 0.004, Math.sin(t * 0.23) * 0.003, 0)); tgt = c.tgt; fov = c.fov - this.punch * 2; }
    else { pos = this.basePos.clone().add(V(Math.sin(t * 0.31) * 0.035, Math.sin(t * 0.23) * 0.02, 0)); tgt = this.baseTgt; fov = this.baseFov - this.punch * 4; }
    if (this.mode === 'film' && this.filmCam) { const c = this.filmCam; pos = c.pos; tgt = c.tgt; fov = c.fov - this.punch * 3; }
    const k = this.mode === 'film' ? 1 : 1 - Math.exp(-dt * (this.mode === 'menu' ? 1.2 : this.close ? 5 : 3.2));
    this.camPos.lerp(pos, k); this.camTgt.lerp(tgt, k);
    cam.position.copy(this.camPos); if (this.shake > 0.01) cam.position.add(V((Math.random() - 0.5), (Math.random() - 0.5), 0).multiplyScalar(0.05 * this.shake));
    cam.fov += (fov - cam.fov) * k; cam.lookAt(this.camTgt); cam.updateProjectionMatrix();
    this.punch *= Math.exp(-dt * 2.2); this.shake *= Math.exp(-dt * 6);
    this.final.uniforms.uTime.value = t % 10; this.final.uniforms.uAb.value = 0.0008 + this.punch * 0.006; this.bloom.strength = 0.42 + this.punch * 0.5;
    // turn timer + the light on whoever must act
    const act = this.active >= 0 && this.pub && this.pub.seats[this.active];
    this.ring.visible = this.ringBg.visible = !!act;
    this.actLight.intensity += ((act ? 3.5 : 0) - this.actLight.intensity) * Math.min(1, dt * 6);
    if (act) {
      const p = this.at(this.active, this.active === this.mySeat ? 0.45 : 0.4, FELT_Y + 0.0015);
      this.ring.position.copy(p); this.ringBg.position.copy(p); this.actLight.target.position.lerp(this.at(this.active, 0.75, 0.8), Math.min(1, dt * 7));
      const fr = Math.max(0, Math.min(1, this.activeFrac)); this.ringGeo.setDrawRange(0, Math.ceil(fr * 72) * 6);
      this.ringMat.color.setHSL(0.16 * Math.min(1, fr * 2.2), 1, 0.5); this.ringMat.opacity = fr < 0.25 ? 0.6 + 0.4 * Math.sin(t * 14) : 0.95;
    }
    // droids
    for (let i = 0; i < 8; i++) {
      const s = this.seatG[i]; if (!s.g.visible) continue;
      s.droop += ((s.folded ? 1 : 0) - s.droop) * Math.min(1, dt * 4); s.bounce *= Math.exp(-dt * 1.6);
      let yaw = 0, pitch = 0.12 + Math.sin(t * 0.9 + i) * 0.03;
      if (!s.folded && this.active >= 0 && this.active !== i) { const d = this.at(this.active, 0.9, 0).sub(s.g.position); const local = Math.atan2(d.x, d.z) - s.g.rotation.y; yaw = Math.atan2(Math.sin(local), Math.cos(local)); yaw = Math.max(-1.1, Math.min(1.1, yaw)); }
      if (this.active === i) { pitch = 0.42 + Math.sin(t * 2.2) * 0.05; yaw = Math.sin(t * 0.7) * 0.15; }
      pitch += s.droop * 0.5; if (s.winner) { pitch = -0.25; yaw = Math.sin(t * 9) * 0.25 * s.bounce; }
      s.look.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')); s.head.quaternion.slerp(s.look, Math.min(1, dt * 5));
      s.droid.position.y = Math.abs(Math.sin(t * 9)) * 0.09 * s.bounce + Math.sin(t * 1.3 + i * 2) * 0.004;
      s.mats.Eye.emissiveIntensity = (1 - s.droop * 0.85) * (this.active === i ? 5 + Math.sin(t * 6) * 2 : 4);
      s.mats.SeatGlow.emissiveIntensity = this.active === i ? 4 + Math.sin(t * 6) * 2 : s.winner ? 6 : 1.6 * (1 - s.droop * 0.7);
    }
    for (const c of this.cards.values()) { const o = c.glow.material; o.opacity += ((c.wantGlow ? 0.85 + Math.sin(t * 5) * 0.15 : 0) - o.opacity) * Math.min(1, dt * 5); c.glow.visible = o.opacity > 0.01; }
    // flying chips
    for (const f of this.flyers) {
      if (f.t >= 1) continue; f.t += dt / 0.42; if (f.t < 0) continue;
      const x = Math.min(1, f.t), e = ease(x); f.m.visible = x < 1;
      f.m.position.lerpVectors(f.from, f.to, e); f.m.position.y += Math.sin(Math.PI * x) * 0.16; f.m.rotation.set(f.spin * (1 - x), f.spin * x * 2, 0);
    }
    for (const r of this.rings) { if (r.t >= 1) continue; r.t += dt / 0.8; const x = Math.min(1, r.t); r.m.scale.setScalar(0.05 + ease(x) * r.size); r.m.material.opacity = (1 - x) * 0.8; r.m.visible = x < 1; }
    if (this.beam.visible) { this.beamT += dt; const x = this.beamT / 2.6; this.beam.material.opacity = Math.sin(Math.PI * Math.min(1, x)) * 0.16; this.beam.rotation.y = t; if (x >= 1) this.beam.visible = false; }
    // particles
    let any = false;
    for (let i = 0; i < this.pN; i++) {
      if (this.pLife[i] <= 0) continue; any = true; this.pLife[i] -= dt; const j = i * 3;
      this.pVel[j + 1] -= 2.6 * dt; this.pPos[j] += this.pVel[j] * dt; this.pPos[j + 1] += this.pVel[j + 1] * dt; this.pPos[j + 2] += this.pVel[j + 2] * dt;
      const fade = Math.exp(-dt * 1.8); this.pCol[j] *= fade; this.pCol[j + 1] *= fade; this.pCol[j + 2] *= fade;
      if (this.pLife[i] <= 0) this.pPos[j + 1] = -50;
    }
    if (any || this.pDirty) { this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true; this.pDirty = any; }
    this.dust.rotation.y = t * 0.02;
    const pulse = 0.85 + Math.sin(t * 1.4) * 0.15; for (const m of this.leds) if (m.name !== 'SeatGlow') m.emissiveIntensity = (m.name === 'LampGlow' ? 3 : 2.2) * pulse;
    // slow device: step the picture quality down until the game runs smoothly
    this.fpsT = (this.fpsT || 0) + dt; this.fpsN = (this.fpsN || 0) + 1;
    if (this.fpsT > 2.5) { const fps = this.fpsN / this.fpsT; this.fpsT = this.fpsN = 0; if (fps < 26 && this.quality > 0 && !/[?&]hq/.test(location.search)) this.setQuality(this.quality - 1); }
    if (this.skipRender) return;
    if (this.quality > 0) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
}
