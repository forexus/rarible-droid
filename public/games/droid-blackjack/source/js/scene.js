// Everything drawn in 3D: the Blender-built blackjack table and room, cards, chips, droids, the dealer, lights and effects.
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
const FELT_Y = 0.7604, TRACK_Y = 0.766, HALF = 0.65, SEATS = 5;
// A place at the table: c = centre of the curve it sits on, n = pointing outwards from the table, t = the sitter's right.
const frame = (cx, nx, nz) => ({ c: V(cx, 0, 0), n: V(nx, 0, nz), t: V(nz, 0, -nx) });
const turn = (deg) => [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)];
// Two ways to lay the table out. Wide screens: the dealer stands at the far long side and the five
// players sit along the near side. Tall phone screens: the dealer stands at the far end and the
// players sit round the near end, so everything fits a narrow picture. Seat 0 (first to act) is
// on the dealer's left, which is the right-hand side of the picture.
const LAYOUTS = {
  wide: {
    seats: [[HALF, 80], [HALF, 25], [0, 0], [-HALF, -25], [-HALF, -80]].map(([cx, a]) => frame(cx, ...turn(a))),
    dealer: frame(0, 0, -1), cards: V(0, FELT_Y, -0.28), shoe: [0.55, 0.08], rack: 0.585, cardScale: 1.7,
  },
  tall: {
    seats: [frame(-0.15, 0, 1), frame(-HALF, -turn(50)[1], turn(50)[0]), frame(-HALF, -1, 0), frame(-HALF, -turn(50)[1], -turn(50)[0]), frame(-0.15, 0, -1)],
    dealer: frame(HALF, 1, 0), cards: V(0.05, FELT_Y, 0), shoe: [0.36, 0.5], rack: 0.585, cardScale: 2.1,
  },
};
const DENOMS = [[5000, '#fbf000', '#111111'], [1000, '#d9a520', '#111111'], [500, '#7a3ff0', '#ffffff'], [100, '#17181f', '#ffffff'], [50, '#38e8ff', '#0b1230'], [10, '#d4121f', '#ffffff'], [5, '#1e9e4a', '#ffffff']];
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
  const rg = g.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 900); rg.addColorStop(0, '#8a1522'); rg.addColorStop(0.55, '#5c0c16'); rg.addColorStop(1, '#2b040a');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H), d = img.data;   // felt grain
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const stadium = (r) => { g.beginPath(); g.moveTo(W / 2 - 520, H / 2 - r); g.lineTo(W / 2 + 520, H / 2 - r); g.arc(W / 2 + 520, H / 2, r, -Math.PI / 2, Math.PI / 2); g.lineTo(W / 2 - 520, H / 2 + r); g.arc(W / 2 - 520, H / 2, r, Math.PI / 2, 1.5 * Math.PI); g.closePath(); };
  g.shadowColor = '#fbf000'; g.shadowBlur = 18; g.strokeStyle = 'rgba(251,240,0,.75)'; g.lineWidth = 5; stadium(300); g.stroke();
  g.shadowBlur = 0; g.strokeStyle = 'rgba(255,170,150,.3)'; g.lineWidth = 2; stadium(318); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(255,255,255,.11)';
  g.font = '900 120px "Arial Black", Arial'; g.fillText('RARIBLE DROID', W / 2, H / 2 - 22);
  g.font = '800 34px "Arial Black", Arial'; g.fillStyle = 'rgba(251,240,0,.5)'; g.fillText('BLACKJACK PAYS 3 TO 2', W / 2, H / 2 + 74);
  g.font = '700 21px Arial'; g.fillStyle = 'rgba(255,255,255,.34)'; g.fillText('DEALER MUST DRAW TO 16 AND STAND ON ALL 17s  ·  INSURANCE PAYS 2 TO 1', W / 2, H / 2 + 122);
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
    this.mySeat = -1; this.tall = false; this.mode = 'menu'; this.time = 0; this.punch = 0; this.shake = 0; this.active = null; this.activeFrac = 1;
  }
  get L() { return LAYOUTS[this.tall ? 'tall' : 'wide']; }
  slot(seat) { return this.mySeat >= 0 ? (seat - this.mySeat + 2 + SEATS) % SEATS : seat; }
  frameOf(seat) { return this.L.seats[this.slot(seat)]; }
  at(seat, r, y = FELT_Y, side = 0) { const f = this.frameOf(seat); return V(f.c.x + f.n.x * r + f.t.x * side, y, f.c.z + f.n.z * r + f.t.z * side); }
  get me() { return this.L.seats[2]; }
  // the dealer's side of the table
  dealerAt(r, y = FELT_Y, side = 0) { const f = this.L.dealer; return V(f.c.x + f.n.x * r + f.t.x * side, y, f.c.z + f.n.z * r + f.t.z * side); }
  dealerCard(k, n) { const m = this.me, w = Math.min(0.15, 0.62 / Math.max(1, n)) * this.L.cardScale / 1.55; return this.L.cards.clone().add(V(m.t.x, 0, m.t.z).multiplyScalar((k - (n - 1) / 2) * w)).setY(FELT_Y + 0.002 + k * 0.0012); }
  beside(lat, back, y = FELT_Y) { const d = this.L.dealer, left = V(d.n.z, 0, -d.n.x).negate(); return this.L.cards.clone().add(left.multiplyScalar(lat)).add(V(d.n.x, 0, d.n.z).multiplyScalar(back)).setY(y); }
  shoePos() { return this.beside(this.L.shoe[0], this.L.shoe[1]); }
  discardPos() { return this.beside(-this.L.shoe[0], this.L.shoe[1]); }
  deckPos() { const d = this.L.dealer; return this.shoePos().add(V(-d.n.x * 0.1, 0.07, -d.n.z * 0.1)); }
  rackPos() { return this.dealerAt(this.L.rack, TRACK_Y); }
  // where a seat's hands lie: several hands (after a split) sit side by side, a little smaller
  handPlan(seat, hands) {
    const mine = seat === this.mySeat, budget = mine ? (this.tall ? 0.36 : 0.56) : (this.tall ? 0.22 : 0.26);
    const scale = (mine ? (this.tall ? 1.7 : 1.9) : this.tall ? 1.0 : 1.15) * (hands > 2 ? 0.7 : hands > 1 ? 0.84 : 1);
    return { budget, scale, gap: budget / hands, r: mine ? 0.355 : 0.385, bet: mine ? 0.13 : 0.2 };
  }
  handSide(seat, h, hands) { return (h - (hands - 1) / 2) * this.handPlan(seat, hands).gap; }
  betSpot(seat, h = 0, hands = 1, y = FELT_Y) { const p = this.handPlan(seat, hands); return this.at(seat, p.bet, y, this.handSide(seat, h, hands) * 0.8); }
  stackSpot(seat) { return this.at(seat, 0.546, TRACK_Y); }

  async init() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.mobile = matchMedia('(pointer: coarse)').matches;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(0x070203); sc.fog = new THREE.FogExp2(0x070203, 0.045);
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
    for (const m of this.leds) if (m.name === 'LedCyan') { m.color.set(0xff1420); m.emissive.set(0xff1420); }

    // lights
    sc.add(new THREE.HemisphereLight(0xffc8a0, 0x0a0505, 0.16));
    const key = this.key = new THREE.SpotLight(0xfff1d6, 13, 9, 0.9, 0.75, 1.4); key.position.set(0, 3.1, 0); key.target.position.set(0, 0.7, 0);
    key.castShadow = true; key.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048); key.shadow.bias = -0.0004; key.shadow.radius = 5; key.shadow.camera.near = 0.5; key.shadow.camera.far = 5;
    sc.add(key, key.target);
    const rimA = new THREE.PointLight(0xff3040, 5, 12); rimA.position.set(-4.5, 2.2, -3); const rimB = new THREE.PointLight(0xfbf000, 3.5, 12); rimB.position.set(4.5, 2.0, 3.2); sc.add(rimA, rimB);
    const under = new THREE.PointLight(0xff5a3c, 0.8, 3.5); under.position.set(0, 0.25, 0); sc.add(under);
    const act = this.actLight = new THREE.SpotLight(0xffffff, 0, 6, 0.24, 0.55, 1.2); act.position.set(0, 2.6, 0); sc.add(act, act.target);

    // seats: chair + droid, one set per seat with its own colour; and the dealer, standing
    const chair = node('Chair'), body = node('DroidBody'), head = node('DroidHead');
    const figure = (withChair) => {
      const g = new THREE.Group(), mats = {};
      const own = (o) => { const c = o.clone(); c.traverse((m) => { if (m.isMesh && ['Suit', 'Eye', 'SeatGlow'].includes(m.material.name)) { mats[m.material.name] = mats[m.material.name] || m.material.clone(); m.material = mats[m.material.name]; } }); return prep(c); };
      const bd = own(body), hd = own(head); hd.position.set(0, 1.07, -0.02);
      const droid = new THREE.Group(); droid.add(bd, hd); g.add(droid); if (withChair) g.add(own(chair));
      g.visible = false; sc.add(g);
      return { g, droid, head: hd, mats, look: new THREE.Quaternion(), bounce: 0, droop: 0 };
    };
    this.seatG = []; for (let i = 0; i < SEATS; i++) this.seatG.push(figure(true));
    const dl = this.dealer = figure(false); dl.g.visible = true; dl.droid.scale.setScalar(1.14);
    dl.mats.Suit.color.set(0x1a1a22); dl.mats.Eye.color.set(0xff0a14); dl.mats.Eye.emissive.set(0xff0a14);
    const tie = prep(node('BowTie')); tie.position.set(0, 0.985, 0.135); tie.scale.setScalar(1.25); dl.droid.add(tie);

    // the dealer's kit
    this.shoe = prep(node('Shoe')); this.discard = prep(node('Discard')); this.rack = prep(node('Rack')); sc.add(this.shoe, this.discard, this.rack);

    // cards
    const cardNode = node('Card');
    this.atlasCanvas = cardAtlas(); this.backCanvas = cardBack();
    this.atlas = tex(this.atlasCanvas, r.capabilities.getMaxAnisotropy());
    this.backMat = new THREE.MeshStandardMaterial({ map: tex(this.backCanvas, r.capabilities.getMaxAnisotropy()), roughness: 0.6, color: 0xb0b0b0, envMapIntensity: 0.05 });
    this.edgeMat = new THREE.MeshStandardMaterial({ color: 0x8c8c8c, roughness: 0.6 });
    for (const o of [this.shoe, this.discard]) o.traverse((m) => { if (m.isMesh && m.material.name === 'CardBack') m.material = this.backMat; else if (m.isMesh && m.material.name === 'CardEdge') m.material = this.edgeMat; });
    this.cardGeo = { front: byMat(cardNode, 'CardFront').geometry, back: byMat(cardNode, 'CardBack').geometry, edge: byMat(cardNode, 'CardEdge').geometry };
    this.glowGeo = new THREE.PlaneGeometry(0.102, 0.138).rotateX(-Math.PI / 2);
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0.0, depthWrite: false });

    // betting circles printed on the felt, one per seat
    this.spots = [];
    for (let i = 0; i < SEATS; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(0.056, 0.061, 56), new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0.5, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = 1; sc.add(m); this.spots.push(m); }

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
    for (let i = 0; i < 36; i++) { const m = new THREE.Mesh(this.chips[i % 2 ? 3 : 5].geo, this.chips[i % 2 ? 3 : 5].mat); m.visible = false; m.castShadow = true; sc.add(m); this.flyers.push({ m, t: 1 }); }

    // turn timer: a glowing arc on the felt round the bet of the hand being played
    this.ringGeo = new THREE.RingGeometry(0.074, 0.088, 72, 1, Math.PI / 2, Math.PI * 2);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(this.ringGeo, this.ringMat); this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; this.ring.renderOrder = 2; sc.add(this.ring);
    // shockwaves and the winner's beam
    for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color: 0xfbf000, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.visible = false; sc.add(m); this.rings.push({ m, t: 1 }); }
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
    const tall = h > w * 1.05;
    if (tall !== this.tall) { this.tall = tall; this.layout(); if (this.pub) this.sync(this.pub, true); }
    this.aim();
  }
  // where the camera sits for the table view
  aim() {
    const m = this.me, asp = this.camera.aspect, p = this.tall;
    const back = p ? 1.6 : 2.7, up = p ? 2.6 : 2.25;
    this.basePos = V(m.c.x + m.n.x * back, up, m.c.z + m.n.z * back);
    this.baseTgt = p ? V(-0.05, 0.76, 0) : V(0, 0.95, 0.1);
    const hHalf = (p ? 21 : 31) * Math.PI / 180;
    this.baseFov = Math.min(p ? 68 : 62, Math.max(p ? 50 : 36, 2 * Math.atan(Math.tan(hHalf) / asp) * 180 / Math.PI));
    // Close-ups (the "Dealer cards" and "My cards" buttons): the camera comes down over the cards.
    const board = this.L.cards.clone(), hand = this.at(this.mySeat >= 0 ? this.mySeat : 2, 0.33, FELT_Y);
    const fit = (half) => 2 * Math.atan(Math.tan(half * Math.PI / 180) / asp) * 180 / Math.PI;
    this.views = {
      board: { pos: board.clone().add(V(m.n.x * (p ? 1.0 : 0.5), p ? 1.4 : 0.72, m.n.z * (p ? 1.0 : 0.5))), tgt: board.clone().add(V(-m.n.x * 0.04, 0.0, -m.n.z * 0.04)), fov: p ? 62 : Math.max(24, fit(30)) },
      hand: { pos: hand.clone().add(V(m.n.x * (p ? 0.6 : 0.4), p ? 1.05 : 0.7, m.n.z * (p ? 0.6 : 0.4))), tgt: hand.clone().add(V(-m.n.x * 0.05, 0, -m.n.z * 0.05)), fov: p ? 58 : Math.max(24, fit(30)) },
    };
    const k = p ? 0.1 : 0;   // leave room at the bottom for the action buttons
    this.camera.setViewOffset(this.w, this.h * (1 + k), 0, this.h * k, this.w, this.h);
  }
  setView(mySeat) { if (mySeat === this.mySeat) return; this.mySeat = mySeat; this.layout(); this.aim(); }
  layout() {
    for (let i = 0; i < SEATS; i++) { const s = this.seatG[i]; const f = this.frameOf(i); s.g.position.copy(this.at(i, 1.1, 0)); s.g.rotation.y = Math.atan2(-f.n.x, -f.n.z); this.spots[i].position.copy(this.betSpot(i, 0, 1, FELT_Y + 0.0012)); }
    const d = this.L.dealer, yaw = Math.atan2(-d.n.x, -d.n.z);
    this.dealer.g.position.copy(this.dealerAt(1.02, 0.1)); this.dealer.g.rotation.y = yaw;
    this.rack.position.copy(this.rackPos()); this.rack.rotation.y = yaw;
    this.shoe.position.copy(this.shoePos()); this.shoe.rotation.y = yaw - 0.5;
    this.discard.position.copy(this.discardPos()); this.discard.rotation.y = yaw + 0.35;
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
  // where card k of a hand lies
  cardSpot(seat, h, hands, k, n, sideways) {
    const p = this.handPlan(seat, hands), cw = 0.09 * p.scale;
    const dx = Math.min(0.046 * p.scale, (p.gap - cw - 0.015) / Math.max(1, n - 1));
    const pos = this.at(seat, p.r, FELT_Y + 0.002 + k * 0.0012, this.handSide(seat, h, hands) + (k - (n - 1) / 2) * dx);
    return { pos, quat: this.cardQuat(this.me.n, true, 0, sideways ? Math.PI / 2 : 0), scale: p.scale };
  }

  /** Make the table look like `pub` (what the server says is on the table). */
  sync(pub, instant = false) {
    this.pub = pub;
    const want = new Map(), done = pub.phase === 'done', seen = {};
    // a card keeps its identity when a hand is split, so it slides across instead of changing face
    const key = (owner, card) => { const k = owner + ':' + card; seen[k] = (seen[k] || 0) + 1; return k + ':' + seen[k]; };
    const nd = pub.dealer.length;
    pub.dealer.forEach((c, k) => want.set('d' + k, { card: c, pos: this.dealerCard(k, nd), quat: this.cardQuat(this.me.n, c >= 0), scale: this.L.cardScale, glow: false, dim: false, order: k * 10 + 9 }));
    pub.seats.forEach((s, i) => {
      const st = this.seatG[i]; st.g.visible = !!s && i !== this.mySeat;
      if (s && (st.col !== s.col)) { st.col = s.col; st.mats.Suit.color.set(s.col).lerp(new THREE.Color(0xffffff), 0.3); st.mats.Eye.emissive.set(s.col); st.mats.Eye.color.set(s.col); st.mats.SeatGlow.emissive.set(s.col); st.mats.SeatGlow.color.set(s.col); }
      if (!s) return;
      st.idle = !s.inRound && pub.phase !== 'bet' && pub.phase !== 'idle'; st.winner = done && s.net > 0;
      s.hands.forEach((hand, h) => hand.cards.forEach((c, k) => {
        const spot = this.cardSpot(i, h, s.hands.length, k, hand.cards.length, k === 2 && hand.cards.length === 3 && hand.bet > 0 && hand.state === 'double');
        const won = done && (hand.result === 'win' || hand.result === 'bj'), lost = hand.state === 'bust' || hand.state === 'surrender' || (done && hand.result === 'lose');
        if (won) spot.pos.y += 0.012;
        want.set(key('s' + i, c), { card: c, ...spot, glow: won, dim: lost, order: k * 10 + this.slot(i) });
      }));
    });
    const sounds = [];
    for (const [k, c] of this.cards) {
      if (want.has(k)) continue;
      this.cards.delete(k); this.sig.delete(k);
      const kill = () => { this.scene.remove(c.g); c.fm.map.dispose(); c.fm.dispose(); c.glow.material.dispose(); };
      if (instant) kill(); else this.tween(c.g, { pos: this.discardPos().add(V(0, 0.06, 0)), quat: this.cardQuat(this.me.n, false, 0, 0.3), scale: 1 }, 0.45, Math.random() * 0.18, 0.1, kill);
    }
    const fresh = [...want].filter(([k]) => !this.cards.has(k)).sort((a, b) => a[1].order - b[1].order);
    const rank = new Map(fresh.map(([k], idx) => [k, idx]));
    for (const [k, w] of want) {
      let c = this.cards.get(k); const isNew = !c;
      if (isNew) { c = this.makeCard(); this.cards.set(k, c); c.g.position.copy(this.deckPos()); c.g.quaternion.copy(this.cardQuat(this.me.n, false)); c.g.visible = false; }
      if (w.card >= 0) this.face(c, w.card);
      const sig = [w.card, w.pos.x.toFixed(3), w.pos.y.toFixed(3), w.pos.z.toFixed(3), w.scale.toFixed(2), w.glow, w.quat.y.toFixed(2)].join();
      c.fm.color.setScalar(w.dim ? 0.3 : 0.62); c.wantGlow = w.glow ? 1 : 0;
      if (this.sig.get(k) === sig) continue;
      const flipped = !isNew && c.shownCard !== w.card && w.card >= 0; c.shownCard = w.card;
      this.sig.set(k, sig);
      if (instant) { this.tweens = this.tweens.filter((t) => t.o !== c.g); c.g.visible = true; c.g.position.copy(w.pos); c.g.quaternion.copy(w.quat); c.g.scale.setScalar(w.scale); continue; }
      const delay = isNew ? rank.get(k) * 0.27 : 0;
      this.tween(c.g, { pos: w.pos, quat: w.quat, scale: w.scale, show: true }, isNew ? 0.4 : 0.45, delay, isNew ? 0.12 : flipped ? 0.09 : 0.012);
      if (isNew) sounds.push(['card', delay]); else if (flipped) sounds.push(['flip', 0]);
    }
    this.drawChips(pub);
    this.active = pub.turn;
    return sounds;
  }

  // ---------- chips ----------
  drawChips(pub) {
    for (const d of this.chips) d.n = 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = V(1, 1, 1), up = V(0, 1, 0);
    // `spread` keeps one of each bigger chip back so a stack shows several colours
    const pile = (base, t, amount, maxCols, seed, spread = false) => {
      let col = 0, rest = Math.max(0, Math.round(amount));
      this.chips.forEach((d, di) => {
        let n = Math.floor(rest / d.value); if (!n) return;
        if (spread && di < this.chips.length - 2) n = Math.max(0, n - 1);
        rest -= n * d.value;
        while (n > 0 && col < maxCols) {
          const k = Math.min(n, 12); n -= k;
          const off = (col - (maxCols - 1) / 2) * 0.053, zig = (col % 2) * 0.012;
          for (let j = 0; j < k && d.n < 400; j++) {
            const a = Math.sin(seed * 12.9 + col * 7.1 + j * 3.7) * 43758.5; const jx = ((a % 1) - 0.5) * 0.003;
            q.setFromAxisAngle(up, a % 6.28);
            m4.compose(V(base.x + t.x * off + jx, base.y + j * CHIP_H, base.z + t.z * off + zig + jx), q, s1);
            d.im.setMatrixAt(d.n++, m4);
          }
          col++;
        }
      });
    };
    const done = pub.phase === 'done';
    pub.seats.forEach((s, i) => {
      if (!s) return; const f = this.frameOf(i), H = Math.max(1, s.hands.length);
      pile(this.stackSpot(i), f.t, s.stack, 6, i + 1, true);
      if (!s.hands.length && s.wager > 0) pile(this.betSpot(i), f.t, s.wager, 2, i + 11);
      s.hands.forEach((hand, h) => { const amount = done ? hand.pay : hand.state === 'bust' || hand.state === 'surrender' ? 0 : hand.bet; if (amount > 0) pile(this.betSpot(i, h, H), f.t, amount, 2, i * 7 + h + 11); });
      if (s.ins > 0 && !done) pile(this.at(i, 0.06, FELT_Y, 0.07), f.t, s.ins, 1, i + 40);
    });
    // the dealer's rack: rows of chips standing on edge
    const d = this.L.dealer, fwd = V(-d.n.x, 0, -d.n.z), right = V(fwd.z, 0, -fwd.x), base = this.rackPos();
    q.setFromUnitVectors(up, fwd);
    [20, 14, 18, 20, 16, 11].forEach((n, row) => {
      const dn = this.chips[row % this.chips.length], x = (row - 2.5) * 0.08;
      for (let k = 0; k < n && dn.n < 420; k++) { m4.compose(base.clone().add(right.clone().multiplyScalar(x)).add(fwd.clone().multiplyScalar(0.052 - k * 0.0054)).setY(base.y + 0.018 + 0.0235), q, s1); dn.im.setMatrixAt(dn.n++, m4); }
    });
    for (const dd of this.chips) { dd.im.count = dd.n; dd.im.instanceMatrix.needsUpdate = true; }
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
  later(delay, fn) { (this.queue = this.queue || []).push({ at: this.time + delay, fn }); }
  confetti(seat) { const p = this.at(seat, 0.6, 2.2); for (const col of [0xfbf000, 0xff1f2e, 0xffa000, 0x7cff6b, 0xffffff]) this.burst(p, col, 45, 1.6, -0.2); }
  fxBet(seat, big) { this.fly(this.stackSpot(seat), this.betSpot(seat), big ? 8 : 4); }
  fxBust(seat, h, hands) { const p = this.at(seat, 0.385, FELT_Y, this.handSide(seat, h, hands)); this.shock(p, 0xff2a3c, 1.1); this.burst(p.clone().setY(FELT_Y + 0.05), 0xff2a3c, 34, 0.9, 1.0); this.shake = Math.max(this.shake, seat === this.mySeat ? 0.8 : 0.3); const s = this.seatG[seat]; if (s) s.droop = 1; }
  fxBlackjack(seat) { const p = this.at(seat, 0.385); this.shock(p, 0xfbf000, 2.0); this.burst(p.clone().setY(FELT_Y + 0.06), 0xfbf000, 120, 1.7, 2.3); this.punch = 0.8; this.confetti(seat); const s = this.seatG[seat]; if (s) s.bounce = 1; }
  fxDealer(color = 0xff2a3c) { this.shock(this.L.cards.clone(), color, 1.8); this.burst(this.L.cards.clone().setY(FELT_Y + 0.06), color, 60, 1.3, 1.5); this.dealer.bounce = 0.5; }
  fxReveal() { this.shock(this.L.cards.clone(), 0xffffff, 0.9); this.dealer.bounce = 0.3; }
  // chips cross the table when a hand is paid or lost
  fxPay(seat, h, hands, kind, delay = 0) {
    const spot = this.betSpot(seat, h, hands), stack = this.stackSpot(seat), rack = this.rackPos().setY(FELT_Y);
    if (kind === 'lose') { this.fly(spot, rack, 4, delay); return; }
    if (kind === 'push' || kind === 'surrender') { this.fly(spot, stack, 3, delay + 0.9); return; }
    const big = kind === 'bj';
    this.fly(rack, spot, big ? 9 : 5, delay); this.fly(spot, stack, big ? 12 : 7, delay + 1.3);
    this.later(delay + 0.4, () => { this.burst(spot.clone().setY(0.86), 0xfbf000, big ? 110 : 50, big ? 1.8 : 1.2, big ? 2.4 : 1.7); this.shock(spot, 0xfbf000, big ? 1.8 : 1.1); const s = this.seatG[seat]; if (s) s.bounce = 1; if (seat === this.mySeat || big) { this.beamT = 0; this.beam.position.copy(this.at(seat, 0.75, 0.8)); this.beam.visible = true; } });
  }

  /** Screen position (CSS pixels) of a table point; z < 1 when in front of the camera. */
  screen(v) { const p = v.clone().project(this.camera); return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, ok: p.z < 1 }; }
  plateAnchor(seat) { return seat === this.mySeat ? this.at(seat, 0.74, 0.83) : this.at(seat, 1.02, 1.62); }
  dealerAnchor() { return this.L.cards.clone().add(V(-this.me.n.x * 0.2, 0.06, -this.me.n.z * 0.2)); }
  handAnchor(seat, h, hands) { const p = this.handPlan(seat, hands); return this.at(seat, p.r - 0.075 * p.scale - 0.02, FELT_Y + 0.02, this.handSide(seat, h, hands)); }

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
    const turn = this.active && this.pub && this.pub.seats[this.active[0]] ? this.active : null, who = turn ? turn[0] : -1;
    this.ring.visible = !!turn;
    this.actLight.intensity += ((turn ? 3.5 : 0) - this.actLight.intensity) * Math.min(1, dt * 6);
    if (turn) {
      const hands = Math.max(1, this.pub.seats[who].hands.length);
      this.ring.position.copy(this.betSpot(who, turn[1], hands, FELT_Y + 0.0016)); this.actLight.target.position.lerp(this.at(who, 0.6, 0.8), Math.min(1, dt * 7));
      const fr = Math.max(0, Math.min(1, this.activeFrac)); this.ringGeo.setDrawRange(0, Math.ceil(fr * 72) * 6);
      this.ringMat.color.setHSL(0.16 * Math.min(1, fr * 2.2), 1, 0.5); this.ringMat.opacity = fr < 0.25 ? 0.6 + 0.4 * Math.sin(t * 14) : 0.95;
    }
    // droids
    const figures = [...this.seatG, this.dealer];
    figures.forEach((s, i) => {
      if (!s.g.visible) return; const dealer = s === this.dealer;
      s.droop += ((s.idle ? 1 : 0) - s.droop) * Math.min(1, dt * 3); s.bounce *= Math.exp(-dt * 1.6);
      let yaw = 0, pitch = 0.12 + Math.sin(t * 0.9 + i) * 0.03;
      const lookAt = (p) => { const d = p.clone().sub(s.g.position); const local = Math.atan2(d.x, d.z) - s.g.rotation.y; yaw = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(local), Math.cos(local)))); };
      if (dealer) { pitch = 0.3; if (who >= 0) lookAt(this.at(who, 0.9, 0)); else yaw = Math.sin(t * 0.5) * 0.25; }
      else if (who === i) { pitch = 0.42 + Math.sin(t * 2.2) * 0.05; yaw = Math.sin(t * 0.7) * 0.15; }
      else if (!s.idle) lookAt(who >= 0 ? this.at(who, 0.9, 0) : this.L.cards);
      pitch += s.droop * 0.4; if (s.winner) { pitch = -0.25; yaw = Math.sin(t * 9) * 0.25 * s.bounce; }
      s.look.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')); s.head.quaternion.slerp(s.look, Math.min(1, dt * 5));
      s.droid.position.y = Math.abs(Math.sin(t * 9)) * 0.09 * s.bounce + Math.sin(t * 1.3 + i * 2) * 0.004;
      s.mats.Eye.emissiveIntensity = (1 - s.droop * 0.8) * (who === i ? 5 + Math.sin(t * 6) * 2 : 4);
      if (s.mats.SeatGlow) s.mats.SeatGlow.emissiveIntensity = who === i ? 4 + Math.sin(t * 6) * 2 : s.winner ? 6 : 1.6 * (1 - s.droop * 0.7);
    });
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
