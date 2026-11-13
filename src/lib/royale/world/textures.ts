// Hand-painted style textures generated at runtime on canvas (no asset downloads):
// grass, sand, rock, dirt, palm fronds, broad tropical leaves.
import * as THREE from "three";

function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h = w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function tex(c: HTMLCanvasElement, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** draw on a canvas with wrap-around so the texture tiles seamlessly */
function wrapDraw(size: number, draw: (x: number, y: number) => void, x: number, y: number) {
  draw(x, y);
  if (x < 40) draw(x + size, y);
  if (x > size - 40) draw(x - size, y);
  if (y < 40) draw(x, y + size);
  if (y > size - 40) draw(x, y - size);
}

const cache = new Map<string, THREE.Texture>();
const memo = (k: string, f: () => THREE.Texture) => cache.get(k) ?? (cache.set(k, f()), cache.get(k)!);

export const grassTex = () =>
  memo("grass", () => {
    const S = 512;
    const [c, g] = canvas(S);
    const r = rand(1);
    g.fillStyle = "#6a9e36";
    g.fillRect(0, 0, S, S);
    // soft patches
    for (let i = 0; i < 70; i++) {
      const x = r() * S, y = r() * S, rad = 30 + r() * 70;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      const col = r() < 0.5 ? "rgba(140,180,70,0.35)" : "rgba(70,120,40,0.3)";
      grd.addColorStop(0, col);
      grd.addColorStop(1, "rgba(0,0,0,0)");
      wrapDraw(S, (px, py) => {
        g.fillStyle = grd;
        g.save();
        g.translate(px - x, py - y);
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        g.restore();
      }, x, y);
    }
    // blades
    const shades = ["#5a8f2e", "#76ad3e", "#8cc04c", "#64992f", "#9fcd5a", "#4a7d2690"];
    for (let i = 0; i < 9000; i++) {
      const x = r() * S, y = r() * S, len = 4 + r() * 9, a = -Math.PI / 2 + (r() - 0.5) * 0.9;
      g.strokeStyle = shades[Math.floor(r() * shades.length)];
      g.lineWidth = 1 + r() * 1.4;
      wrapDraw(S, (px, py) => {
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
        g.stroke();
      }, x, y);
    }
    return tex(c);
  });

export const sandTex = () =>
  memo("sand", () => {
    const S = 512;
    const [c, g] = canvas(S);
    const r = rand(2);
    g.fillStyle = "#e6cc94";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 26; i++) {
      // wind ripples
      g.strokeStyle = `rgba(190,160,110,${0.12 + r() * 0.12})`;
      g.lineWidth = 2 + r() * 3;
      const y = r() * S;
      g.beginPath();
      for (let x = -10; x <= S + 10; x += 16) g.lineTo(x, y + Math.sin(x * 0.03 + i) * 6);
      g.stroke();
    }
    for (let i = 0; i < 16000; i++) {
      const v = r();
      g.fillStyle = v < 0.5 ? "rgba(160,125,80,0.35)" : v < 0.85 ? "rgba(255,245,215,0.45)" : "rgba(120,100,80,0.4)";
      g.fillRect(r() * S, r() * S, 1 + r() * 1.5, 1 + r() * 1.5);
    }
    return tex(c);
  });

export const rockTex = () =>
  memo("rock", () => {
    const S = 512;
    const [c, g] = canvas(S);
    const r = rand(3);
    g.fillStyle = "#8a8174";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) {
      const x = r() * S, y = r() * S, w = 20 + r() * 80, h = 10 + r() * 40;
      g.fillStyle = r() < 0.5 ? `rgba(70,62,55,${0.15 + r() * 0.2})` : `rgba(190,180,165,${0.12 + r() * 0.2})`;
      wrapDraw(S, (px, py) => {
        g.beginPath();
        g.ellipse(px, py, w, h, r() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }, x, y);
    }
    g.strokeStyle = "rgba(40,35,30,0.45)";
    for (let i = 0; i < 60; i++) {
      let x = r() * S, y = r() * S;
      g.lineWidth = 1 + r() * 2;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (r() - 0.5) * 50;
        y += r() * 30;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    return tex(c);
  });

export const dirtTex = () =>
  memo("dirt", () => {
    const S = 256;
    const [c, g] = canvas(S);
    const r = rand(4);
    g.fillStyle = "#8a6a43";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 5000; i++) {
      g.fillStyle = r() < 0.5 ? "rgba(60,42,25,0.35)" : "rgba(170,140,95,0.35)";
      g.fillRect(r() * S, r() * S, 1 + r() * 3, 1 + r() * 3);
    }
    return tex(c);
  });

/** palm frond: central rib with leaflets, alpha-cut */
export const frondTex = () =>
  memo("frond", () => {
    const W = 128, H = 512;
    const [c, g] = canvas(W, H);
    const r = rand(5);
    g.clearRect(0, 0, W, H);
    for (let y = 18; y < H - 6; y += 7) {
      const t = y / H;
      const len = (W / 2 - 4) * Math.sin(Math.min(1, t * 1.15) * Math.PI) * (0.85 + r() * 0.15);
      for (const side of [-1, 1]) {
        const grd = g.createLinearGradient(W / 2, y, W / 2 + side * len, y - 10);
        grd.addColorStop(0, "#2f7a2a");
        grd.addColorStop(0.6, "#58b043");
        grd.addColorStop(1, "#9ad85c");
        g.fillStyle = grd;
        g.beginPath();
        g.moveTo(W / 2, y + 2);
        g.quadraticCurveTo(W / 2 + side * len * 0.6, y - 2, W / 2 + side * len, y - 14);
        g.quadraticCurveTo(W / 2 + side * len * 0.55, y - 6, W / 2, y - 3);
        g.fill();
      }
    }
    g.strokeStyle = "#b4c46a";
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(W / 2, 0);
    g.lineTo(W / 2, H);
    g.stroke();
    return tex(c, false);
  });

/** a spray of small leaves: one card of a tree crown */
export const canopyTex = () =>
  memo("canopy", () => {
    const W = 256;
    const [c, g] = canvas(W, W);
    g.clearRect(0, 0, W, W);
    let s = 12345;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const greens = ["#2f7027", "#3f8f2f", "#56a83a", "#4a9a34", "#6fbf4a", "#356f2a", "#86c95a"];
    // twigs first, then leaves from the back (dark) to the front (light)
    g.strokeStyle = "rgba(70,52,34,0.9)";
    g.lineWidth = 2.5;
    for (let k = 0; k < 7; k++) {
      const a = rnd() * 6.283;
      g.beginPath();
      g.moveTo(W / 2, W / 2);
      g.quadraticCurveTo(W / 2 + Math.cos(a + 0.4) * 50, W / 2 + Math.sin(a + 0.4) * 50, W / 2 + Math.cos(a) * 105, W / 2 + Math.sin(a) * 105);
      g.stroke();
    }
    for (let k = 0; k < 120; k++) {
      const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 108;
      const x = W / 2 + Math.cos(a) * r, y = W / 2 + Math.sin(a) * r;
      const rx = 11 + rnd() * 10, ry = rx * (0.42 + rnd() * 0.2), rot = rnd() * 6.283;
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.fillStyle = greens[Math.min(greens.length - 1, Math.floor((k / 120) * 4 + rnd() * 3))];
      g.beginPath();
      g.moveTo(-rx, 0);
      g.quadraticCurveTo(0, -ry * 1.5, rx, 0);
      g.quadraticCurveTo(0, ry * 1.5, -rx, 0);
      g.fill();
      g.strokeStyle = "rgba(215,240,170,0.5)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-rx, 0);
      g.lineTo(rx, 0);
      g.stroke();
      g.restore();
    }
    return tex(c);
  });

/** broad tropical leaf (banana / monstera-ish) */
export const leafTex = () =>
  memo("leaf", () => {
    const W = 256, H = 512;
    const [c, g] = canvas(W, H);
    g.clearRect(0, 0, W, H);
    const grd = g.createLinearGradient(0, 0, W, H);
    grd.addColorStop(0, "#78c24a");
    grd.addColorStop(0.5, "#4f9e35");
    grd.addColorStop(1, "#2f7027");
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(W / 2, H - 4);
    g.bezierCurveTo(W * 1.02, H * 0.72, W * 0.98, H * 0.18, W / 2, 6);
    g.bezierCurveTo(W * 0.02, H * 0.18, -W * 0.02, H * 0.72, W / 2, H - 4);
    g.fill();
    g.strokeStyle = "rgba(220,240,160,0.75)";
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(W / 2, H - 4);
    g.lineTo(W / 2, 10);
    g.stroke();
    g.strokeStyle = "rgba(200,235,140,0.45)";
    g.lineWidth = 2;
    for (let y = 50; y < H - 40; y += 26) {
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(W / 2, y);
        g.quadraticCurveTo(W / 2 + side * W * 0.25, y - 10, W / 2 + side * W * 0.44, y - 34);
        g.stroke();
      }
    }
    // a few ragged tears
    g.globalCompositeOperation = "destination-out";
    const r = rand(7);
    for (let k = 0; k < 7; k++) {
      const y = 80 + r() * (H - 160), side = r() < 0.5 ? -1 : 1;
      g.beginPath();
      g.moveTo(W / 2 + side * W * 0.5, y - 20);
      g.lineTo(W / 2 + side * 18, y);
      g.lineTo(W / 2 + side * W * 0.5, y + 6);
      g.fill();
    }
    g.globalCompositeOperation = "source-over";
    return tex(c, false);
  });

export const barkTex = () =>
  memo("bark", () => {
    const [c, g] = canvas(64, 256);
    const r = rand(8);
    g.fillStyle = "#8a6a46";
    g.fillRect(0, 0, 64, 256);
    for (let y = 0; y < 256; y += 18 + r() * 6) {
      g.fillStyle = "rgba(60,40,25,0.55)";
      g.fillRect(0, y, 64, 3 + r() * 3);
      g.fillStyle = "rgba(200,170,120,0.3)";
      g.fillRect(0, y + 5, 64, 2);
    }
    return tex(c);
  });

export const paveTex = () =>
  memo("pave", () => {
    const S = 256;
    const [c, g] = canvas(S);
    const r = rand(9);
    g.fillStyle = "#b9b4aa";
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 32)
      for (let x = 0; x < S; x += 32) {
        const v = 0.9 + r() * 0.15;
        g.fillStyle = `rgb(${185 * v},${180 * v},${170 * v})`;
        g.fillRect(x + 1, y + 1, 30, 30);
      }
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = r() < 0.5 ? "rgba(80,75,70,0.18)" : "rgba(255,255,255,0.15)";
      g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
    }
    return tex(c);
  });

/** clump of grass blades (alpha card) */
export const tuftTex = () =>
  memo("tuft", () => {
    const W = 128, H = 128;
    const [c, g] = canvas(W, H);
    const r = rand(11);
    g.clearRect(0, 0, W, H);
    for (let i = 0; i < 46; i++) {
      const x = 14 + r() * 100, h = 50 + r() * 74, lean = (r() - 0.5) * 30;
      const grd = g.createLinearGradient(x, H, x + lean, H - h);
      grd.addColorStop(0, "#3f7a22");
      grd.addColorStop(1, r() < 0.3 ? "#b9d46a" : "#8cc04c");
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(x - 3, H);
      g.quadraticCurveTo(x + lean * 0.4, H - h * 0.6, x + lean, H - h);
      g.quadraticCurveTo(x + lean * 0.4 + 2, H - h * 0.55, x + 3, H);
      g.fill();
    }
    return tex(c, false);
  });
