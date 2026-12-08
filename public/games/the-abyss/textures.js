// The Abyss procedural textures: pitch (colour, glow, roughness, normal), cage mesh, cell blocks, skylines,
// signs, scoreboard, ball, sprites, player portraits and weapon icons. All drawn on canvas at load time.
import * as THREE from "three";

export const hex = (c) => "#" + new THREE.Color(c).getHexString();
const cache = new Map();
function cv(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")];
}
function tex(c, { srgb = true, repeat = null, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.anisotropy = aniso;
  return t;
}
function rnd(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rgba = (c, a) => {
  const k = new THREE.Color(c);
  return `rgba(${(k.r * 255) | 0},${(k.g * 255) | 0},${(k.b * 255) | 0},${a})`;
};

// ---------------------------------------------------------------- pitch
// Plane covers 64 × 38 m (x −32..32, z −19..19). Canvas 2048 × 1216 → 32 px per metre.
export const PITCH = { w: 64, h: 38, px: 32 };
export function pitchTextures(th) {
  const key = "pitch:" + th.id;
  if (cache.has(key)) return cache.get(key);
  const W = 2048;
  const H = 1216;
  const P = PITCH.px;
  const X = (x) => W / 2 + x * P;
  const Z = (z) => H / 2 + z * P;
  const r = rnd(th.id.length * 977 + 13);
  const [c, g] = cv(W, H); // colour
  const [e, ge] = cv(W, H); // emissive
  const [h, gh] = cv(W, H); // height (for normals)
  const [ro, gr] = cv(W, H); // roughness
  // base metal deck
  const base = new THREE.Color(th.floor);
  g.fillStyle = hex(base);
  g.fillRect(0, 0, W, H);
  ge.fillStyle = "#000";
  ge.fillRect(0, 0, W, H);
  gh.fillStyle = "#808080";
  gh.fillRect(0, 0, W, H);
  gr.fillStyle = "#9a9a9a";
  gr.fillRect(0, 0, W, H);
  // plate tones
  const plate = 4 * P;
  for (let y = 0; y < H; y += plate) {
    for (let x = 0; x < W; x += plate) {
      const k = (r() - 0.5) * 0.09;
      g.fillStyle = hex(base.clone().offsetHSL(0, 0, k));
      g.fillRect(x + 2, y + 2, plate - 4, plate - 4);
      // tread pattern on every other plate
      if (r() < 0.45) {
        g.strokeStyle = "rgba(255,255,255,0.035)";
        gh.strokeStyle = "rgba(255,255,255,0.35)";
        g.lineWidth = gh.lineWidth = 3;
        for (let i = 6; i < plate; i += 14) {
          for (let j = 6; j < plate; j += 14) {
            const rot = (i + j) % 28 === 6 ? 1 : -1;
            for (const [ctx] of [[g], [gh]]) {
              ctx.beginPath();
              ctx.moveTo(x + i - 4, y + j - 4 * rot);
              ctx.lineTo(x + i + 4, y + j + 4 * rot);
              ctx.stroke();
            }
          }
        }
      }
    }
  }
  // seams + rivets
  g.strokeStyle = "rgba(0,0,0,0.55)";
  gh.strokeStyle = "#202020";
  g.lineWidth = gh.lineWidth = 3;
  for (let y = 0; y <= H; y += plate) {
    for (const ctx of [g, gh]) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  }
  for (let x = 0; x <= W; x += plate) {
    for (const ctx of [g, gh]) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
  }
  for (let y = 0; y <= H; y += plate) {
    for (let x = 0; x <= W; x += plate) {
      for (const [dx, dy] of [[8, 8], [plate - 8, 8], [8, plate - 8], [plate - 8, plate - 8]]) {
        g.fillStyle = "rgba(200,210,220,0.18)";
        g.beginPath();
        g.arc(x + dx, y + dy, 3, 0, 7);
        g.fill();
        gh.fillStyle = "#e0e0e0";
        gh.beginPath();
        gh.arc(x + dx, y + dy, 3.5, 0, 7);
        gh.fill();
      }
    }
  }
  // grime, scorch marks, oil and puddles
  for (let i = 0; i < 140; i++) {
    const x = r() * W;
    const y = r() * H;
    const rad = 20 + r() * 120;
    const gr2 = g.createRadialGradient(x, y, 0, x, y, rad);
    gr2.addColorStop(0, `rgba(0,0,0,${0.12 + r() * 0.25})`);
    gr2.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr2;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 26; i++) {
    const x = r() * W;
    const y = r() * H;
    const rx = 30 + r() * 110;
    const ry = rx * (0.35 + r() * 0.4);
    g.fillStyle = "rgba(10,14,20,0.28)";
    g.beginPath();
    g.ellipse(x, y, rx, ry, r() * 3, 0, 7);
    g.fill();
    gr.fillStyle = "#4a4a4a"; // wet patches are smoother
    gr.beginPath();
    gr.ellipse(x, y, rx * 0.9, ry * 0.9, 0, 0, 7);
    gr.fill();
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "255,255,255" : "0,0,0"},${r() * 0.05})`;
    g.fillRect(r() * W, r() * H, 2, 2);
  }
  // scratches
  g.strokeStyle = "rgba(220,230,240,0.06)";
  g.lineWidth = 1;
  for (let i = 0; i < 380; i++) {
    const x = r() * W;
    const y = r() * H;
    const a = r() * 6.28;
    const l = 10 + r() * 60;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  // neon markings (also into emissive)
  const neon = hex(th.neon);
  const neon2 = hex(th.neon2);
  const line = (ctx, col, w, fn, glow = 0) => {
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    if (glow) {
      ctx.shadowColor = col;
      ctx.shadowBlur = glow;
    }
    ctx.beginPath();
    fn(ctx);
    ctx.stroke();
    ctx.restore();
  };
  const FLp = 30;
  const FWp = 17;
  const marks = [
    [(ctx) => ctx.rect(X(-FLp), Z(-FWp), FLp * 2 * P, FWp * 2 * P), 5],
    [(ctx) => {
      ctx.moveTo(X(0), Z(-FWp));
      ctx.lineTo(X(0), Z(FWp));
    }, 5],
    [(ctx) => ctx.arc(X(0), Z(0), 6 * P, 0, 7), 5],
    [(ctx) => ctx.arc(X(0), Z(0), 1.2 * P, 0, 7), 4],
    [(ctx) => ctx.arc(X(-FLp), Z(0), 9 * P, -Math.PI / 2, Math.PI / 2), 4],
    [(ctx) => ctx.arc(X(FLp), Z(0), 9 * P, Math.PI / 2, Math.PI * 1.5), 4],
    [(ctx) => ctx.rect(X(-FLp), Z(-5), 4 * P, 10 * P), 3],
    [(ctx) => ctx.rect(X(FLp - 4), Z(-5), 4 * P, 10 * P), 3],
  ];
  for (const [fn, w] of marks) {
    line(g, rgba(th.neon, 0.85), w, fn);
    line(ge, neon, w, fn, 14);
  }
  // hazard stripes in front of each gate
  for (const s of [-1, 1]) {
    const x0 = X(s * FLp) - (s > 0 ? 2.2 * P : 0);
    g.save();
    g.beginPath();
    g.rect(x0, Z(-4), 2.2 * P, 8 * P);
    g.clip();
    for (let k = -20; k < 40; k++) {
      g.fillStyle = k % 2 ? "rgba(255,200,40,0.55)" : "rgba(10,10,10,0.6)";
      g.beginPath();
      g.moveTo(x0 + k * 20, Z(-4));
      g.lineTo(x0 + k * 20 + 20, Z(-4));
      g.lineTo(x0 + k * 20 - 200, Z(4) + 30);
      g.lineTo(x0 + k * 20 - 220, Z(4) + 30);
      g.fill();
    }
    g.restore();
    // zone legend painted on the deck
    g.save();
    g.translate(X(s * (FLp - 12)), Z(0));
    g.rotate(s > 0 ? Math.PI / 2 : -Math.PI / 2);
    g.font = "900 64px Arial Black, Arial";
    g.textAlign = "center";
    g.fillStyle = rgba(s > 0 ? th.neon2 : th.neon, 0.22);
    g.fillText("1 · 3 · 5", 0, 22);
    g.restore();
  }
  // centre emblem
  g.save();
  g.translate(X(0), Z(0));
  g.font = "900 120px Arial Black, Arial";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "rgba(0,0,0,0.45)";
  g.fillText("ABYSS", 4, 6);
  g.fillStyle = rgba(th.neon2, 0.5);
  g.fillText("ABYSS", 0, 0);
  ge.save();
  ge.translate(X(0), Z(0));
  ge.font = "900 120px Arial Black, Arial";
  ge.textAlign = "center";
  ge.textBaseline = "middle";
  ge.shadowColor = neon2;
  ge.shadowBlur = 20;
  ge.fillStyle = rgba(th.neon2, 0.45);
  ge.fillText("ABYSS", 0, 0);
  ge.restore();
  g.restore();
  // floor light strips along the touchlines
  for (const s of [-1, 1]) {
    for (let x = -FLp + 2; x < FLp - 1; x += 3) {
      ge.fillStyle = neon2;
      ge.shadowColor = neon2;
      ge.shadowBlur = 10;
      ge.fillRect(X(x), Z(s * (FWp + 0.6)) - 3, 1.4 * P, 6);
    }
  }
  ge.shadowBlur = 0;
  // normal map from height
  const hd = gh.getImageData(0, 0, W, H).data;
  const nimg = gh.createImageData(W, H);
  const nd = nimg.data;
  const S = 2.2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const l = hd[(y * W + Math.max(0, x - 1)) * 4];
      const rr = hd[(y * W + Math.min(W - 1, x + 1)) * 4];
      const u = hd[(Math.max(0, y - 1) * W + x) * 4];
      const d = hd[(Math.min(H - 1, y + 1) * W + x) * 4];
      let nx = ((l - rr) / 255) * S;
      let ny = ((u - d) / 255) * S;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nd[i] = ((nx / len) * 0.5 + 0.5) * 255;
      nd[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      nd[i + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      nd[i + 3] = 255;
    }
  }
  const [nc, ng] = cv(W, H);
  ng.putImageData(nimg, 0, 0);
  const out = { map: tex(c), emissive: tex(e), normal: tex(nc, { srgb: false }), rough: tex(ro, { srgb: false }) };
  cache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- structures
export function chainlink() {
  if (cache.has("chain")) return cache.get("chain");
  const [c, g] = cv(128, 128);
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = "#c9d2da";
  g.lineWidth = 5;
  g.lineCap = "round";
  for (const [a, b, cc, d] of [[0, 64, 64, 0], [64, 0, 128, 64], [0, 64, 64, 128], [64, 128, 128, 64]]) {
    g.beginPath();
    g.moveTo(a, b);
    g.lineTo(cc, d);
    g.stroke();
  }
  g.strokeStyle = "#ffffff";
  g.lineWidth = 1.5;
  for (const [a, b, cc, d] of [[0, 62, 64, -2], [64, -2, 128, 62]]) {
    g.beginPath();
    g.moveTo(a, b);
    g.lineTo(cc, d);
    g.stroke();
  }
  const t = tex(c, { repeat: [1, 1] });
  cache.set("chain", t);
  return t;
}

export function metalPanel(seed = 1, tint = 0x2a3038) {
  const key = "panel:" + seed + tint;
  if (cache.has(key)) return cache.get(key);
  const r = rnd(seed);
  const [c, g] = cv(512, 512);
  const b = new THREE.Color(tint);
  g.fillStyle = hex(b);
  g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 128) {
    for (let x = 0; x < 512; x += 256) {
      g.fillStyle = hex(b.clone().offsetHSL(0, 0, (r() - 0.5) * 0.06));
      g.fillRect(x + 3, y + 3, 250, 122);
      g.strokeStyle = "rgba(0,0,0,0.6)";
      g.strokeRect(x + 3, y + 3, 250, 122);
    }
  }
  for (let i = 0; i < 60; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const gg = g.createLinearGradient(x, y, x, y + 80 + r() * 160);
    gg.addColorStop(0, "rgba(90,50,20,0.35)");
    gg.addColorStop(1, "rgba(90,50,20,0)");
    g.fillStyle = gg;
    g.fillRect(x, y, 2 + r() * 5, 240);
  }
  // hazard band
  for (let k = 0; k < 40; k++) {
    g.fillStyle = k % 2 ? "#e8b51e" : "#111";
    g.beginPath();
    g.moveTo(k * 26, 470);
    g.lineTo(k * 26 + 26, 470);
    g.lineTo(k * 26 + 4, 500);
    g.lineTo(k * 26 - 22, 500);
    g.fill();
  }
  g.font = "bold 22px monospace";
  g.fillStyle = "rgba(230,230,230,0.35)";
  g.fillText("SECTOR " + (10 + Math.floor(r() * 80)), 20, 40);
  g.fillText("NO CONTACT · LIVE WIRE", 270, 300);
  const t = tex(c, { repeat: [1, 1] });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  cache.set(key, t);
  return t;
}

/** Cell block wall: rows of barred cells, some lit. Returns colour + emissive. */
export function cellBlock(th, seed = 3) {
  const key = "cells:" + th.id + seed;
  if (cache.has(key)) return cache.get(key);
  const r = rnd(seed * 31 + th.id.length);
  const [c, g] = cv(1024, 512);
  const [e, ge] = cv(1024, 512);
  g.fillStyle = "#15181c";
  g.fillRect(0, 0, 1024, 512);
  ge.fillStyle = "#000";
  ge.fillRect(0, 0, 1024, 512);
  const rows = 4;
  const cols = 8;
  const cw = 1024 / cols;
  const ch = 512 / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const x0 = x * cw + 10;
      const y0 = y * ch + 14;
      const lit = r() < 0.55;
      const col = r() < 0.3 ? th.neon2 : r() < 0.5 ? th.neon : 0xffc27a;
      const cg = g.createLinearGradient(0, y0, 0, y0 + ch - 34);
      cg.addColorStop(0, lit ? rgba(col, 0.55) : "#090b0d");
      cg.addColorStop(1, lit ? rgba(col, 0.15) : "#050607");
      g.fillStyle = cg;
      g.fillRect(x0, y0, cw - 20, ch - 34);
      if (lit) {
        ge.fillStyle = rgba(col, 0.35 + r() * 0.4);
        ge.fillRect(x0, y0, cw - 20, ch - 34);
      }
      g.fillStyle = "#2b3138";
      ge.fillStyle = "#000";
      for (let b = 0; b < 8; b++) {
        g.fillRect(x0 + 6 + b * ((cw - 30) / 7), y0, 5, ch - 34);
        ge.fillRect(x0 + 6 + b * ((cw - 30) / 7), y0, 5, ch - 34);
      }
      g.fillRect(x0, y0 + (ch - 34) * 0.45, cw - 20, 5);
      g.font = "bold 13px monospace";
      g.fillStyle = "#c8a24a";
      g.fillText(String.fromCharCode(65 + y) + "-" + (x + 1 + seed * 8), x0 + 4, y0 + ch - 22);
    }
    g.fillStyle = "#3a414a";
    g.fillRect(0, y * ch + ch - 18, 1024, 8);
  }
  const out = { map: tex(c, { repeat: [1, 1] }), emissive: tex(e, { repeat: [1, 1] }) };
  out.map.wrapS = out.emissive.wrapS = THREE.RepeatWrapping;
  cache.set(key, out);
  return out;
}

const SKYLINES = {
  0: (g, r, W, H) => blocks(g, r, W, H, 0.35, 0.12),
  1: (g, r, W, H) => {
    blocks(g, r, W, H, 0.3, 0.1);
    spire(g, W * 0.3, H, 0.42, 22); // clock tower
    shard(g, W * 0.62, H, 0.55);
    wheel(g, W * 0.82, H * 0.66, 70);
  },
  2: (g, r, W, H) => {
    blocks(g, r, W, H, 0.5, 0.16, true);
    lattice(g, W * 0.4, H, 0.62);
  },
  3: (g, r, W, H) => {
    blocks(g, r, W, H, 0.38, 0.1);
    for (let i = 0; i < 26; i++) palm(g, r() * W, H, 0.12 + r() * 0.08);
  },
  4: (g, r, W, H) => {
    blocks(g, r, W, H, 0.6, 0.2, true);
    spire(g, W * 0.25, H, 0.7, 30);
    spire(g, W * 0.7, H, 0.62, 26);
  },
  5: (g, r, W, H) => {
    blocks(g, r, W, H, 0.55, 0.22, true);
    shard(g, W * 0.5, H, 0.68);
  },
  6: (g, r, W, H) => {
    blocks(g, r, W, H, 0.28, 0.08);
    tvTower(g, W * 0.45, H, 0.7);
  },
};
function blocks(g, r, W, H, maxH, minH, dense = false) {
  const n = dense ? 160 : 110;
  for (let layer = 0; layer < 2; layer++) {
    for (let i = 0; i < n; i++) {
      const w = 18 + r() * 60;
      const x = r() * W;
      const h = H * (minH + r() * (maxH - minH)) * (layer ? 1 : 0.7);
      g.fillStyle = layer ? "#05070b" : "#0b0f16";
      g.fillRect(x, H - h, w, h);
      if (layer) {
        for (let wy = H - h + 6; wy < H - 6; wy += 9) {
          for (let wx = x + 3; wx < x + w - 3; wx += 7) {
            if (r() < 0.22) {
              g.fillStyle = r() < 0.75 ? "rgba(255,210,150,0.55)" : "rgba(120,220,255,0.6)";
              g.fillRect(wx, wy, 3, 4);
            }
          }
        }
        if (r() < 0.08) {
          g.fillStyle = "#ff2a2a";
          g.fillRect(x + w / 2 - 2, H - h - 6, 4, 4);
        }
      }
    }
  }
}
function spire(g, x, H, k, w) {
  g.fillStyle = "#04060a";
  g.fillRect(x - w / 2, H * (1 - k * 0.8), w, H * k * 0.8);
  g.beginPath();
  g.moveTo(x - w / 2, H * (1 - k * 0.8));
  g.lineTo(x, H * (1 - k));
  g.lineTo(x + w / 2, H * (1 - k * 0.8));
  g.fill();
  g.fillStyle = "rgba(255,230,160,0.8)";
  g.beginPath();
  g.arc(x, H * (1 - k * 0.74), w * 0.3, 0, 7);
  g.fill();
}
function shard(g, x, H, k) {
  g.fillStyle = "#04060a";
  g.beginPath();
  g.moveTo(x - 60, H);
  g.lineTo(x - 8, H * (1 - k));
  g.lineTo(x + 4, H * (1 - k) + 10);
  g.lineTo(x + 60, H);
  g.fill();
  g.strokeStyle = "rgba(160,210,255,0.35)";
  for (let i = 1; i < 10; i++) {
    g.beginPath();
    g.moveTo(x - 60 + i * 6, H);
    g.lineTo(x - 8 + i * 1.2, H * (1 - k) + i * 4);
    g.stroke();
  }
}
function wheel(g, x, y, R) {
  g.strokeStyle = "rgba(120,180,255,0.55)";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(x, y, R, 0, 7);
  g.stroke();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R);
    g.stroke();
  }
}
function lattice(g, x, H, k) {
  g.strokeStyle = "#ff3d2a";
  g.lineWidth = 3;
  const top = H * (1 - k);
  g.beginPath();
  g.moveTo(x - 50, H);
  g.lineTo(x, top);
  g.lineTo(x + 50, H);
  g.stroke();
  for (let y = top + 20; y < H; y += 26) {
    const w = ((y - top) / (H - top)) * 50;
    g.beginPath();
    g.moveTo(x - w, y);
    g.lineTo(x + w, y);
    g.stroke();
  }
}
function palm(g, x, H, k) {
  const top = H * (1 - k);
  g.strokeStyle = "#060404";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(x, H);
  g.quadraticCurveTo(x + 8, (H + top) / 2, x + 4, top);
  g.stroke();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    g.beginPath();
    g.moveTo(x + 4, top);
    g.quadraticCurveTo(x + 4 + Math.cos(a) * 14, top - 8, x + 4 + Math.cos(a) * 24, top + 10);
    g.stroke();
  }
}
function tvTower(g, x, H, k) {
  const top = H * (1 - k);
  g.fillStyle = "#04060a";
  g.fillRect(x - 6, top, 12, H - top);
  g.beginPath();
  g.arc(x, top + (H - top) * 0.25, 26, 0, 7);
  g.fill();
  g.fillRect(x - 2, top - 50, 4, 60);
  g.fillStyle = "#ff2a2a";
  g.fillRect(x - 3, top - 54, 6, 6);
}

/** Wide panorama: sky gradient, haze, skyline and searchlights for each city. */
export function skyline(th) {
  const key = "sky:" + th.id;
  if (cache.has(key)) return cache.get(key);
  const W = 4096;
  const H = 1024;
  const [c, g] = cv(W, H);
  const r = rnd(th.skyline * 71 + 5);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, th.sky[0]);
  gr.addColorStop(0.55, th.sky[1]);
  gr.addColorStop(1, th.sky[2]);
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(255,255,255,${r() * 0.5})`;
    g.fillRect(r() * W, r() * H * 0.45, 1.5, 1.5);
  }
  // searchlight beams
  for (let i = 0; i < 8; i++) {
    const x = r() * W;
    const a = (r() - 0.5) * 0.8;
    const bg = g.createLinearGradient(x, H, x + Math.sin(a) * H, 0);
    bg.addColorStop(0, "rgba(220,235,255,0.18)");
    bg.addColorStop(1, "rgba(220,235,255,0)");
    g.fillStyle = bg;
    g.beginPath();
    g.moveTo(x - 6, H * 0.8);
    g.lineTo(x + Math.sin(a) * H - 80, 0);
    g.lineTo(x + Math.sin(a) * H + 80, 0);
    g.lineTo(x + 6, H * 0.8);
    g.fill();
  }
  // twice across the panorama so the seam is invisible
  g.save();
  g.translate(0, H * 0.18);
  (SKYLINES[th.skyline] || SKYLINES[0])(g, r, W, H * 0.82);
  g.restore();
  // neon haze at the horizon
  const hz = g.createLinearGradient(0, H * 0.7, 0, H);
  hz.addColorStop(0, "rgba(0,0,0,0)");
  hz.addColorStop(1, rgba(th.neon2, 0.25));
  g.fillStyle = hz;
  g.fillRect(0, H * 0.7, W, H * 0.3);
  // holographic billboards
  for (let i = 0; i < 6; i++) {
    const x = r() * W;
    const y = H * (0.45 + r() * 0.25);
    const col = r() < 0.5 ? th.neon : th.neon2;
    g.fillStyle = rgba(col, 0.35);
    g.fillRect(x, y, 60 + r() * 60, 20 + r() * 30);
    g.fillStyle = rgba(col, 0.8);
    g.fillRect(x + 6, y + 6, 30, 4);
  }
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  cache.set(key, t);
  return t;
}

export function signTexture(text, color = 0xf3ff45, sub = "", w = 1024, h = 256) {
  const key = "sign:" + text + color + sub + w;
  if (cache.has(key)) return cache.get(key);
  const [c, g] = cv(w, h);
  g.fillStyle = "#06070a";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = hex(color);
  g.lineWidth = 6;
  g.shadowColor = hex(color);
  g.shadowBlur = 18;
  g.strokeRect(12, 12, w - 24, h - 24);
  g.font = `900 ${sub ? h * 0.42 : h * 0.55}px "Arial Black", Arial`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = hex(color);
  g.shadowBlur = 30;
  g.fillText(text, w / 2, sub ? h * 0.42 : h / 2 + 4, w - 60);
  if (sub) {
    g.shadowBlur = 8;
    g.font = `bold ${h * 0.16}px monospace`;
    g.fillStyle = "#e9eef2";
    g.fillText(sub, w / 2, h * 0.78, w - 60);
  }
  const t = tex(c);
  cache.set(key, t);
  return t;
}

/** Jumbotron canvas, redrawn by the renderer. */
export function drawBoard(ctx, s) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.fillStyle = "#050608";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(255,255,255,0.03)";
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "900 60px Arial Black, Arial";
  ctx.fillStyle = s.c0;
  ctx.fillText(s.a, W * 0.2, H * 0.3);
  ctx.fillStyle = s.c1;
  ctx.fillText(s.b, W * 0.8, H * 0.3);
  ctx.font = "900 150px Arial Black, Arial";
  ctx.fillStyle = "#fff";
  ctx.fillText(String(s.g0), W * 0.2, H * 0.68);
  ctx.fillText(String(s.g1), W * 0.8, H * 0.68);
  ctx.font = "bold 46px monospace";
  ctx.fillStyle = s.alert ? "#ff3b3b" : "#f3ff45";
  ctx.fillText(s.mid, W / 2, H * 0.32);
  ctx.font = "bold 80px monospace";
  ctx.fillStyle = "#fff";
  ctx.fillText(s.clock, W / 2, H * 0.66);
}

export function ballTexture() {
  if (cache.has("ball")) return cache.get("ball");
  const [c, g] = cv(512, 256);
  g.fillStyle = "#1d2228";
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 2000; i++) {
    g.fillStyle = `rgba(255,255,255,${Math.random() * 0.08})`;
    g.fillRect(Math.random() * 512, Math.random() * 256, 2, 2);
  }
  g.strokeStyle = "#f3ff45";
  g.lineWidth = 7;
  g.shadowColor = "#f3ff45";
  g.shadowBlur = 12;
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    for (let x = 0; x <= 512; x += 8) g.lineTo(x, 128 + Math.sin((x / 512) * Math.PI * 4 + k * 1.57) * 70 * (k % 2 ? 1 : 0.4));
    g.stroke();
  }
  g.shadowBlur = 0;
  for (let k = 0; k < 8; k++) {
    g.fillStyle = "#ff2f6d";
    g.beginPath();
    g.arc(32 + k * 64, 40, 7, 0, 7);
    g.fill();
  }
  const t = tex(c);
  cache.set("ball", t);
  return t;
}

export function numberTexture(n, color) {
  const key = "num:" + n + color;
  if (cache.has(key)) return cache.get(key);
  const [c, g] = cv(128, 128);
  g.font = "900 84px Arial Black, Arial";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.strokeStyle = "#000";
  g.lineWidth = 8;
  g.strokeText(String(n), 64, 68);
  g.fillStyle = hex(color);
  g.fillText(String(n), 64, 68);
  const t = tex(c);
  cache.set(key, t);
  return t;
}

export function glowSprite() {
  if (cache.has("glow")) return cache.get("glow");
  const [c, g] = cv(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.25, "rgba(255,255,255,0.65)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = tex(c);
  cache.set("glow", t);
  return t;
}
export function smokeSprite() {
  if (cache.has("smoke")) return cache.get("smoke");
  const [c, g] = cv(128, 128);
  for (let i = 0; i < 26; i++) {
    const x = 34 + Math.random() * 60;
    const y = 34 + Math.random() * 60;
    const rr = 14 + Math.random() * 26;
    const gr = g.createRadialGradient(x, y, 0, x, y, rr);
    gr.addColorStop(0, "rgba(255,255,255,0.22)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  }
  const t = tex(c);
  cache.set("smoke", t);
  return t;
}
export function reticleTexture() {
  if (cache.has("ret")) return cache.get("ret");
  const [c, g] = cv(128, 128);
  g.strokeStyle = "#ff3b3b";
  g.lineWidth = 6;
  g.beginPath();
  g.arc(64, 64, 52, 0, 7);
  g.stroke();
  g.lineWidth = 3;
  g.beginPath();
  g.arc(64, 64, 30, 0, 7);
  g.stroke();
  for (let k = 0; k < 4; k++) {
    g.save();
    g.translate(64, 64);
    g.rotate((k * Math.PI) / 2);
    g.fillStyle = "#ff3b3b";
    g.fillRect(-3, -62, 6, 18);
    g.restore();
  }
  const t = tex(c);
  cache.set("ret", t);
  return t;
}
export function crackTexture() {
  if (cache.has("crack")) return cache.get("crack");
  const [c, g] = cv(256, 256);
  g.strokeStyle = "rgba(0,0,0,0.85)";
  g.lineCap = "round";
  const branch = (x, y, a, l, w) => {
    if (l < 6 || w < 0.6) return;
    const x2 = x + Math.cos(a) * l;
    const y2 = y + Math.sin(a) * l;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x2, y2);
    g.stroke();
    branch(x2, y2, a + (Math.random() - 0.5) * 0.9, l * 0.75, w * 0.75);
    if (Math.random() < 0.45) branch(x2, y2, a + (Math.random() - 0.5) * 2, l * 0.5, w * 0.6);
  };
  for (let k = 0; k < 9; k++) branch(128, 128, (k / 9) * Math.PI * 2 + Math.random() * 0.3, 30 + Math.random() * 20, 5);
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 40);
  gr.addColorStop(0, "rgba(0,0,0,0.7)");
  gr.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  const t = tex(c);
  cache.set("crack", t);
  return t;
}

// ---------------------------------------------------------------- portraits and icons
const SKIN = ["#f1c7a3", "#d9a37c", "#b9805a", "#8d5a3b", "#5f3a26", "#3f261a"];
/** A painted bust of an inmate for menus and the HUD. */
export function portrait(look, team, size = 128, num = 0) {
  const key = "pt:" + JSON.stringify(look) + team.color + size + num;
  if (cache.has(key)) return cache.get(key);
  const [c, g] = cv(size, size);
  const s = size / 128;
  g.scale(s, s);
  const col = hex(team.color);
  const bg = g.createLinearGradient(0, 0, 0, 128);
  bg.addColorStop(0, "#0b0e12");
  bg.addColorStop(1, rgba(team.color, 0.45));
  g.fillStyle = bg;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = rgba(team.color, 0.18);
  for (let y = 4; y < 128; y += 8) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(128, y);
    g.stroke();
  }
  const skin = SKIN[look.skin % SKIN.length];
  const wide = [0.9, 1, 1.15][look.build] || 1;
  // shoulders: jumpsuit + armour
  g.fillStyle = "#1a1d22";
  g.beginPath();
  g.ellipse(64, 128, 54 * wide, 34, 0, Math.PI, 0);
  g.fill();
  g.fillStyle = col;
  g.beginPath();
  g.ellipse(64 - 30 * wide, 104, 16, 10, -0.4, 0, 7);
  g.ellipse(64 + 30 * wide, 104, 16, 10, 0.4, 0, 7);
  g.fill();
  g.fillStyle = "#0d0f12";
  g.fillRect(52, 98, 24, 30);
  g.font = "bold 13px monospace";
  g.fillStyle = col;
  g.textAlign = "center";
  g.fillText(String(num || ""), 64, 120);
  // neck + head
  g.fillStyle = skin;
  g.fillRect(55, 76, 18, 20);
  g.beginPath();
  g.ellipse(64, 58, 22 * Math.min(1.08, wide), 27, 0, 0, 7);
  g.fill();
  // shading
  const sh = g.createLinearGradient(40, 0, 90, 0);
  sh.addColorStop(0, "rgba(0,0,0,0.25)");
  sh.addColorStop(0.5, "rgba(0,0,0,0)");
  sh.addColorStop(1, "rgba(0,0,0,0.3)");
  g.fillStyle = sh;
  g.beginPath();
  g.ellipse(64, 58, 22, 27, 0, 0, 7);
  g.fill();
  // eyes, brow, mouth
  g.fillStyle = "#0b0b0b";
  g.fillRect(52, 54, 8, 3);
  g.fillRect(68, 54, 8, 3);
  g.fillStyle = "rgba(0,0,0,0.5)";
  g.fillRect(50, 49, 12, 3);
  g.fillRect(66, 49, 12, 3);
  g.fillStyle = "rgba(60,20,20,0.7)";
  g.fillRect(57, 72, 14, 2.5);
  if (look.scar) {
    g.strokeStyle = "rgba(120,30,30,0.85)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(70, 44);
    g.lineTo(78, 66);
    g.stroke();
  }
  if (look.eye) {
    g.fillStyle = "#ff2f2f";
    g.shadowColor = "#ff2f2f";
    g.shadowBlur = 8;
    g.beginPath();
    g.arc(72, 55, 3.6, 0, 7);
    g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = "#9aa4ad";
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(72, 55, 6, 0, 7);
    g.stroke();
  }
  // headgear
  g.fillStyle = col;
  switch (look.helm) {
    case "cage":
      g.strokeStyle = "#aab4bd";
      g.lineWidth = 2;
      for (let x = 46; x <= 82; x += 6) {
        g.beginPath();
        g.moveTo(x, 44);
        g.lineTo(x, 82);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(42, 62);
      g.lineTo(86, 62);
      g.stroke();
      g.fillStyle = "#23272d";
      g.beginPath();
      g.ellipse(64, 40, 24, 14, 0, Math.PI, 0);
      g.fill();
      break;
    case "visor":
      g.fillStyle = "#16191d";
      g.beginPath();
      g.ellipse(64, 46, 25, 21, 0, Math.PI, 0);
      g.fill();
      g.fillStyle = col;
      g.shadowColor = col;
      g.shadowBlur = 12;
      g.fillRect(41, 50, 46, 9);
      g.shadowBlur = 0;
      break;
    case "mohawk":
      for (let k = 0; k < 7; k++) {
        g.beginPath();
        g.moveTo(58 + k * 0.6, 34 - k * 0 + 2);
        g.lineTo(60 + k * 1.2, 14 + k * 1.4);
        g.lineTo(66 + k * 0.6, 34);
        g.fill();
      }
      break;
    case "gasmask":
      g.fillStyle = "#1c2025";
      g.beginPath();
      g.ellipse(64, 66, 20, 15, 0, 0, 7);
      g.fill();
      g.fillStyle = "#3a4048";
      g.beginPath();
      g.arc(50, 76, 7, 0, 7);
      g.arc(78, 76, 7, 0, 7);
      g.fill();
      g.fillStyle = col;
      g.beginPath();
      g.arc(55, 55, 5, 0, 7);
      g.arc(73, 55, 5, 0, 7);
      g.fill();
      break;
    case "skull":
      g.fillStyle = "rgba(240,240,235,0.85)";
      g.beginPath();
      g.ellipse(56, 56, 7, 6, 0, 0, 7);
      g.ellipse(72, 56, 7, 6, 0, 0, 7);
      g.fill();
      g.fillStyle = "#000";
      g.beginPath();
      g.ellipse(56, 56, 4, 4, 0, 0, 7);
      g.ellipse(72, 56, 4, 4, 0, 0, 7);
      g.fill();
      g.strokeStyle = "rgba(240,240,235,0.85)";
      g.lineWidth = 1.5;
      for (let x = 56; x <= 72; x += 4) {
        g.beginPath();
        g.moveTo(x, 69);
        g.lineTo(x, 76);
        g.stroke();
      }
      break;
    case "hood":
      g.fillStyle = "#14171b";
      g.beginPath();
      g.moveTo(34, 96);
      g.quadraticCurveTo(30, 22, 64, 24);
      g.quadraticCurveTo(98, 22, 94, 96);
      g.lineTo(84, 96);
      g.quadraticCurveTo(88, 40, 64, 38);
      g.quadraticCurveTo(40, 40, 44, 96);
      g.fill();
      g.strokeStyle = col;
      g.lineWidth = 2;
      g.stroke();
      break;
    case "dreads":
      g.strokeStyle = "#1a120c";
      g.lineWidth = 5;
      g.lineCap = "round";
      for (let k = 0; k < 9; k++) {
        const x = 42 + k * 5.5;
        g.beginPath();
        g.moveTo(x, 36);
        g.quadraticCurveTo(x - 4 + k, 60, x - 6 + k * 1.2, 86);
        g.stroke();
      }
      g.fillStyle = "#1a120c";
      g.beginPath();
      g.ellipse(64, 38, 23, 12, 0, Math.PI, 0);
      g.fill();
      break;
    default: // bald with a barcode tattoo
      g.fillStyle = "rgba(0,0,0,0.6)";
      for (let k = 0; k < 9; k++) g.fillRect(54 + k * 2.2, 36, k % 3 ? 1 : 1.8, 7);
  }
  const t = c;
  cache.set(key, t);
  return t;
}

const ICON_DRAW = {
  shiv: (g) => {
    g.beginPath();
    g.moveTo(14, 50);
    g.lineTo(46, 18);
    g.lineTo(52, 12);
    g.lineTo(48, 24);
    g.lineTo(18, 54);
    g.fill();
  },
  pipe: (g) => g.fillRect(10, 29, 44, 7),
  baton: (g) => {
    g.fillRect(10, 29, 36, 6);
    g.fillRect(46, 26, 8, 12);
  },
  chain: (g) => {
    for (let k = 0; k < 6; k++) g.strokeRect(8 + k * 8, 26 + (k % 2) * 4, 9, 6);
  },
  hammer: (g) => {
    g.fillRect(12, 30, 34, 5);
    g.fillRect(44, 20, 12, 24);
  },
  chainsaw: (g) => {
    g.fillRect(8, 26, 18, 14);
    g.fillRect(26, 29, 30, 8);
  },
  shield: (g) => {
    g.beginPath();
    g.moveTo(20, 12);
    g.lineTo(44, 12);
    g.lineTo(44, 40);
    g.lineTo(32, 54);
    g.lineTo(20, 40);
    g.fill();
  },
  knuckles: (g) => {
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(18 + k * 9, 30, 5, 0, 7);
      g.fill();
    }
    g.fillRect(14, 34, 38, 8);
  },
  pistol: (g) => {
    g.fillRect(12, 24, 34, 9);
    g.fillRect(14, 30, 9, 18);
  },
  scatter: (g) => {
    g.fillRect(8, 26, 46, 8);
    g.fillRect(8, 32, 14, 14);
  },
  nailgun: (g) => {
    g.fillRect(14, 22, 30, 14);
    g.fillRect(18, 34, 9, 16);
    g.fillRect(44, 26, 10, 5);
  },
  rail: (g) => {
    g.fillRect(6, 27, 52, 6);
    g.fillRect(12, 22, 26, 16);
  },
  frag: (g) => {
    g.beginPath();
    g.arc(32, 36, 14, 0, 7);
    g.fill();
    g.fillRect(28, 14, 8, 10);
  },
  emp: (g) => {
    g.beginPath();
    g.ellipse(32, 38, 20, 8, 0, 0, 7);
    g.fill();
    g.fillRect(29, 24, 6, 10);
  },
  gas: (g) => {
    g.fillRect(22, 16, 20, 36);
    g.fillRect(26, 10, 12, 6);
  },
};
export function weaponIcon(id, color = "#f3ff45", size = 64) {
  const key = "icon:" + id + color + size;
  if (cache.has(key)) return cache.get(key);
  const [c, g] = cv(size, size);
  g.scale(size / 64, size / 64);
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = 2.5;
  g.shadowColor = color;
  g.shadowBlur = 6;
  (ICON_DRAW[id] || ICON_DRAW.pipe)(g);
  cache.set(key, c);
  return c;
}
