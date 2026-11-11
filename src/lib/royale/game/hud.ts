// HUD in the Hood-Royale style: dark-teal glass panels, condensed headline numerals, lime/yellow accents.
// Minimap top-left, compass top-centre, stat pills top-right, vitals bottom-left, icon hotbar bottom-right.
import * as THREE from "three";
import { asset } from "../assets";
import type { Poi } from "../world/world";
import { CONSUMABLES, def, PERKS, RARITY, type AmmoType, type Consumable, type WeaponClass, type WeaponItem } from "./weapons";
import type { Item } from "./loot";
import { itemColor, itemName } from "./loot";
import { levelName } from "./progression";

const ACCENT = "#fbf000";
const CSS = `
.rr{position:absolute;inset:0;pointer-events:none;font-family:Nunito,system-ui,sans-serif;color:#fff;user-select:none;overflow:hidden;cursor:none}
.rr *{box-sizing:border-box}
.rr .h{font-family:"Barlow Condensed",Impact,system-ui,sans-serif;font-weight:800;text-transform:uppercase;letter-spacing:.01em}
.rr .sp{font-weight:800;text-transform:uppercase;letter-spacing:.18em;font-size:12px}
.rr .glass{background:rgba(14,32,32,.72);border:1px solid rgba(255,255,255,.07);backdrop-filter:blur(6px);border-radius:14px}
.rr .sh{text-shadow:0 2px 0 rgba(0,0,0,.55),0 0 8px rgba(0,0,0,.35)}
.rr-reticle{position:absolute;width:0;height:0;pointer-events:none}
.rr-reticle .ring{position:absolute;border:2px solid rgba(255,255,255,.9);border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.4)}
.rr-reticle .dot{position:absolute;left:-2px;top:-2px;width:4px;height:4px;border-radius:50%;background:#fff;box-shadow:0 0 0 1px #000}
.rr-hit{position:absolute;width:30px;height:30px;margin:-15px;opacity:0;transition:opacity .15s}
.rr-hit:before,.rr-hit:after{content:"";position:absolute;left:13px;top:-2px;width:4px;height:34px;background:#fff;transform:rotate(45deg);border-radius:2px}
.rr-hit:after{transform:rotate(-45deg)}
.rr-hit.head:before,.rr-hit.head:after{background:${ACCENT}}
.rr-mm{position:absolute;left:28px;top:26px;width:290px;height:232px;border-radius:26px;border:6px solid #102624;box-shadow:0 6px 0 rgba(0,0,0,.35);overflow:hidden;background:#0d7fc4}
.rr-mode{position:absolute;left:30px;top:270px;display:flex;flex-direction:column;gap:6px}
.rr-mode .lbl{display:flex;align-items:center;gap:10px}
.rr-mode .lbl i{display:inline-block;width:20px;height:2px;background:#fff;opacity:.8}
.rr-timer{display:inline-flex;align-items:center;gap:8px;padding:6px 14px 6px 10px;border-radius:999px;background:rgba(14,32,32,.72);width:max-content}
.rr-timer b{font-size:22px;line-height:1}
.rr-compass{position:absolute;left:50%;top:18px;transform:translateX(-50%);width:760px;height:40px;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 18%,#000 82%,transparent);mask-image:linear-gradient(90deg,transparent,#000 18%,#000 82%,transparent)}
.rr-compass .strip{position:absolute;top:8px;left:0;white-space:nowrap;height:30px}
.rr-compass span{position:absolute;transform:translateX(-50%);font-size:15px;opacity:.85}
.rr-compass span.c{font-size:30px;opacity:1;top:-6px}
.rr-compass .tick{position:absolute;left:50%;top:0;width:2px;height:8px;background:#fff}
.rr-pills{position:absolute;right:26px;top:26px;display:flex;gap:10px}
.rr-pill{display:flex;align-items:center;gap:8px;padding:6px 16px;border-radius:999px;background:rgba(14,32,32,.78)}
.rr-pill b{font-size:28px;line-height:1}
.rr-pill small{font-size:11px;font-weight:800;letter-spacing:.12em;opacity:.85}
.rr-perf{position:absolute;right:30px;top:76px;font-size:11px;letter-spacing:.16em;font-weight:800;opacity:.7}
.rr-feed{position:absolute;right:26px;top:100px;display:flex;flex-direction:column;gap:6px;align-items:flex-end;font-size:15px;font-weight:800}
.rr-feed div{padding:2px 4px;animation:rrIn .2s}
.rr-vitals{position:absolute;left:30px;bottom:24px;width:min(460px,40vw);display:flex;flex-direction:column;gap:8px}
.rr-vrow{display:flex;align-items:center;gap:10px}
.rr-vrow svg{flex:none;filter:drop-shadow(0 2px 0 rgba(0,0,0,.4))}
.rr-bar{flex:1;height:22px;border-radius:999px;background:#163331;border:3px solid #0e2120;overflow:hidden;box-shadow:inset 0 2px 0 rgba(0,0,0,.35)}
.rr-bar>div{height:100%;border-radius:999px;transition:width .15s}
.rr-vrow b{font-size:40px;line-height:.9;min-width:74px}
.rr-lvl{display:inline-flex;align-items:center;gap:8px;padding:4px 12px 4px 6px;border-radius:999px;background:rgba(14,32,32,.72);width:max-content;font-size:12px;font-weight:800;margin-bottom:4px}
.rr-lvl .chip{background:${ACCENT};color:#111;border-radius:999px;padding:1px 8px;font-family:"Barlow Condensed",Impact,sans-serif;font-weight:800;font-size:15px}
.rr-lvl .xp{width:90px;height:5px;background:rgba(255,255,255,.15);border-radius:3px;overflow:hidden}
.rr-lvl .xp div{height:100%;background:${ACCENT}}
.rr-hot{position:absolute;right:26px;bottom:24px;display:flex;gap:12px;align-items:flex-end}
.rr-slot{width:112px;height:92px;border-radius:18px;background:#163233;border:3px solid #0d2322;position:relative;display:flex;align-items:center;justify-content:center;box-shadow:0 5px 0 rgba(0,0,0,.35)}
.rr-slot.on{width:118px;height:100px;border-color:#e9f2ef;background:linear-gradient(180deg,#c9d6d6,#8fa3a6)}
.rr-slot .num{position:absolute;left:8px;bottom:8px;width:24px;height:24px;border-radius:50%;background:${ACCENT};color:#111;font-size:14px;display:flex;align-items:center;justify-content:center;font-family:"Barlow Condensed",sans-serif;font-weight:800}
.rr-slot .empty{opacity:.55;font-size:18px}
.rr-slot .cnt{position:absolute;right:10px;bottom:4px;font-size:26px}
.rr-slot .rar{position:absolute;left:10px;right:10px;top:7px;height:4px;border-radius:2px}
.rr-ammo{position:absolute;right:30px;bottom:140px;text-align:right}
.rr-ammo .big{font-size:76px;line-height:.85}
.rr-ammo .big small{font-size:40px;opacity:.85}
.rr-cons{position:absolute;right:28px;bottom:236px;display:flex;gap:8px}
.rr-cons .c{width:58px;height:58px;border-radius:14px;background:rgba(14,32,32,.78);border:2px solid rgba(255,255,255,.08);position:relative;display:flex;align-items:center;justify-content:center}
.rr-cons .c b{position:absolute;right:5px;bottom:1px;font-size:18px}
.rr-cons .c i{width:22px;height:22px;border-radius:7px}
.rr-banner{position:absolute;left:50%;top:18%;transform:translateX(-50%);text-align:center;display:none}
.rr-banner .pill{display:inline-block;padding:10px 42px;border-radius:999px;background:#13221f;border:5px solid ${ACCENT};box-shadow:0 0 0 4px #13221f,0 8px 0 rgba(0,0,0,.35);font-size:60px;line-height:1}
.rr-banner .sub{margin-top:24px}
.rr-keys{position:absolute;left:50%;bottom:19%;transform:translateX(-50%);display:none;gap:26px;align-items:center}
.rr-keys .k{display:flex;align-items:center;gap:10px}
.rr-key{display:inline-block;background:#fff;color:#111;border-radius:9px;padding:3px 10px;font-weight:900;font-size:16px;box-shadow:0 4px 0 #13221f}
.rr-prompt{position:absolute;left:50%;top:62%;transform:translateX(-50%);display:none;padding:10px 16px;font-size:16px;font-weight:800;align-items:center;gap:10px}
.rr-toast{position:absolute;left:50%;top:28%;transform:translateX(-50%);font-size:46px;text-align:center;opacity:0;transition:opacity .3s}
.rr-toast .s{font-family:Nunito,sans-serif;font-size:15px;letter-spacing:.18em;font-weight:800;margin-top:8px}
.rr-dmg{position:absolute;font-family:"Barlow Condensed",Impact,sans-serif;font-weight:800;font-size:28px;text-shadow:0 3px 0 #000;pointer-events:none;white-space:nowrap}
.rr-big{position:absolute;inset:0;background:rgba(6,18,18,.82);display:none;align-items:center;justify-content:center;pointer-events:auto;cursor:crosshair}
.rr-big canvas{width:min(86vh,86vw);height:min(86vh,86vw);border-radius:28px;border:6px solid #102624}
.rr-big .t{position:absolute;top:2.5vh;left:0;right:0;text-align:center;font-size:34px}
.rr-heal{position:absolute;left:50%;top:56%;width:240px;transform:translateX(-50%);display:none;text-align:center;font-size:13px;font-weight:800}
.rr-heal .bar{height:8px;background:rgba(0,0,0,.5);border-radius:4px;overflow:hidden;margin-top:6px}
.rr-heal .bar div{height:100%;background:#8be04e}
.rr-veh{position:absolute;left:50%;bottom:30px;transform:translateX(-50%);display:none;padding:8px 18px;font-size:14px;font-weight:800;letter-spacing:.06em}
.rr-end{position:absolute;inset:0;background:radial-gradient(circle at 50% 40%,rgba(10,30,28,.55),rgba(4,12,12,.92));display:none;flex-direction:column;align-items:center;justify-content:center;pointer-events:auto;gap:12px;cursor:default}
.rr-end h1{font-size:120px;margin:0;line-height:.9}
.rr-end .row{font-size:16px;font-weight:800;letter-spacing:.08em;opacity:.92}
.rr-btn{pointer-events:auto;background:${ACCENT};color:#111;border:0;border-radius:14px;padding:16px 30px;font-size:20px;cursor:pointer;box-shadow:0 5px 0 rgba(0,0,0,.35)}
.rr-btn.alt{background:#e9f2ef}
.rr-card{position:absolute;left:calc(50% + 70px);top:40%;width:270px;display:none;padding:12px 14px;font-size:13px;border-left:6px solid #fff}
.rr-card .n{font-size:24px;line-height:1}
.rr-card table{width:100%;margin-top:6px;border-collapse:collapse;font-weight:700}
.rr-card td{padding:1px 0}
.rr-card td:last-child{text-align:right}
.rr-up{color:#8be04e}.rr-down{color:#ff6b6b}
.rr-storm{position:absolute;inset:0;background:radial-gradient(circle at center,transparent 38%,rgba(140,40,220,.5));display:none}
.rr-hurt{position:absolute;inset:0;background:radial-gradient(circle at center,transparent 55%,rgba(255,0,0,.45));opacity:0;transition:opacity .25s}
.rr-scope{position:absolute;inset:0;display:none;background:radial-gradient(circle at var(--x) var(--y),transparent 0,transparent 26vh,rgba(0,0,0,.55) 26.3vh)}
.rr-drop{position:absolute;inset:0;background:rgba(6,18,18,.84);display:none;flex-direction:column;align-items:center;justify-content:center;gap:12px;pointer-events:auto;cursor:crosshair}
.rr-drop canvas{width:min(72vh,86vw);height:min(72vh,86vw);border-radius:28px;border:6px solid ${ACCENT}}
.rr-help{position:absolute;left:50%;bottom:150px;transform:translateX(-50%);display:none;padding:14px 18px;font-size:14px;line-height:1.7;font-weight:700;max-width:640px}
@keyframes rrIn{from{transform:translateX(20px);opacity:0}}
`;

const HEART = `<svg width="38" height="34" viewBox="0 0 24 22"><path d="M12 21s-9-5.6-9-12A5 5 0 0 1 12 6a5 5 0 0 1 9 3c0 6.4-9 12-9 12z" fill="#8be04e" stroke="#163a17" stroke-width="1.6"/></svg>`;
const SHIELD = `<svg width="38" height="36" viewBox="0 0 24 24"><path d="M12 2l8 3v6c0 5-3.6 9.3-8 11-4.4-1.7-8-6-8-11V5z" fill="#3fa4ff" stroke="#0f2b4a" stroke-width="1.6"/></svg>`;
const PERSON = `<svg width="20" height="20" viewBox="0 0 24 24"><circle cx="12" cy="7" r="4.5" fill="#fff"/><path d="M3 22c0-5 4-8 9-8s9 3 9 8z" fill="#fff"/></svg>`;
const SKULL = `<svg width="20" height="20" viewBox="0 0 24 24"><path d="M12 2C6.5 2 3 5.8 3 10.5c0 2.6 1.2 4.4 3 5.6V20h3v-2h2v2h2v-2h2v2h3v-3.9c1.8-1.2 3-3 3-5.6C21 5.8 17.5 2 12 2z" fill="#fff"/><circle cx="8.5" cy="11" r="2.2" fill="#13221f"/><circle cx="15.5" cy="11" r="2.2" fill="#13221f"/></svg>`;
const BURST = `<svg width="20" height="20" viewBox="0 0 24 24"><path d="M12 1l2.4 6.2L21 5l-3.4 5.6L23 13l-6.2 1.2L18 21l-6-3.6L6 21l1.2-6.8L1 13l5.4-2.4L3 5l6.6 2.2z" fill="#fff"/></svg>`;
const CLOCK = `<svg width="20" height="20" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M12 6.5V12l3.5 2.2" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>`;

/** white weapon silhouettes for the hotbar */
const ICONS: Record<WeaponClass, string> = {
  pistol: "M8 22h26l2-5h6v-3H8zM12 22l-3 12h8l2-7h4l1-5z",
  smg: "M4 18h40v-4h6v4h4v6H34l-2 4h-6l-2 6h-8l2-6h-4l-1 8H8l1-8H4z",
  ar: "M2 18h50v-3h8v3h6v5H44l-2 4h-6l-3 9h-8l3-9h-6l-2 4H12l-2-4H2z",
  shotgun: "M2 17h58v5H40l-3 3H26l-2 10h-9l3-10h-6l-6 4H2z",
  dmr: "M2 18h58v4H40l-3 4h-6l-2 9h-8l2-9h-8l-6 4H2zM24 12h16v4H24z",
  sniper: "M0 19h64v3H42l-3 4h-6l-2 9h-8l2-9h-9l-9 4H0zM22 12h20v5H22z",
  lmg: "M2 17h56v6H42v8h-12v-8h-6l-3 10h-8l3-10H2z",
  launcher: "M2 14h52l6 3v6l-6 3H34v8h-8v-8h-6v6h-7v-6H2z",
};
function icon(cls: WeaponClass, color = "#fff", w = 74) {
  return `<svg width="${w}" height="${(w * 40) / 66}" viewBox="0 0 66 40"><path d="${ICONS[cls]}" fill="${color}" stroke="#0d2322" stroke-width="2" stroke-linejoin="round"/></svg>`;
}

export type HudState = {
  hp: number; shield: number; slots: (WeaponItem | null)[]; slot: number; ammo: Record<AmmoType, number>;
  cons: Record<Consumable, number>; alive: number; kills: number; damage: number; level: number; xpInto: number; xpNeed: number;
  zoneLabel: string; zoneTime: number; inStorm: boolean; reloading: number; spread: number; scoped: boolean;
  vehicle: { name: string; hp: number; max: number; speed: number; weapon?: string } | null;
  heal: { name: string; t: number; max: number } | null;
  mode: string; place: string; yaw: number; fps: number; ping: number;
};

export class Hud {
  readonly root: HTMLDivElement;
  private el: Record<string, HTMLElement> = {};
  private mm: CanvasRenderingContext2D;
  private mapImg = new Image();
  private bigCtx: CanvasRenderingContext2D;
  private dropCtx: CanvasRenderingContext2D;
  private dmg: { el: HTMLDivElement; p: THREE.Vector3; t: number }[] = [];
  private toastT = 0;
  bigOpen = false;
  onDropPick: ((x: number, z: number) => void) | null = null;
  onPlayAgain: (() => void) | null = null;
  onExit: (() => void) | null = null;
  dropPick: { x: number; z: number } | null = null;
  flight: { ax: number; az: number; bx: number; bz: number } | null = null;
  mouse = { x: 0, y: 0 };
  private hotKey = "";

  constructor(container: HTMLElement, private size: number, private pois: Poi[]) {
    if (!document.getElementById("rr-fonts")) {
      const l = document.createElement("link");
      l.id = "rr-fonts";
      l.rel = "stylesheet";
      l.href = "https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=Nunito:wght@600;800;900&display=swap";
      document.head.appendChild(l);
    }
    if (!document.getElementById("rr-style2")) {
      const s = document.createElement("style");
      s.id = "rr-style2";
      s.textContent = CSS;
      document.head.appendChild(s);
    }
    const r = document.createElement("div");
    r.className = "rr";
    r.innerHTML = `
      <div class="rr-storm" data-k="storm"></div><div class="rr-hurt" data-k="hurt"></div>
      <div class="rr-scope" data-k="scope"></div>
      <canvas class="rr-mm" data-k="mm" width="290" height="232"></canvas>
      <div class="rr-mode" data-k="mode"></div>
      <div class="rr-compass" data-k="compass"><div class="tick"></div><div class="strip h sh" data-k="strip"></div></div>
      <div class="rr-pills" data-k="pills"></div>
      <div class="rr-perf" data-k="perf"></div>
      <div class="rr-feed sh" data-k="feed"></div>
      <div class="rr-vitals" data-k="vitals">
        <div data-k="lvl"></div>
        <div class="rr-vrow">${HEART}<div class="rr-bar"><div data-k="hp" style="background:linear-gradient(180deg,#c6f56a,#8be04e)"></div></div><b class="h sh" data-k="hpt">100</b></div>
        <div class="rr-vrow">${SHIELD}<div class="rr-bar"><div data-k="sh" style="background:linear-gradient(180deg,#8fd1ff,#3fa4ff)"></div></div><b class="h sh" data-k="sht">0</b></div>
      </div>
      <div class="rr-ammo h sh" data-k="ammo"></div>
      <div class="rr-cons" data-k="cons"></div>
      <div class="rr-hot" data-k="hot"></div>
      <div class="rr-banner" data-k="banner"></div>
      <div class="rr-keys sp sh" data-k="keys"></div>
      <div class="rr-prompt glass" data-k="prompt"></div>
      <div class="rr-card glass" data-k="card"></div>
      <div class="rr-heal" data-k="heal"></div>
      <div class="rr-veh glass" data-k="veh"></div>
      <div class="rr-help glass" data-k="help"><b class="h" style="font-size:22px">Controls</b><br>W walk toward the cursor · S back · A/D strafe · Shift sprint · Space jump / parachute · C crouch<br>Mouse aims · Left click shoots · Right click aims down sights<br>E pick up / open · F enter or leave vehicles · R reload · 1-5 or wheel switch<br>Q heal · G grenade · M map · V first person · H close</div>
      <div class="rr-toast h sh" data-k="toast"></div>
      <div class="rr-reticle" data-k="ret"><div class="ring" data-k="ring"></div><div class="dot"></div></div>
      <div class="rr-hit" data-k="hit"></div>
      <div class="rr-big" data-k="big"><div class="t h sh">Island map · click to mark your drop · M to close</div><canvas width="1000" height="1000"></canvas></div>
      <div class="rr-drop" data-k="drop"><div class="h sh" style="font-size:52px" data-k="dropt">Pick your landing zone</div><canvas width="1000" height="1000"></canvas><div class="sp sh" style="opacity:.9">Click the island to choose where your drop pod lands · nobody else can see your pick</div></div>
      <div class="rr-end" data-k="end"></div>`;
    container.appendChild(r);
    this.root = r;
    r.querySelectorAll<HTMLElement>("[data-k]").forEach((e) => (this.el[e.dataset.k!] = e));
    this.mm = (this.el.mm as HTMLCanvasElement).getContext("2d")!;
    this.mapImg.src = asset("minimap.jpg");
    const bigCv = this.el.big.querySelector("canvas")!;
    this.bigCtx = bigCv.getContext("2d")!;
    const dropCv = this.el.drop.querySelector("canvas")!;
    this.dropCtx = dropCv.getContext("2d")!;
    const pick = (cv: HTMLCanvasElement, e: MouseEvent) => {
      const b = cv.getBoundingClientRect();
      const x = ((e.clientX - b.left) / b.width - 0.5) * this.size;
      const z = ((e.clientY - b.top) / b.height - 0.5) * this.size;
      this.dropPick = { x, z };
      this.onDropPick?.(x, z);
    };
    dropCv.addEventListener("click", (e) => pick(dropCv, e));
    bigCv.addEventListener("click", (e) => pick(bigCv, e));
    // compass strip
    let strip = "";
    const names: Record<number, string> = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };
    for (let d = -360; d <= 720; d += 15) {
      const a = ((d % 360) + 360) % 360;
      const n = names[a];
      strip += `<span class="${n && n.length === 1 ? "c" : ""}" style="left:${(d + 360) * 6}px;${n ? "font-size:" + (n.length === 1 ? 30 : 24) + "px;top:" + (n.length === 1 ? -6 : -2) + "px;opacity:1" : ""}">${n ?? a}</span>`;
    }
    this.el.strip.innerHTML = strip;
  }

  toggleHelp(force?: boolean) {
    const h = this.el.help;
    h.style.display = (force ?? h.style.display !== "block") ? "block" : "none";
  }

  private w2m(x: number, z: number, px: number) {
    return [(x / this.size + 0.5) * px, (z / this.size + 0.5) * px];
  }

  private labels(ctx: CanvasRenderingContext2D, px: number, fontPx: number, ox = 0, oy = 0, w = px, h = px) {
    ctx.font = `800 ${fontPx}px "Barlow Condensed", Impact, sans-serif`;
    ctx.textAlign = "center";
    for (const p of this.pois) {
      const [x, y] = this.w2m(p.x, p.z, px);
      if (x + ox < -60 || x + ox > w + 60 || y + oy < -20 || y + oy > h + 20) continue;
      ctx.fillStyle = "#fbf000";
      ctx.strokeStyle = "#13221f";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y + 2, fontPx * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = Math.max(3, fontPx * 0.22);
      ctx.strokeText(p.name.toUpperCase(), x, y - fontPx * 0.45);
      ctx.fillStyle = "#fff";
      ctx.fillText(p.name.toUpperCase(), x, y - fontPx * 0.45);
    }
  }

  private flightLine(ctx: CanvasRenderingContext2D, px: number) {
    if (!this.flight) return;
    const [ax, ay] = this.w2m(this.flight.ax, this.flight.az, px);
    const [bx, by] = this.w2m(this.flight.bx, this.flight.bz, px);
    ctx.save();
    ctx.setLineDash([3, 9]);
    ctx.lineCap = "round";
    ctx.strokeStyle = "#fbf000";
    ctx.lineWidth = Math.max(3, px / 300);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.restore();
  }

  private zoneDraw(ctx: CanvasRenderingContext2D, px: number, zone: { cur: { x: number; z: number; r: number }; next: { x: number; z: number; r: number } } | null, region: [number, number, number, number]) {
    if (!zone) return;
    const s = px / this.size;
    const [cx, cy] = this.w2m(zone.cur.x, zone.cur.z, px);
    ctx.fillStyle = "rgba(120,40,200,.38)";
    ctx.beginPath();
    ctx.rect(...region);
    ctx.arc(cx, cy, zone.cur.r * s, 0, Math.PI * 2, true);
    ctx.fill();
    const [nx, ny] = this.w2m(zone.next.x, zone.next.z, px);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(nx, ny, zone.next.r * s, 0, Math.PI * 2);
    ctx.stroke();
  }

  private arrow(ctx: CanvasRenderingContext2D, x: number, y: number, yaw: number, s = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-yaw);
    ctx.scale(s, s);
    ctx.fillStyle = "#c6f56a";
    ctx.strokeStyle = "#13221f";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(10, 10);
    ctx.lineTo(0, 5);
    ctx.lineTo(-10, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawMap(ctx: CanvasRenderingContext2D, px: number, me: { x: number; z: number; yaw: number } | null, zone: Parameters<Hud["zoneDraw"]>[2], markers: { x: number; z: number; c: string; r?: number }[] = []) {
    ctx.clearRect(0, 0, px, px);
    ctx.fillStyle = "#0d7fc4";
    ctx.fillRect(0, 0, px, px);
    if (this.mapImg.complete) ctx.drawImage(this.mapImg, 0, 0, px, px);
    this.zoneDraw(ctx, px, zone, [0, 0, px, px]);
    this.flightLine(ctx, px);
    for (const m of markers) {
      const [x, y] = this.w2m(m.x, m.z, px);
      ctx.fillStyle = m.c;
      ctx.strokeStyle = "#13221f";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, (m.r ?? 5) * 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    this.labels(ctx, px, Math.round(px / 48));
    if (this.dropPick) {
      const [x, y] = this.w2m(this.dropPick.x, this.dropPick.z, px);
      ctx.fillStyle = "#fbf000";
      ctx.strokeStyle = "#13221f";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 11, y - 24);
      ctx.lineTo(x + 11, y - 24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (me) {
      const [x, y] = this.w2m(me.x, me.z, px);
      this.arrow(ctx, x, y, me.yaw, 1.3);
    }
  }

  showDrop(on: boolean, title = "") {
    this.el.drop.style.display = on ? "flex" : "none";
    if (title) this.el.dropt.textContent = title;
  }

  drawDrop(zone: Parameters<Hud["zoneDraw"]>[2], markers: { x: number; z: number; c: string; r?: number }[]) {
    this.drawMap(this.dropCtx, 1000, null, zone, markers);
  }

  toggleBig(force?: boolean) {
    this.bigOpen = force ?? !this.bigOpen;
    this.el.big.style.display = this.bigOpen ? "flex" : "none";
  }

  minimap(me: { x: number; z: number; yaw: number }, zone: { cur: { x: number; z: number; r: number }; next: { x: number; z: number; r: number } }, markers: { x: number; z: number; c: string; r?: number }[], viewM = 1400) {
    const ctx = this.mm;
    const W = 290, H = 232;
    const px = (W * this.size) / viewM;
    ctx.save();
    ctx.fillStyle = "#0d7fc4";
    ctx.fillRect(0, 0, W, H);
    const [mx, my] = this.w2m(me.x, me.z, px);
    const ox = W / 2 - mx, oy = H / 2 - my;
    ctx.translate(ox, oy);
    if (this.mapImg.complete) ctx.drawImage(this.mapImg, 0, 0, px, px);
    this.zoneDraw(ctx, px, zone, [mx - W, my - H, W * 2, H * 2]);
    this.flightLine(ctx, px);
    for (const m of markers) {
      const [x, y] = this.w2m(m.x, m.z, px);
      ctx.fillStyle = m.c;
      ctx.strokeStyle = "#13221f";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, m.r ?? 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    this.labels(ctx, px, 15, ox, oy, W, H);
    ctx.restore();
    this.arrow(ctx, W / 2, H / 2, me.yaw, 1);
    if (this.bigOpen) this.drawMap(this.bigCtx, 1000, me, zone, markers);
  }

  update(s: HudState) {
    const e = this.el;
    e.hp.style.width = `${s.hp}%`;
    e.hpt.textContent = `${Math.ceil(s.hp)}`;
    e.sh.style.width = `${s.shield}%`;
    e.sht.textContent = `${Math.ceil(s.shield)}`;
    e.lvl.innerHTML = `<div class="rr-lvl"><span class="chip">LV ${s.level}</span>${levelName(s.level)}<div class="xp"><div style="width:${s.xpNeed ? (s.xpInto / s.xpNeed) * 100 : 100}%"></div></div></div>`;
    const w = s.slots[s.slot];
    e.ammo.innerHTML = w
      ? `<div class="big">${w.ammoIn}<small> / ${s.ammo[def(w.def).ammo]}</small></div><div class="sp" style="font-family:Nunito;color:${RARITY[w.rarity].color};margin-top:6px">${s.reloading > 0 ? "Reloading…" : def(w.def).name}</div>`
      : "";
    const hk = s.slots.map((x) => (x ? x.def + x.rarity + ":" + x.ammoIn : "-")).join("|") + s.slot;
    if (hk !== this.hotKey) {
      this.hotKey = hk;
      e.hot.innerHTML = s.slots
        .map((it, i) => {
          if (!it) return `<div class="rr-slot ${i === s.slot ? "on" : ""}"><span class="empty h">${i + 1}</span></div>`;
          const col = RARITY[it.rarity].color;
          return `<div class="rr-slot ${i === s.slot ? "on" : ""}" style="${i === s.slot ? "" : `background:linear-gradient(180deg,${col}55,#163233 70%)`}"><div class="rar" style="background:${col}"></div>${icon(def(it.def).cls, i === s.slot ? "#13221f" : "#fff")}<span class="num">${i + 1}</span><b class="cnt h sh">${it.ammoIn}</b></div>`;
        })
        .join("");
    }
    const cons: Consumable[] = ["bandage", "medkit", "shieldsmall", "shieldbig", "grenade", "keycard"];
    e.cons.innerHTML = cons
      .filter((c) => s.cons[c] > 0)
      .map((c) => `<div class="c" title="${CONSUMABLES[c].name}"><i style="background:${CONSUMABLES[c].color}"></i><b class="h sh">${s.cons[c]}</b></div>`)
      .join("");
    e.pills.innerHTML = `<div class="rr-pill">${PERSON}<b class="h">${s.alive}</b></div><div class="rr-pill">${SKULL}<b class="h">${s.kills}</b></div><div class="rr-pill">${BURST}<b class="h">${Math.round(s.damage)}</b><small>DMG</small></div>`;
    e.perf.textContent = `${s.ping} MS · ${s.fps} FPS`;
    const mm = Math.floor(s.zoneTime / 60), ss = Math.floor(s.zoneTime % 60);
    e.mode.innerHTML = `<div class="lbl sp sh">${s.mode} <i></i></div><div class="sh" style="font-weight:800;font-size:15px;margin-top:-4px;opacity:.95">${s.place}</div>${s.zoneLabel ? `<div class="rr-timer">${CLOCK}<b class="h">${mm}:${String(ss).padStart(2, "0")}</b><span class="sp" style="font-size:11px">${s.zoneLabel}</span></div>` : ""}`;
    // compass: 6px per degree, centred on facing
    const deg = ((-s.yaw * 180) / Math.PI + 360) % 360;
    (e.strip as HTMLElement).style.transform = `translateX(${380 - (deg + 360) * 6}px)`;
    e.storm.style.display = s.inStorm ? "block" : "none";
    e.scope.style.display = s.scoped ? "block" : "none";
    if (s.scoped) {
      e.scope.style.setProperty("--x", `${this.mouse.x}px`);
      e.scope.style.setProperty("--y", `${this.mouse.y}px`);
    }
    const g = 10 + s.spread * 7;
    const ring = e.ring;
    ring.style.cssText = `left:${-g}px;top:${-g}px;width:${g * 2}px;height:${g * 2}px`;
    e.ret.style.left = `${this.mouse.x}px`;
    e.ret.style.top = `${this.mouse.y}px`;
    e.hit.style.left = `${this.mouse.x}px`;
    e.hit.style.top = `${this.mouse.y}px`;
    if (s.heal) {
      e.heal.style.display = "block";
      e.heal.innerHTML = `<div class="sp sh">Using ${s.heal.name}</div><div class="bar"><div style="width:${(s.heal.t / s.heal.max) * 100}%"></div></div>`;
    } else e.heal.style.display = "none";
    if (s.vehicle) {
      e.veh.style.display = "block";
      e.veh.innerHTML = `${s.vehicle.name.toUpperCase()} · ${Math.round(s.vehicle.speed * 3.6)} KM/H · HULL ${Math.max(0, Math.round((s.vehicle.hp / s.vehicle.max) * 100))}%${s.vehicle.weapon ? " · " + s.vehicle.weapon : ""}`;
    } else e.veh.style.display = "none";
  }

  /** big centre banner + keycap hints (pass null to hide) */
  banner(title: string | null, sub = "", keys: [string, string][] = []) {
    const b = this.el.banner;
    if (!title) {
      b.style.display = "none";
    } else {
      const html = `<div class="pill h">${title}</div>${sub ? `<div class="sub sp sh" style="font-size:16px">${sub}</div>` : ""}`;
      if (b.innerHTML !== html) b.innerHTML = html;
      b.style.display = "block";
    }
    const k = this.el.keys;
    if (!keys.length) k.style.display = "none";
    else {
      const html = keys.map(([key, label]) => `<div class="k"><span class="rr-key">${key}</span>${label}</div>`).join("");
      if (k.innerHTML !== html) k.innerHTML = html;
      k.style.display = "flex";
    }
  }

  prompt(html: string | null) {
    const p = this.el.prompt;
    if (!html) {
      p.style.display = "none";
      return;
    }
    p.style.display = "flex";
    if (p.innerHTML !== html) p.innerHTML = html;
  }

  card(item: Item | null, current: WeaponItem | null) {
    const c = this.el.card;
    if (!item || item.t !== "w") {
      c.style.display = "none";
      return;
    }
    const w = item.w;
    const d = def(w.def);
    const cmp = (a: number, b: number | undefined, invert = false) => {
      if (b === undefined || a === b) return "";
      const better = invert ? a < b : a > b;
      return `<span class="${better ? "rr-up" : "rr-down"}"> ${better ? "▲" : "▼"}</span>`;
    };
    const cur = current;
    const dps = (x: WeaponItem) => Math.round((x.damage * def(x.def).pellets * x.rpm) / 60);
    c.style.display = "block";
    c.style.borderLeftColor = RARITY[w.rarity].color;
    c.innerHTML = `<div class="n h" style="color:${RARITY[w.rarity].color}">${itemName(item)}</div>
      <div style="opacity:.75;font-weight:700">${d.cls.toUpperCase()} · ${d.ammo} ammo · power ${w.score}${cur ? ` (yours ${cur.score})` : ""}</div>
      <div style="margin:6px 0">${icon(d.cls, RARITY[w.rarity].color, 90)}</div>
      <table>
      <tr><td>Damage</td><td>${w.damage}${d.pellets > 1 ? "×" + d.pellets : ""}${cmp(w.damage * d.pellets, cur ? cur.damage * def(cur.def).pellets : undefined)}</td></tr>
      <tr><td>DPS</td><td>${dps(w)}${cmp(dps(w), cur ? dps(cur) : undefined)}</td></tr>
      <tr><td>Fire rate</td><td>${w.rpm} rpm</td></tr>
      <tr><td>Magazine</td><td>${w.mag}${cmp(w.mag, cur?.mag)}</td></tr>
      <tr><td>Reload</td><td>${w.reload}s${cmp(w.reload, cur?.reload, true)}</td></tr>
      <tr><td>Accuracy</td><td>${(10 - w.spread).toFixed(1)}${cmp(-w.spread, cur ? -cur.spread : undefined)}</td></tr>
      <tr><td>Range</td><td>${w.range} m${cmp(w.range, cur?.range)}</td></tr>
      </table>
      ${w.perks.map((p) => `<div style="margin-top:4px;color:${ACCENT};font-weight:800">★ ${PERKS.find((x) => x.id === p)?.name} <span style="opacity:.8;color:#fff;font-weight:600">${PERKS.find((x) => x.id === p)?.desc}</span></div>`).join("")}`;
  }

  hitMarker(head: boolean) {
    const h = this.el.hit;
    h.className = "rr-hit" + (head ? " head" : "");
    h.style.opacity = "1";
    setTimeout(() => (h.style.opacity = "0"), 120);
  }

  hurt() {
    this.el.hurt.style.opacity = "1";
    setTimeout(() => (this.el.hurt.style.opacity = "0"), 200);
  }

  damageNumber(p: THREE.Vector3, v: number, head: boolean, shield: boolean) {
    const el = document.createElement("div");
    el.className = "rr-dmg";
    el.textContent = String(Math.round(v));
    el.style.color = head ? ACCENT : shield ? "#8fd1ff" : "#fff";
    if (head) el.style.fontSize = "36px";
    this.root.appendChild(el);
    this.dmg.push({ el, p: p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.4, 0)), t: 0.9 });
  }

  tick(dt: number, cam: THREE.Camera, w: number, h: number) {
    const v = new THREE.Vector3();
    for (let i = this.dmg.length - 1; i >= 0; i--) {
      const d = this.dmg[i];
      d.t -= dt;
      d.p.y += dt * 2;
      v.copy(d.p).project(cam);
      if (d.t <= 0 || v.z > 1) {
        d.el.remove();
        this.dmg.splice(i, 1);
        continue;
      }
      d.el.style.left = `${(v.x * 0.5 + 0.5) * w}px`;
      d.el.style.top = `${(-v.y * 0.5 + 0.5) * h}px`;
      d.el.style.opacity = String(Math.min(1, d.t * 2));
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.el.toast.style.opacity = "0";
    }
  }

  /** first line becomes the headline, the rest a spaced sub-line */
  toast(html: string, secs = 2.5) {
    const parts = html.split("</div>").map((p) => p.replace(/<div[^>]*>/g, "")).filter((p) => p.trim());
    this.el.toast.innerHTML = parts.length > 1 ? `${parts[0]}<div class="s">${parts.slice(1).join(" ")}</div>` : html;
    this.el.toast.style.opacity = "1";
    this.toastT = secs;
  }

  feed(html: string) {
    const f = this.el.feed;
    const d = document.createElement("div");
    d.innerHTML = html;
    f.prepend(d);
    while (f.children.length > 6) f.lastChild?.remove();
    setTimeout(() => d.remove(), 8000);
  }

  pickupFlash(it: Item) {
    this.feed(`<span style="color:${itemColor(it)}">+ ${itemName(it)}</span>`);
  }

  end(title: string, lines: string[], color = ACCENT) {
    const e = this.el.end;
    e.style.display = "flex";
    e.innerHTML = `<div class="sp sh">Match over</div><h1 class="h sh" style="color:${color}">${title}</h1>${lines.map((l) => `<div class="row sh">${l}</div>`).join("")}
      <div style="display:flex;gap:14px;margin-top:18px"><button class="rr-btn h" data-a="again">Play again</button><button class="rr-btn alt h" data-a="exit">Back to lobby</button></div>`;
    e.querySelector<HTMLButtonElement>('[data-a="again"]')!.onclick = () => this.onPlayAgain?.();
    e.querySelector<HTMLButtonElement>('[data-a="exit"]')!.onclick = () => this.onExit?.();
  }

  hideEnd() {
    this.el.end.style.display = "none";
  }

  dispose() {
    this.root.remove();
  }
}
