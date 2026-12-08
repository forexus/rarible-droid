// Procedural texture factory. Everything is painted on canvas at load, so the game ships no texture files.
import * as THREE from "three";

const cache = new Map();

function canvas(w, h = w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")];
}

function rand(seed) {
  let s = seed >>> 0 || 7;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917)), ((s ^= s >>> 16) >>> 0) / 4294967296);
}

function tex(c, { repeat = [1, 1], color = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function noise(ctx, w, h, amount, seed, alpha = 1) {
  const r = rand(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    d[i + 3] = d[i + 3] * alpha;
  }
  ctx.putImageData(img, 0, 0);
}

const hex = (n) => "#" + n.toString(16).padStart(6, "0");

/** Floor: dark ceramic deck plates, panel seams, rivets, faint circuit traces (2×2 maze tiles per repeat). */
export function floorTextures(accent = 0xf3ff45, size = 1024) {
  const key = "floor" + accent + size;
  if (cache.has(key)) return cache.get(key);
  const r = rand(91);
  const [c, g] = canvas(size);
  const [e, ge] = canvas(size); // emissive traces
  const [b, gb] = canvas(size); // bump / roughness
  const cell = size / 2;
  g.fillStyle = "#0b0f10";
  g.fillRect(0, 0, size, size);
  gb.fillStyle = "#808080";
  gb.fillRect(0, 0, size, size);
  ge.fillStyle = "#000";
  ge.fillRect(0, 0, size, size);
  for (let ty = 0; ty < 2; ty++)
    for (let tx = 0; tx < 2; tx++) {
      const x0 = tx * cell, y0 = ty * cell;
      const shade = 14 + Math.floor(r() * 7);
      const grad = g.createLinearGradient(x0, y0, x0 + cell, y0 + cell);
      grad.addColorStop(0, `rgb(${shade},${shade + 4},${shade + 5})`);
      grad.addColorStop(1, `rgb(${shade - 5},${shade - 2},${shade})`);
      g.fillStyle = grad;
      g.fillRect(x0 + 6, y0 + 6, cell - 12, cell - 12);
      // inner bevel
      g.strokeStyle = "rgba(255,255,255,0.05)";
      g.lineWidth = 3;
      g.strokeRect(x0 + 12, y0 + 12, cell - 24, cell - 24);
      gb.fillStyle = "#9a9a9a";
      gb.fillRect(x0 + 6, y0 + 6, cell - 12, cell - 12);
      gb.fillStyle = "#3a3a3a";
      gb.fillRect(x0, y0, cell, 6);
      gb.fillRect(x0, y0, 6, cell);
      // rivets
      for (const [rx, ry] of [[24, 24], [cell - 24, 24], [24, cell - 24], [cell - 24, cell - 24]]) {
        g.fillStyle = "#2a3033";
        g.beginPath();
        g.arc(x0 + rx, y0 + ry, 7, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "rgba(255,255,255,0.15)";
        g.beginPath();
        g.arc(x0 + rx - 2, y0 + ry - 2, 3, 0, Math.PI * 2);
        g.fill();
        gb.fillStyle = "#e0e0e0";
        gb.beginPath();
        gb.arc(x0 + rx, y0 + ry, 7, 0, Math.PI * 2);
        gb.fill();
      }
      // micro hex pattern
      g.strokeStyle = "rgba(255,255,255,0.025)";
      g.lineWidth = 1;
      const hs = 18;
      for (let yy = y0 + 30; yy < y0 + cell - 30; yy += hs * 0.87)
        for (let xx = x0 + 30 + ((Math.round((yy - y0) / (hs * 0.87)) % 2) * hs) / 2; xx < x0 + cell - 30; xx += hs) {
          g.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (Math.PI / 3) * k + Math.PI / 6;
            g.lineTo(xx + Math.cos(a) * hs * 0.45, yy + Math.sin(a) * hs * 0.45);
          }
          g.closePath();
          g.stroke();
        }
      // circuit traces (emissive)
      const col = hex(accent);
      ge.strokeStyle = col;
      ge.fillStyle = col;
      ge.lineWidth = 3;
      ge.globalAlpha = 0.55;
      for (let k = 0; k < 3; k++) {
        let x = x0 + 40 + r() * (cell - 80), y = y0 + 40 + r() * (cell - 80);
        ge.beginPath();
        ge.moveTo(x, y);
        for (let s = 0; s < 4; s++) {
          if (r() < 0.5) x = Math.max(x0 + 30, Math.min(x0 + cell - 30, x + (r() - 0.5) * cell * 0.7));
          else y = Math.max(y0 + 30, Math.min(y0 + cell - 30, y + (r() - 0.5) * cell * 0.7));
          ge.lineTo(x, y);
        }
        ge.stroke();
        ge.beginPath();
        ge.arc(x, y, 6, 0, Math.PI * 2);
        ge.fill();
      }
      ge.globalAlpha = 1;
    }
  noise(g, size, size, 14, 5);
  noise(gb, size, size, 30, 9);
  const out = {
    map: tex(c, { repeat: [1, 1] }),
    emissiveMap: tex(e, { repeat: [1, 1] }),
    bumpMap: tex(b, { repeat: [1, 1], color: false }),
  };
  cache.set(key, out);
  return out;
}

/** Wall side panels: brushed dark alloy, vertical grooves, vents, a hazard band near the floor. */
export function wallTextures(accent = 0xf3ff45, size = 512) {
  const key = "wall" + accent + size;
  if (cache.has(key)) return cache.get(key);
  const [c, g] = canvas(size);
  const [b, gb] = canvas(size);
  const r = rand(17);
  const base = g.createLinearGradient(0, 0, 0, size);
  base.addColorStop(0, "#232a2e");
  base.addColorStop(0.7, "#161b1e");
  base.addColorStop(1, "#0d1012");
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  gb.fillStyle = "#888";
  gb.fillRect(0, 0, size, size);
  // brushed streaks
  for (let i = 0; i < 900; i++) {
    const x = r() * size;
    g.strokeStyle = `rgba(255,255,255,${r() * 0.035})`;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + (r() - 0.5) * 4, size);
    g.stroke();
  }
  // panel seams
  for (const x of [0, size / 2]) {
    g.fillStyle = "#07090a";
    g.fillRect(x, 0, 5, size);
    gb.fillStyle = "#222";
    gb.fillRect(x, 0, 5, size);
  }
  // horizontal seam + vents
  g.fillStyle = "#07090a";
  g.fillRect(0, size * 0.32, size, 4);
  gb.fillStyle = "#222";
  gb.fillRect(0, size * 0.32, size, 4);
  for (let v = 0; v < 5; v++) {
    const y = size * 0.42 + v * 16;
    g.fillStyle = "#050607";
    g.fillRect(size * 0.62, y, size * 0.28, 7);
    gb.fillStyle = "#151515";
    gb.fillRect(size * 0.62, y, size * 0.28, 7);
  }
  // accent light slit
  g.fillStyle = hex(accent);
  g.globalAlpha = 0.85;
  g.fillRect(size * 0.08, size * 0.18, size * 0.22, 4);
  g.globalAlpha = 1;
  // hazard band
  const y0 = size * 0.86;
  g.save();
  g.beginPath();
  g.rect(0, y0, size, size * 0.07);
  g.clip();
  for (let x = -size; x < size * 2; x += 36) {
    g.fillStyle = "#c9c247";
    g.beginPath();
    g.moveTo(x, y0);
    g.lineTo(x + 18, y0);
    g.lineTo(x + 18 + size * 0.07, y0 + size * 0.07);
    g.lineTo(x + size * 0.07, y0 + size * 0.07);
    g.closePath();
    g.fill();
  }
  g.restore();
  g.fillStyle = "rgba(0,0,0,0.55)";
  g.fillRect(0, y0, size, size * 0.07);
  noise(g, size, size, 16, 3);
  noise(gb, size, size, 40, 4);
  const out = { map: tex(c), bumpMap: tex(b, { color: false }) };
  cache.set(key, out);
  return out;
}

/** Wall cap: glossy black glass with a soft inner glow toward the rim. */
export function capTexture(accent = 0xf3ff45, size = 256) {
  const key = "cap" + accent;
  if (cache.has(key)) return cache.get(key);
  const [c, g] = canvas(size);
  g.fillStyle = "#0c1012";
  g.fillRect(0, 0, size, size);
  const grd = g.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size * 0.75);
  grd.addColorStop(0, "rgba(255,255,255,0.05)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  g.strokeStyle = hex(accent);
  g.globalAlpha = 0.18;
  g.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.moveTo(0, (size / 6) * i + 10);
    g.lineTo(size, (size / 6) * i + 10);
    g.stroke();
  }
  g.globalAlpha = 1;
  noise(g, size, size, 10, 8);
  const t = tex(c);
  cache.set(key, t);
  return t;
}

/** Droid shell: ceramic white with seams, a small serial plate and an R mark. */
export function droidTexture(size = 1024) {
  if (cache.has("droid")) return cache.get("droid");
  const [c, g] = canvas(size, size / 2);
  const h = size / 2;
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, "#f7f8f2");
  grd.addColorStop(0.55, "#e3e6dd");
  grd.addColorStop(1, "#b9beb4");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, h);
  // panel seams (equirect: horizontal = longitude)
  g.strokeStyle = "rgba(40,48,44,0.55)";
  g.lineWidth = 3;
  for (const y of [h * 0.3, h * 0.72]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(size, y);
    g.stroke();
  }
  for (let k = 0; k < 8; k++) {
    const x = (size / 8) * k;
    g.beginPath();
    g.moveTo(x, h * 0.72);
    g.lineTo(x, h);
    g.stroke();
  }
  // R badge on the back (u = 0.75 faces -Z in three's sphere mapping when rotated)
  const bx = size * 0.25, by = h * 0.5;
  g.fillStyle = "#f3ff45";
  g.beginPath();
  g.roundRect(bx - 46, by - 46, 92, 92, 18);
  g.fill();
  g.fillStyle = "#11160b";
  g.font = "900 78px Arial Black, Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("R", bx, by + 4);
  // serial plate
  g.fillStyle = "rgba(20,24,22,0.7)";
  g.font = "bold 18px monospace";
  g.fillText("RD-01 · RARIBLE DROID", size * 0.62, h * 0.82);
  // hazard ticks
  g.fillStyle = "#f3ff45";
  for (let k = 0; k < 14; k++) g.fillRect(size * 0.45 + k * 10, h * 0.22, 5, 10);
  noise(g, size, h, 10, 12);
  const t = tex(c, { repeat: [1, 1] });
  t.wrapS = THREE.RepeatWrapping;
  cache.set("droid", t);
  return t;
}

/** Bot hull: tinted alloy with a hex lattice that glows in the bot's colour. */
export function botTextures(color, size = 512) {
  const key = "bot" + color;
  if (cache.has(key)) return cache.get(key);
  const [c, g] = canvas(size);
  const [e, ge] = canvas(size);
  const col = new THREE.Color(color);
  const dark = col.clone().multiplyScalar(0.22);
  g.fillStyle = "#" + dark.getHexString();
  g.fillRect(0, 0, size, size);
  ge.fillStyle = "#000";
  ge.fillRect(0, 0, size, size);
  const hs = 40;
  let row = 0;
  for (let y = 0; y < size + hs; y += hs * 0.866, row++)
    for (let x = (row % 2) * (hs / 2); x < size + hs; x += hs) {
      g.fillStyle = "#" + col.clone().multiplyScalar(0.35 + ((x * 7 + y * 3) % 5) * 0.03).getHexString();
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k + Math.PI / 6;
        g.lineTo(x + Math.cos(a) * hs * 0.47, y + Math.sin(a) * hs * 0.47);
      }
      g.closePath();
      g.fill();
      ge.strokeStyle = "#" + col.getHexString();
      ge.globalAlpha = (x + y) % 3 < 1 ? 0.9 : 0.35;
      ge.lineWidth = 2.5;
      ge.stroke();
      ge.globalAlpha = 1;
    }
  noise(g, size, size, 18, 21);
  const out = { map: tex(c), emissiveMap: tex(e) };
  cache.set(key, out);
  return out;
}

/** Holographic collectible card (front face) for each bonus item. */
export function cardTexture(item, accent = 0xf3ff45, size = 512) {
  const key = "card" + item.id;
  if (cache.has(key)) return cache.get(key);
  const w = size * 0.7, h = size;
  const [c, g] = canvas(w, h);
  const grd = g.createLinearGradient(0, 0, w, h);
  const hues = { gas: [190, 260], pass: [60, 140], gem: [170, 300], card: [280, 340], diamond: [180, 210], crown: [40, 60], genesis: [300, 420], legend: [0, 360] }[item.id] || [60, 120];
  for (let i = 0; i <= 6; i++) grd.addColorStop(i / 6, `hsl(${hues[0] + ((hues[1] - hues[0]) * i) / 6},90%,${48 + (i % 2) * 14}%)`);
  g.fillStyle = grd;
  g.beginPath();
  g.roundRect(0, 0, w, h, 34);
  g.fill();
  // foil sheen
  g.globalAlpha = 0.25;
  for (let i = -h; i < w + h; i += 22) {
    g.fillStyle = i % 44 ? "#ffffff" : "#000000";
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 10, 0);
    g.lineTo(i + 10 - h, h);
    g.lineTo(i - h, h);
    g.fill();
  }
  g.globalAlpha = 1;
  g.fillStyle = "rgba(6,8,10,0.82)";
  g.beginPath();
  g.roundRect(22, 22, w - 44, h - 44, 22);
  g.fill();
  // icon
  g.save();
  g.translate(w / 2, h * 0.42);
  drawItemIcon(g, item.id, size * 0.2);
  g.restore();
  g.fillStyle = "#f3f4e9";
  g.textAlign = "center";
  g.font = `900 ${Math.round(size * 0.07)}px Arial Black, Arial`;
  g.fillText(item.name.toUpperCase(), w / 2, h * 0.76);
  g.fillStyle = "#" + new THREE.Color(accent).getHexString();
  g.font = `bold ${Math.round(size * 0.055)}px monospace`;
  g.fillText(`+${item.value.toLocaleString("en-US")}`, w / 2, h * 0.86);
  g.strokeStyle = "rgba(255,255,255,0.4)";
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(22, 22, w - 44, h - 44, 22);
  g.stroke();
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  cache.set(key, t);
  return t;
}

export function drawItemIcon(g, id, s) {
  g.lineJoin = "round";
  g.lineWidth = s * 0.08;
  const fill = (col) => ((g.fillStyle = col), g.fill());
  const stroke = (col) => ((g.strokeStyle = col), g.stroke());
  g.beginPath();
  switch (id) {
    case "gas": // fuel can
      g.roundRect(-s * 0.55, -s * 0.5, s * 1.1, s * 1.2, s * 0.15);
      fill("#4fd1ff");
      g.beginPath();
      g.moveTo(-s * 0.2, -s * 0.5);
      g.lineTo(-s * 0.05, -s * 0.85);
      g.lineTo(s * 0.35, -s * 0.85);
      g.lineTo(s * 0.35, -s * 0.5);
      fill("#2b90b5");
      g.beginPath();
      g.moveTo(-s * 0.15, s * 0.2);
      g.quadraticCurveTo(0, -s * 0.35, s * 0.15, s * 0.2);
      g.arc(0, s * 0.22, s * 0.15, 0, Math.PI);
      fill("#0b1a22");
      break;
    case "pass": // ticket
      g.roundRect(-s * 0.85, -s * 0.5, s * 1.7, s, s * 0.15);
      fill("#f3ff45");
      g.beginPath();
      g.arc(-s * 0.85, 0, s * 0.18, -Math.PI / 2, Math.PI / 2);
      g.arc(s * 0.85, 0, s * 0.18, Math.PI / 2, -Math.PI / 2);
      fill("#06080a");
      g.fillStyle = "#11160b";
      g.font = `900 ${s * 0.5}px Arial Black, Arial`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("MINT", 0, s * 0.03);
      break;
    case "gem":
      g.moveTo(0, -s * 0.8);
      g.lineTo(s * 0.7, -s * 0.15);
      g.lineTo(0, s * 0.85);
      g.lineTo(-s * 0.7, -s * 0.15);
      g.closePath();
      fill("#4dffc3");
      g.beginPath();
      g.moveTo(-s * 0.7, -s * 0.15);
      g.lineTo(s * 0.7, -s * 0.15);
      g.moveTo(0, -s * 0.8);
      g.lineTo(0, s * 0.85);
      stroke("rgba(255,255,255,0.6)");
      break;
    case "card":
      g.roundRect(-s * 0.55, -s * 0.8, s * 1.1, s * 1.6, s * 0.12);
      fill("#c48cff");
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = (Math.PI / 5) * k - Math.PI / 2, rr = k % 2 ? s * 0.18 : s * 0.42;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      fill("#fff7a8");
      break;
    case "diamond": // diamond-shaped hands emblem
      g.moveTo(-s * 0.8, -s * 0.25);
      g.lineTo(-s * 0.45, -s * 0.7);
      g.lineTo(s * 0.45, -s * 0.7);
      g.lineTo(s * 0.8, -s * 0.25);
      g.lineTo(0, s * 0.8);
      g.closePath();
      fill("#9ee8ff");
      g.beginPath();
      g.moveTo(-s * 0.8, -s * 0.25);
      g.lineTo(s * 0.8, -s * 0.25);
      g.moveTo(-s * 0.2, -s * 0.7);
      g.lineTo(-s * 0.35, -s * 0.25);
      g.lineTo(0, s * 0.8);
      g.lineTo(s * 0.35, -s * 0.25);
      g.lineTo(s * 0.2, -s * 0.7);
      stroke("rgba(255,255,255,0.7)");
      break;
    case "crown":
      g.arc(0, 0, s * 0.8, 0, Math.PI * 2);
      fill("#ffd34d");
      g.fillStyle = "#3b2a00";
      g.font = `900 ${s}px Arial Black, Arial`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("R", 0, s * 0.06);
      break;
    case "genesis":
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.ellipse(0, 0, s * 0.85, s * 0.3, (Math.PI / 3) * k, 0, Math.PI * 2);
        stroke(["#ff6bd6", "#6bf2ff", "#fff36b"][k]);
      }
      g.beginPath();
      g.arc(0, 0, s * 0.18, 0, Math.PI * 2);
      fill("#ffffff");
      break;
    default: // legend: crowned star
      for (let k = 0; k < 10; k++) {
        const a = (Math.PI / 5) * k - Math.PI / 2, rr = k % 2 ? s * 0.38 : s * 0.85;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.closePath();
      fill("#ffe066");
      stroke("#ff8a00");
  }
}

/** Night sky dome: gradient, nebula wash and stars. */
export function skyTexture(top = 0x05080a, horizon = 0x18240f, seed = 3) {
  const key = "sky" + top + horizon;
  if (cache.has(key)) return cache.get(key);
  const W = 2048, H = 1024;
  const [c, g] = canvas(W, H);
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, hex(top));
  grd.addColorStop(0.52, hex(top));
  grd.addColorStop(0.5 + 0.0, hex(top));
  grd.addColorStop(0.62, hex(horizon));
  grd.addColorStop(1, "#000000");
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  const r = rand(seed);
  for (let i = 0; i < 8; i++) {
    const x = r() * W, y = H * 0.15 + r() * H * 0.35, rad = 150 + r() * 260;
    const n = g.createRadialGradient(x, y, 0, x, y, rad);
    const col = new THREE.Color(horizon).lerp(new THREE.Color(0x6a3cff), r() * 0.6);
    n.addColorStop(0, `rgba(${(col.r * 255) | 0},${(col.g * 255) | 0},${(col.b * 255) | 0},0.16)`);
    n.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = n;
    g.fillRect(0, 0, W, H);
  }
  for (let i = 0; i < 1600; i++) {
    const x = r() * W, y = r() * H * 0.6, a = r();
    g.fillStyle = `rgba(255,255,${200 + ((r() * 55) | 0)},${a * a * 0.9})`;
    const s = a > 0.97 ? 2.2 : a > 0.85 ? 1.4 : 0.8;
    g.fillRect(x, y, s, s);
  }
  // distant skyline silhouette
  g.fillStyle = "#020304";
  let x = 0;
  while (x < W) {
    const w = 20 + r() * 70, h = 20 + r() * 110;
    g.fillRect(x, H * 0.62 - h, w, h + H * 0.4);
    if (r() < 0.6)
      for (let k = 0; k < 6; k++) {
        g.fillStyle = r() < 0.5 ? "rgba(243,255,69,0.35)" : "rgba(160,200,255,0.25)";
        g.fillRect(x + 4 + r() * (w - 8), H * 0.62 - h + 6 + r() * h * 0.8, 2, 2);
        g.fillStyle = "#020304";
      }
    x += w + 4;
  }
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.mapping = THREE.EquirectangularReflectionMapping;
  cache.set(key, t);
  return t;
}

/** Soft round glow used by every particle. */
export function glowSprite(size = 128) {
  if (cache.has("glow")) return cache.get("glow");
  const [c, g] = canvas(size);
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.2, "rgba(255,255,255,0.85)");
  grd.addColorStop(0.5, "rgba(255,255,255,0.25)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cache.set("glow", t);
  return t;
}

/** Ground shadow / light pool decal. */
export function blobTexture(size = 128) {
  if (cache.has("blob")) return cache.get("blob");
  const [c, g] = canvas(size);
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, "rgba(255,255,255,0.9)");
  grd.addColorStop(0.6, "rgba(255,255,255,0.25)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  cache.set("blob", t);
  return t;
}

/** Energy gate: scrolling bars. */
export function gateTexture(size = 256) {
  if (cache.has("gate")) return cache.get("gate");
  const [c, g] = canvas(size);
  g.fillStyle = "#000";
  g.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 16) {
    const a = 0.25 + ((y / 16) % 3) * 0.25;
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.fillRect(0, y, size, 5);
  }
  const t = tex(c, { color: false });
  cache.set("gate", t);
  return t;
}
