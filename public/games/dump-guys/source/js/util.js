import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const smooth = (t) => t * t * (3 - 2 * t);
export const angDiff = (a, b) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RNG {
  constructor(seed) { this.f = mulberry32(seed || (Math.random() * 1e9) | 0); }
  next() { return this.f(); }
  range(a, b) { return a + (b - a) * this.f(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.f() * arr.length)]; }
  chance(p) { return this.f() < p; }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.f() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}

// Global game state shared between modules
export const G = {
  scene: null,
  camera: null,
  renderer: null,
  world: null,
  chars: [],
  player: null,
  level: null,
  time: 0,
  fx: null,
  audio: null,
  quality: 'high',
  roundActive: false,
  paused: false,
};

export const tmpV = new THREE.Vector3();
export const tmpV2 = new THREE.Vector3();
export const tmpV3 = new THREE.Vector3();
export const UP = new THREE.Vector3(0, 1, 0);

export const PALETTE = [
  '#00e5ff', '#ff7a1a', '#fbf000', '#ff2fd0', '#39ff88', '#8a5cff',
  '#ff3355', '#ffffff', '#3d7bff', '#00ffc8', '#ffb800', '#c6ff00',
];

export const BOT_NAMES = [
  'Vector', 'Byte', 'Kernel', 'NullPtr', 'Pixel', 'Daemon', 'Cipher', 'Glitch', 'Sector', 'Proxy',
  'Voltage', 'Lumen', 'Hex', 'Packet', 'Socket', 'Raster', 'Quark', 'Flux', 'Nova', 'Echo',
  'Zero', 'Static', 'Cache', 'Tracer', 'Overclock', 'Bitrate', 'Halcyon', 'Synth', 'Mainframe', 'Aux',
  'FloorSweeper', 'RareBean', 'MintCondition', 'GasFee', 'DiamondPaws', 'WAGMI', 'FloorLord', 'Rugless',
];
