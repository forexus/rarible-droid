// Procedural textures and portraits for Volt Dodge. All painted on canvas at load; no image files.
import * as THREE from "three";

const cache = new Map();
export const hex = (n) => "#" + n.toString(16).padStart(6, "0");
const once = (k, f) => (cache.has(k) ? cache.get(k) : (cache.set(k, f()), cache.get(k)));

export function canvas(w, h = w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")];
}
function rand(seed) {
  let s = seed >>> 0 || 7;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822519);
    s = Math.imul(s ^ (s >>> 13), 3266489917);
    return ((s ^= s >>> 16) >>> 0) / 4294967296;
  };
}
function tex(c, color = true) {
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Court floor: dark glossy deck plates, hex micro-pattern, painted lines and the arena logo. */
export function courtTexture(theme) {
  return once("court" + theme.id, () => {
    const W = 2048, H = 1024; // maps to the 26 × 13 m court plus a 2 m apron
    const [c, g] = canvas(W, H);
    const base = new THREE.Color(theme.floor);
    g.fillStyle = hex(theme.floor);
    g.fillRect(0, 0, W, H);
    const r = rand(theme.id.length * 31);
    // deck plates
    const pw = W / 15, ph = H / 7.5;
    for (let y = 0; y < H; y += ph)
      for (let x = 0; x < W; x += pw) {
        const k = 0.85 + r() * 0.3;
        g.fillStyle = "#" + base.clone().multiplyScalar(k).getHexString();
        g.fillRect(x + 2, y + 2, pw - 4, ph - 4);
      }
    // hex micro pattern
    g.strokeStyle = "rgba(255,255,255,0.035)";
    g.lineWidth = 1;
    const hs = 22;
    for (let y = 0, row = 0; y < H + hs; y += hs * 0.87, row++)
      for (let x = (row % 2) * hs * 0.5; x < W + hs; x += hs) {
        g.beginPath();
        for (let k = 0; k < 6; k++) g.lineTo(x + Math.cos((Math.PI / 3) * k) * hs * 0.48, y + Math.sin((Math.PI / 3) * k) * hs * 0.48);
        g.closePath();
        g.stroke();
      }
    // court lines (inner 26 × 13 m inside a 30 × 15 m texture area)
    const sx = W / 30, sy = H / 15;
    const cx = W / 2, cy = H / 2;
    const line = (x0, y0, x1, y1, col, w = 6) => {
      g.strokeStyle = col;
      g.lineWidth = w;
      g.shadowColor = col;
      g.shadowBlur = 18;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      g.shadowBlur = 0;
    };
    const lc = hex(theme.line);
    g.lineJoin = "round";
    line(cx - 13 * sx, cy - 6.5 * sy, cx + 13 * sx, cy - 6.5 * sy, lc);
    line(cx - 13 * sx, cy + 6.5 * sy, cx + 13 * sx, cy + 6.5 * sy, lc);
    line(cx - 13 * sx, cy - 6.5 * sy, cx - 13 * sx, cy + 6.5 * sy, lc);
    line(cx + 13 * sx, cy - 6.5 * sy, cx + 13 * sx, cy + 6.5 * sy, lc);
    line(cx, cy - 6.5 * sy, cx, cy + 6.5 * sy, "#ffffff", 8);
    // attack lines
    for (const s of [-1, 1]) line(cx + s * 4.5 * sx, cy - 6.5 * sy, cx + s * 4.5 * sx, cy + 6.5 * sy, lc + "99", 3);
    // centre ring and logo
    g.strokeStyle = lc;
    g.lineWidth = 5;
    g.shadowColor = lc;
    g.shadowBlur = 16;
    g.beginPath();
    g.arc(cx, cy, 2.4 * sy, 0, Math.PI * 2);
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = "rgba(243,255,69,0.12)";
    g.font = `900 ${Math.round(2.6 * sy)}px Arial Black, Arial`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("R", cx, cy + 6);
    // out-zone hatching behind the back lines
    g.save();
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? cx + 13 * sx : 0, w = cx - 13 * sx;
      g.beginPath();
      g.rect(x0, 0, w, H);
      g.clip();
      g.strokeStyle = "rgba(255,255,255,0.05)";
      g.lineWidth = 10;
      for (let k = -H; k < W; k += 40) {
        g.beginPath();
        g.moveTo(k, 0);
        g.lineTo(k + H, H);
        g.stroke();
      }
      g.restore();
      g.save();
    }
    g.restore();
    const t = tex(c);
    return t;
  });
}

/** Emissive-only lines for the floor (drives bloom). */
export function courtGlow(theme) {
  return once("glow" + theme.id, () => {
    const W = 1024, H = 512;
    const [c, g] = canvas(W, H);
    g.fillStyle = "#000";
    g.fillRect(0, 0, W, H);
    const sx = W / 30, sy = H / 15, cx = W / 2, cy = H / 2;
    g.strokeStyle = hex(theme.line);
    g.lineWidth = 4;
    g.strokeRect(cx - 13 * sx, cy - 6.5 * sy, 26 * sx, 13 * sy);
    g.strokeStyle = "#ffffff";
    g.beginPath();
    g.moveTo(cx, cy - 6.5 * sy);
    g.lineTo(cx, cy + 6.5 * sy);
    g.stroke();
    g.strokeStyle = hex(theme.line);
    g.beginPath();
    g.arc(cx, cy, 2.4 * sy, 0, Math.PI * 2);
    g.stroke();
    return tex(c);
  });
}

/** Energy ball surface: dark shell with glowing seams. */
export function ballTexture() {
  return once("ball", () => {
    const W = 512, H = 256;
    const [c, g] = canvas(W, H);
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, "#2b3036");
    grd.addColorStop(0.5, "#15181c");
    grd.addColorStop(1, "#2b3036");
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "#ffffff";
    g.lineWidth = 6;
    for (const y of [H * 0.5]) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      for (let x = 0; x <= W; x += 8) g.lineTo(x, H / 2 + Math.sin((x / W) * Math.PI * 2 + (k * Math.PI) / 2) * H * 0.38);
      g.stroke();
    }
    return tex(c);
  });
}

/** Back number + name for jerseys. */
export function numberTexture(num, color) {
  return once(`num${num}${color}`, () => {
    const [c, g] = canvas(128);
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = hex(color);
    g.font = "900 84px Arial Black, Arial";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(num), 64, 70);
    return tex(c);
  });
}

/** Arena backdrop (equirect-ish strip around the stadium). */
export function backdropTexture(theme) {
  return once("bg" + theme.id, () => {
    const W = 2048, H = 1024;
    const [c, g] = canvas(W, H);
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, hex(theme.sky[0]));
    grd.addColorStop(0.55, hex(theme.sky[1]));
    grd.addColorStop(1, hex(theme.sky[2]));
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    const r = rand(theme.id.length * 7 + 3);
    // stars
    for (let i = 0; i < 900; i++) {
      const a = r();
      g.fillStyle = `rgba(255,255,255,${a * a * 0.8})`;
      g.fillRect(r() * W, r() * H * 0.6, a > 0.96 ? 2 : 1, a > 0.96 ? 2 : 1);
    }
    switch (theme.id) {
      case "volts": // neon city skyline
        for (let x = 0; x < W; ) {
          const w = 30 + r() * 90, h = 120 + r() * 340;
          g.fillStyle = "#07090c";
          g.fillRect(x, H * 0.78 - h, w, h + H);
          for (let k = 0; k < h / 14; k++)
            if (r() < 0.45) {
              g.fillStyle = r() < 0.4 ? "rgba(243,255,69,0.7)" : "rgba(120,200,255,0.45)";
              g.fillRect(x + 4 + r() * (w - 10), H * 0.78 - h + 8 + k * 14, 4, 3);
            }
          if (r() < 0.2) {
            g.fillStyle = "#f3ff45";
            g.fillRect(x + w / 2 - 1, H * 0.78 - h - 30, 2, 30);
          }
          x += w + 6;
        }
        break;
      case "prism": {
        // crystal spires and light beams
        for (let i = 0; i < 26; i++) {
          const x = r() * W, h = 200 + r() * 450, w = 30 + r() * 70;
          const gr = g.createLinearGradient(x, H * 0.8 - h, x, H * 0.8);
          gr.addColorStop(0, i % 2 ? "rgba(255,79,216,0.55)" : "rgba(79,243,255,0.55)");
          gr.addColorStop(1, "rgba(20,10,40,0.9)");
          g.fillStyle = gr;
          g.beginPath();
          g.moveTo(x, H * 0.8 - h);
          g.lineTo(x + w / 2, H * 0.8);
          g.lineTo(x - w / 2, H * 0.8);
          g.fill();
        }
        break;
      }
      case "orbit": {
        // planet + station trusses
        const pg = g.createRadialGradient(W * 0.7, H * 0.95, 40, W * 0.7, H * 1.2, H * 0.9);
        pg.addColorStop(0, "#ffb35c");
        pg.addColorStop(0.35, "#b4501c");
        pg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = pg;
        g.fillRect(0, 0, W, H);
        g.strokeStyle = "rgba(160,170,180,0.55)";
        g.lineWidth = 3;
        for (let x = 0; x < W; x += 64) {
          g.beginPath();
          g.moveTo(x, H * 0.2);
          g.lineTo(x + 64, H * 0.3);
          g.moveTo(x + 64, H * 0.2);
          g.lineTo(x, H * 0.3);
          g.stroke();
        }
        g.fillStyle = "#1b1f24";
        g.fillRect(0, H * 0.18, W, 10);
        g.fillRect(0, H * 0.3, W, 10);
        break;
      }
      case "glacier": {
        // aurora curtains + ice ridges
        for (let k = 0; k < 4; k++) {
          g.strokeStyle = ["rgba(127,233,255,0.25)", "rgba(80,255,180,0.2)", "rgba(180,140,255,0.18)", "rgba(127,233,255,0.15)"][k];
          g.lineWidth = 60;
          g.beginPath();
          for (let x = 0; x <= W; x += 20) g.lineTo(x, H * (0.2 + k * 0.06) + Math.sin(x / 140 + k) * 40);
          g.stroke();
        }
        g.fillStyle = "#cfefff";
        g.beginPath();
        g.moveTo(0, H);
        for (let x = 0; x <= W; x += 60) g.lineTo(x, H * 0.72 - r() * 160);
        g.lineTo(W, H);
        g.fill();
        g.fillStyle = "rgba(14,34,51,0.55)";
        g.fillRect(0, H * 0.72, W, H);
        break;
      }
      case "void": {
        // black hole with accretion ring
        const bx = W * 0.5, by = H * 0.38;
        for (let i = 0; i < 60; i++) {
          g.strokeStyle = `rgba(${170 + r() * 80},${100 + r() * 80},255,${0.05 + r() * 0.08})`;
          g.lineWidth = 2 + r() * 6;
          g.beginPath();
          g.ellipse(bx, by, 160 + i * 6, 40 + i * 1.5, -0.15, 0, Math.PI * 2);
          g.stroke();
        }
        g.fillStyle = "#000";
        g.beginPath();
        g.arc(bx, by, 120, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(255,220,255,0.8)";
        g.lineWidth = 4;
        g.beginPath();
        g.arc(bx, by, 124, 0, Math.PI * 2);
        g.stroke();
        break;
      }
      default: {
        // solar furnace: a huge sun and heat vents
        const sg = g.createRadialGradient(W * 0.5, H * 0.45, 30, W * 0.5, H * 0.45, 420);
        sg.addColorStop(0, "#fff3c0");
        sg.addColorStop(0.3, "#ffb020");
        sg.addColorStop(0.6, "rgba(255,70,20,0.5)");
        sg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = sg;
        g.fillRect(0, 0, W, H);
        for (let x = 0; x < W; x += 90) {
          g.fillStyle = "#1a0703";
          g.fillRect(x, H * 0.7, 60, H);
          g.fillStyle = "rgba(255,120,30,0.6)";
          g.fillRect(x + 10, H * 0.72, 40, 6);
        }
      }
    }
    // stadium haze band
    const hz = g.createLinearGradient(0, H * 0.65, 0, H);
    hz.addColorStop(0, "rgba(0,0,0,0)");
    hz.addColorStop(1, "rgba(0,0,0,0.85)");
    g.fillStyle = hz;
    g.fillRect(0, 0, W, H);
    const t = tex(c);
    t.wrapS = THREE.RepeatWrapping;
    return t;
  });
}

export function glowSprite() {
  return once("glowspr", () => {
    const [c, g] = canvas(128);
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.25, "rgba(255,255,255,0.75)");
    gr.addColorStop(0.6, "rgba(255,255,255,0.18)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    return tex(c);
  });
}

export function bannerTexture(text, bg, fg = "#0a0c0d") {
  return once("ban" + text + bg, () => {
    const [c, g] = canvas(1024, 160);
    g.fillStyle = bg;
    g.fillRect(0, 0, 1024, 160);
    g.fillStyle = fg;
    g.font = "900 92px Arial Black, Arial";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 512, 86);
    return tex(c);
  });
}

// ------------------------------------------------------------------ portraits
/** A painted bust portrait of a player: helmet style, visor glow, team colours, number. Returns a canvas. */
export function portrait(team, pd, size = 256) {
  return once(`pt${team.id}${pd.num}${size}`, () => {
    const [c, g] = canvas(size);
    const S = size / 256;
    const col = hex(team.color), glow = hex(team.glow), acc = hex(team.accent);
    // background: team gradient with speed streaks
    const bg = g.createLinearGradient(0, 0, size, size);
    bg.addColorStop(0, acc);
    bg.addColorStop(1, "#05070a");
    g.fillStyle = bg;
    g.fillRect(0, 0, size, size);
    g.globalAlpha = 0.18;
    g.strokeStyle = col;
    g.lineWidth = 3 * S;
    for (let i = -size; i < size * 2; i += 22 * S) {
      g.beginPath();
      g.moveTo(i, size);
      g.lineTo(i + size * 0.6, 0);
      g.stroke();
    }
    g.globalAlpha = 1;
    const heavy = pd.build === 2, lean = pd.build === 0;
    const sw = (heavy ? 210 : lean ? 165 : 185) * S;
    // shoulders / armour
    g.fillStyle = "#14171b";
    g.beginPath();
    g.ellipse(128 * S, 262 * S, sw / 2 + 18 * S, 90 * S, 0, Math.PI, 0);
    g.fill();
    g.fillStyle = col;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(128 * S + s * sw * 0.36, 214 * S, 40 * S, 26 * S, s * 0.4, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = acc;
    g.fillRect(104 * S, 196 * S, 48 * S, 60 * S);
    g.fillStyle = col;
    g.font = `900 ${34 * S}px Arial Black, Arial`;
    g.textAlign = "center";
    g.fillText(String(pd.num), 128 * S, 242 * S);
    // neck + head shell
    g.fillStyle = "#23272c";
    g.fillRect(110 * S, 150 * S, 36 * S, 40 * S);
    const hx = 128 * S, hy = 112 * S, hr = 56 * S;
    const shell = g.createRadialGradient(hx - 18 * S, hy - 22 * S, 6 * S, hx, hy, hr);
    shell.addColorStop(0, "#5c636b");
    shell.addColorStop(0.5, "#24292e");
    shell.addColorStop(1, "#0d1013");
    g.fillStyle = shell;
    g.beginPath();
    g.arc(hx, hy, hr, 0, Math.PI * 2);
    g.fill();
    // helmet accents by style
    g.fillStyle = col;
    g.strokeStyle = col;
    switch (pd.helm) {
      case "fin":
        g.beginPath();
        g.moveTo(hx - 8 * S, hy - hr + 4 * S);
        g.lineTo(hx + 30 * S, hy - hr - 30 * S);
        g.lineTo(hx + 10 * S, hy - hr + 10 * S);
        g.fill();
        break;
      case "horns":
        for (const s of [-1, 1]) {
          g.beginPath();
          g.moveTo(hx + s * 30 * S, hy - 36 * S);
          g.lineTo(hx + s * 64 * S, hy - 88 * S);
          g.lineTo(hx + s * 44 * S, hy - 28 * S);
          g.fill();
        }
        break;
      case "crest":
        for (let k = 0; k < 6; k++) {
          g.beginPath();
          g.arc(hx, hy - hr + 2 * S - k * 3 * S, (7 - k * 0.5) * S, 0, Math.PI * 2);
          g.fill();
          g.translate(0, 0);
        }
        g.fillRect(hx - 6 * S, hy - hr - 14 * S, 12 * S, 40 * S);
        break;
      case "halo":
        g.lineWidth = 6 * S;
        g.shadowColor = glow;
        g.shadowBlur = 16 * S;
        g.beginPath();
        g.ellipse(hx, hy - hr - 14 * S, 46 * S, 12 * S, 0, 0, Math.PI * 2);
        g.stroke();
        g.shadowBlur = 0;
        break;
      case "dome":
        g.fillStyle = "rgba(180,220,255,0.18)";
        g.beginPath();
        g.arc(hx, hy, hr + 8 * S, Math.PI * 1.05, Math.PI * 1.95);
        g.fill();
        break;
      default:
        g.fillRect(hx - hr, hy - 6 * S, 10 * S, 30 * S);
        g.fillRect(hx + hr - 10 * S, hy - 6 * S, 10 * S, 30 * S);
    }
    // visor
    g.shadowColor = glow;
    g.shadowBlur = 22 * S;
    const vg = g.createLinearGradient(hx - hr, 0, hx + hr, 0);
    vg.addColorStop(0, glow);
    vg.addColorStop(0.5, "#ffffff");
    vg.addColorStop(1, glow);
    g.fillStyle = vg;
    g.beginPath();
    if (pd.helm === "dome") g.ellipse(hx, hy + 6 * S, 40 * S, 18 * S, 0, 0, Math.PI * 2);
    else g.roundRect(hx - hr * 0.82, hy - 2 * S, hr * 1.64, 22 * S, 11 * S);
    g.fill();
    g.shadowBlur = 0;
    // captain mark
    if (pd.captain) {
      g.fillStyle = "#f3ff45";
      g.font = `900 ${18 * S}px Arial Black, Arial`;
      g.textAlign = "left";
      g.fillText("C", 14 * S, 30 * S);
    }
    g.strokeStyle = col;
    g.lineWidth = 4 * S;
    g.strokeRect(2 * S, 2 * S, size - 4 * S, size - 4 * S);
    return c;
  });
}
