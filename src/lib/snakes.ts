import * as THREE from "three";

// Test hook for the automated control tests (was declared in the removed Mint Rush code).
declare global {
  interface Window {
    __controlsTest?: {
      getYaw: () => number;
      getSpeed: () => number;
      getX: () => number;
      getRow: () => number;
      setKeys: (codes: string[]) => void;
      setSteer?: (v: number) => void;
      getScore?: () => number;
      getRocks?: () => number;
      getLives?: () => number;
      getWeapon?: () => string;
      wipe?: () => void;
      grant?: (kind: string) => void;
    };
  }
}

export type SnakesPhase = "idle" | "run" | "clear" | "dead";
export type SnakesCam = "Chase" | "Top" | "Bumper";
export type SnakesHud = {
  phase: SnakesPhase;
  score: number;
  level: number;
  levelName: string;
  grid: "Square";
  time: number;
  timeMax: number;
  boost: number;
  pellets: number;
  quota: number;
  letters: string;
  shield: boolean;
  camera: SnakesCam;
  dead: "crash" | "boom" | "";
  banner: string;
  bannerSub: string;
};

export type SnakesHandle = {
  start: () => void;
  hold: (code: string) => void;
  release: (code: string) => void;
  cycleCam: () => void;
  dispose: () => void;
};

type Link = { to: number; arrival: number };
type Cell = {
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  dirs: THREE.Vector3[];
  links: (Link | null)[];
};
type PickupKind = "pellet" | "letter" | "shield" | "boost";
type Pickup = { cell: number; kind: PickupKind; slot: number; mesh: THREE.Object3D; taken: boolean };

const WORD = "RARIBLE";
const CAMS: SnakesCam[] = ["Chase", "Top", "Bumper"];
const STEP = 1 / 60;
const UP = new THREE.Vector3(0, 1, 0);
const FACE: { n: [number, number, number]; t: [number, number, number] }[] = [
  { n: [1, 0, 0], t: [0, 1, 0] },
  { n: [-1, 0, 0], t: [0, 1, 0] },
  { n: [0, 1, 0], t: [0, 0, -1] },
  { n: [0, -1, 0], t: [0, 0, -1] },
  { n: [0, 0, 1], t: [0, 1, 0] },
  { n: [0, 0, -1], t: [0, 1, 0] },
];

const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const vC = new THREE.Vector3();
const vD = new THREE.Vector3();
const vE = new THREE.Vector3();
const mA = new THREE.Matrix4();

function speedFor(lv: number) {
  return 2.8 + Math.max(0, lv - 1) * 0.34;
}

function makeDirs(normal: THREE.Vector3, count: number, tangent: THREE.Vector3) {
  const f = tangent.clone().sub(vA.copy(normal).multiplyScalar(tangent.dot(normal)));
  if (f.lengthSq() < 1e-8) {
    f.set(1, 0, 0);
    f.sub(vA.copy(normal).multiplyScalar(f.dot(normal)));
  }
  f.normalize();
  const dirs: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) dirs.push(f.clone().applyAxisAngle(normal, (i * Math.PI * 2) / count));
  return dirs;
}

function bestDir(cell: Cell, target: THREE.Vector3) {
  vA.copy(target).sub(cell.pos);
  vA.addScaledVector(cell.normal, -vA.dot(cell.normal));
  let best = 0;
  let dot = -Infinity;
  for (let i = 0; i < cell.dirs.length; i++) {
    const d = cell.dirs[i].dot(vA);
    if (d > dot) {
      dot = d;
      best = i;
    }
  }
  return best;
}

function weld(cells: Cell[], min: number, max: number) {
  const pairs: { i: number; j: number; d: number; ha: number; hb: number }[] = [];
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      const d = cells[i].pos.distanceTo(cells[j].pos);
      if (d < min || d > max) continue;
      pairs.push({ i, j, d, ha: bestDir(cells[i], cells[j].pos), hb: bestDir(cells[j], cells[i].pos) });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const pair of pairs) {
    const A = cells[pair.i];
    const B = cells[pair.j];
    if (A.links[pair.ha] || B.links[pair.hb]) continue;
    const arrivalB = (pair.hb + B.dirs.length / 2) % B.dirs.length;
    const arrivalA = (pair.ha + A.dirs.length / 2) % A.dirs.length;
    A.links[pair.ha] = { to: pair.j, arrival: arrivalB };
    B.links[pair.hb] = { to: pair.i, arrival: arrivalA };
  }
}

function center(cells: Cell[]) {
  const c = new THREE.Vector3();
  for (const cell of cells) c.add(cell.pos);
  c.multiplyScalar(1 / Math.max(1, cells.length));
  for (const cell of cells) cell.pos.sub(c);
}

function boxKeys(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
  const keys: string[] = [];
  for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) keys.push(`${x},${y},${z}`);
  return keys;
}

function voxelFaces(keys: string[], keepUnderside: boolean): Cell[] {
  const solid = new Set(keys);
  const cells: Cell[] = [];
  for (const key of keys) {
    const [x, y, z] = key.split(",").map(Number);
    for (const face of FACE) {
      if (!keepUnderside && face.n[1] === -1) continue;
      if (solid.has(`${x + face.n[0]},${y + face.n[1]},${z + face.n[2]}`)) continue;
      const normal = new THREE.Vector3(face.n[0], face.n[1], face.n[2]);
      const pos = new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5).addScaledVector(normal, 0.5);
      cells.push({
        pos,
        normal,
        dirs: makeDirs(normal, 4, new THREE.Vector3(face.t[0], face.t[1], face.t[2])),
        links: [null, null, null, null],
      });
    }
  }
  weld(cells, 0.62, 1.12);
  center(cells);
  return cells;
}

type Spec = { name: string; grid: "Square"; time: number; quota: number; cells: Cell[] };

function boardFor(level: number): Spec {
  const tier = Math.floor((level - 1) / 3);
  const kind = (level - 1) % 3;
  const extra = tier * 2;
  const time = Math.max(22, 34 - tier * 3);
  if (kind === 1) return { name: tier ? `The Curb ${tier + 1}` : "The Curb", grid: "Square", time: time + 8, quota: 8 + extra, cells: voxelFaces(boxKeys(0, 14, 0, 1, 0, 14).concat(boxKeys(5, 9, 1, 3, 5, 9)), false) };
  if (kind === 2) return { name: tier ? `The Can ${tier + 1}` : "The Can", grid: "Square", time: time + 4, quota: 8 + extra, cells: voxelFaces(boxKeys(0, 10, 0, 3, 0, 5), true) };
  return { name: tier ? `Yard ${tier + 1}` : "Yard", grid: "Square", time, quota: 6 + extra, cells: voxelFaces(boxKeys(0, 12, 0, 1, 0, 12), false) };
}

export function auditBoard(level: number) {
  const spec = boardFor(level);
  const cells = spec.cells;
  let oneWay = 0;
  let deadEnds = 0;
  for (let i = 0; i < cells.length; i++) {
    const links = cells[i].links.filter((link): link is Link => !!link);
    if (links.length === 0) deadEnds++;
    for (const link of links) {
      const back = cells[link.to].links.find((other) => other?.to === i);
      if (!back) oneWay++;
    }
  }
  const spawn = chooseSpawn(cells);
  const body = layBody(cells, spawn, 0, 4);
  return {
    name: spec.name,
    grid: spec.grid,
    cells: cells.length,
    deadEnds,
    oneWay,
    body: body.length,
    spawnNormalY: cells[spawn]?.normal.y ?? 0,
  };
}

function walkLen(cells: Cell[], start: number, heading: number) {
  let len = 0;
  let c = start;
  let h = heading;
  const seen = new Set<number>();
  while (len < 16 && !seen.has(c)) {
    seen.add(c);
    const link = cells[c].links[h];
    if (!link) break;
    h = link.arrival;
    c = link.to;
    len++;
  }
  return len;
}

function chooseSpawn(cells: Cell[]) {
  let bestI = -1;
  let best = -1;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (cell.normal.y < 0.85) continue;
    const n = cell.dirs.length;
    const back = walkLen(cells, i, n / 2);
    if (back < 3) continue;
    const forward = walkLen(cells, i, 0);
    if (forward < 3) continue;
    const left = walkLen(cells, i, 1 % n);
    const right = walkLen(cells, i, (n - 1) % n);
    if (left < 2 || right < 2) continue;
    const score = forward * 10 + back + Math.min(left, right) * 6;
    if (score > best) {
      best = score;
      bestI = i;
    }
  }
  if (bestI >= 0) return bestI;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].normal.y < 0.85) continue;
    if (walkLen(cells, i, cells[i].dirs.length / 2) >= 3) return i;
  }
  for (let i = 0; i < cells.length; i++) if (cells[i].normal.y > 0.85) return i;
  return 0;
}

function layBody(cells: Cell[], head: number, heading: number, length: number) {
  const behind: number[] = [];
  let c = head;
  let h = (heading + cells[c].dirs.length / 2) % cells[c].dirs.length;
  const seen = new Set<number>([head]);
  while (behind.length < length - 1) {
    const link = cells[c].links[h];
    if (!link || seen.has(link.to)) break;
    behind.push(link.to);
    seen.add(link.to);
    h = link.arrival;
    c = link.to;
  }
  return [...behind.reverse(), head];
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function basis(normal: THREE.Vector3, forward: THREE.Vector3, target: THREE.Matrix4, pos: THREE.Vector3) {
  vB.copy(forward);
  vB.addScaledVector(normal, -vB.dot(normal));
  if (vB.lengthSq() < 1e-8) {
    vB.set(Math.abs(normal.y) > 0.85 ? 1 : 0, Math.abs(normal.y) > 0.85 ? 0 : 1, 0);
    vB.addScaledVector(normal, -vB.dot(normal));
  }
  if (vB.lengthSq() < 1e-8) vB.set(0, 0, 1);
  vB.normalize();
  vC.crossVectors(normal, vB);
  if (vC.lengthSq() < 1e-8) vC.set(1, 0, 0);
  vC.normalize();
  target.makeBasis(vC, normal, vB);
  target.setPosition(pos);
}

function letterTexture(ch: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#fbf000";
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#111111";
  g.font = "700 88px Oswald, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(ch, 64, 72);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const EMPTY: SnakesHud = {
  phase: "idle",
  score: 0,
  level: 1,
  levelName: "Yard",
  grid: "Square",
  time: 34,
  timeMax: 34,
  boost: 0.7,
  pellets: 0,
  quota: 6,
  letters: "",
  shield: false,
  camera: "Chase",
  dead: "",
  banner: "",
  bannerSub: "",
};

export function mountSnakes(canvas: HTMLCanvasElement, onHud: (hud: SnakesHud) => void): SnakesHandle {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  renderer.setClearColor(0x000000);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = false;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.4, 46);

  const groutMat = new THREE.MeshBasicMaterial({ color: 0xfbf000 });
  const tileMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
  const snakeMat = new THREE.MeshBasicMaterial({ color: 0xfbf000 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const pelletMat = new THREE.MeshBasicMaterial({ color: 0xfbf000 });
  const boostMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const shieldMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const squareGrout = new THREE.BoxGeometry(1.02, 0.03, 1.02);
  const squareTile = new THREE.BoxGeometry(0.84, 0.05, 0.84);
  const bodyGeo = new THREE.BoxGeometry(0.66, 0.48, 0.9);
  const headGeo = new THREE.BoxGeometry(0.8, 0.52, 0.86);
  const pelletGeo = new THREE.SphereGeometry(0.2, 12, 8);
  const boostGeo = new THREE.OctahedronGeometry(0.24, 0);
  const shieldGeo = new THREE.TorusGeometry(0.26, 0.06, 8, 14);
  const letterGeo = new THREE.BoxGeometry(0.42, 0.08, 0.42);
  const textures: THREE.Texture[] = [];
  const letterMats = WORD.split("").map((ch) => {
    const tex = letterTexture(ch);
    if (tex) textures.push(tex);
    return new THREE.MeshBasicMaterial({ map: tex ?? null, color: 0xfbf000 });
  });

  const keys = new Set<string>();
  let phase: SnakesPhase = "idle";
  let level = 1;
  let score = 0;
  let spec: Spec = boardFor(1);
  let cells: Cell[] = spec.cells;
  let body: number[] = [];
  let heading = 0;
  let progress = 0;
  let grow = 0;
  let time = spec.time;
  let boost = 0.7;
  let pellets = 0;
  let letters = "";
  let shield = false;
  let cam: SnakesCam = "Chase";
  let dead: SnakesHud["dead"] = "";
  let banner = "";
  let bannerSub = "";
  let pickups: Pickup[] = [];
  let bob = 0;
  let shake = 0;
  let hudAt = 0;
  let hudKey = "";
  let acc = 0;
  let last = performance.now();
  let raf = 0;
  let audio: AudioContext | null = null;
  let groutMesh: THREE.InstancedMesh | null = null;
  let tileMesh: THREE.InstancedMesh | null = null;
  let bodyMesh: THREE.InstancedMesh | null = null;
  let pendingTurn: number[] = [];
  let clearLeft = 0;
  let cheer = 0;
  let camNeedsSnap = true;
  const camForward = new THREE.Vector3(0, 0, -1);
  const camUp = new THREE.Vector3(0, 1, 0);
  const head = new THREE.Mesh(headGeo, snakeMat);
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), eyeMat);
  const eyeR = eyeL.clone();
  scene.add(head, eyeL, eyeR);
  const bitsGeo = new THREE.BufferGeometry();
  const bitPos = new Float32Array(48 * 3);
  bitsGeo.setAttribute("position", new THREE.BufferAttribute(bitPos, 3));
  const bits = new THREE.Points(bitsGeo, new THREE.PointsMaterial({ color: 0xfbf000, size: 0.12, sizeAttenuation: true }));
  const bitVel: THREE.Vector3[] = Array.from({ length: 48 }, () => new THREE.Vector3());
  let bitLife = 0;
  scene.add(bits);
  bits.visible = false;

  function yawOf() {
    const cell = cells[body[body.length - 1] ?? 0];
    if (!cell) return 0;
    const f = cell.dirs[heading] ?? cell.dirs[0];
    return Math.atan2(-f.x, -f.z);
  }

  function emit(force = false) {
    const now = performance.now();
    if (!force && now - hudAt < 80) return;
    const key = [
      phase,
      score,
      level,
      spec.name,
      Math.ceil(Math.max(0, time)),
      Math.round(boost * 20),
      pellets,
      letters,
      shield ? 1 : 0,
      cam,
      dead,
      banner,
    ].join("|");
    if (!force && key === hudKey) return;
    hudKey = key;
    hudAt = now;
    onHud({
      phase,
      score,
      level,
      levelName: spec.name,
      grid: spec.grid,
      time: Math.max(0, time),
      timeMax: spec.time,
      boost,
      pellets,
      quota: spec.quota,
      letters,
      shield,
      camera: cam,
      dead,
      banner,
      bannerSub,
    });
  }

  function blip(freq: number, dur = 0.07) {
    if (!audio) return;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "square";
    osc.frequency.value = freq;
    gain.gain.value = 0.045;
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
    osc.stop(audio.currentTime + dur);
  }

  function unlock() {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audio) audio = new Ctx();
    void audio.resume();
  }

  function clearBoard() {
    for (const mesh of [groutMesh, tileMesh, bodyMesh]) {
      if (!mesh) continue;
      scene.remove(mesh);
      mesh.dispose();
    }
    groutMesh = tileMesh = bodyMesh = null;
    for (const pickup of pickups) scene.remove(pickup.mesh);
    pickups = [];
  }

  function paintBoard() {
    groutMesh = new THREE.InstancedMesh(squareGrout, groutMat, cells.length);
    tileMesh = new THREE.InstancedMesh(squareTile, tileMat, cells.length);
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      basis(cell.normal, cell.dirs[0], mA, cell.pos);
      groutMesh.setMatrixAt(i, mA);
      vD.copy(cell.pos).addScaledVector(cell.normal, 0.05);
      basis(cell.normal, cell.dirs[0], mA, vD);
      tileMesh.setMatrixAt(i, mA);
    }
    groutMesh.instanceMatrix.needsUpdate = true;
    tileMesh.instanceMatrix.needsUpdate = true;
    groutMesh.frustumCulled = false;
    tileMesh.frustumCulled = false;
    scene.add(groutMesh, tileMesh);
    bodyMesh = new THREE.InstancedMesh(bodyGeo, snakeMat, 128);
    bodyMesh.count = 0;
    bodyMesh.frustumCulled = false;
    bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(bodyMesh);
  }

  function load(nextLevel: number, keepScore: boolean) {
    clearBoard();
    level = nextLevel;
    spec = boardFor(level);
    cells = spec.cells;
    const spawn = chooseSpawn(cells);
    heading = 0;
    body = layBody(cells, spawn, heading, 4);
    progress = 0;
    grow = 0;
    time = spec.time;
    pellets = 0;
    letters = "";
    shield = false;
    pendingTurn = [];
    cheer = 0;
    banner = "";
    bannerSub = "";
    camNeedsSnap = true;
    if (!keepScore) {
      score = 0;
      boost = 0.7;
    }
    const blocked = new Set(body);
    const open: number[] = [];
    for (let i = 0; i < cells.length; i++) if (!blocked.has(i) && cells[i].links.some(Boolean)) open.push(i);
    const rng = mulberry32(level * 997);
    for (let i = open.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [open[i], open[j]] = [open[j], open[i]];
    }
    let cursor = 0;
    const take = () => open[cursor++] ?? open[0];
    for (let i = 0; i < spec.quota; i++) {
      const mesh = new THREE.Mesh(pelletGeo, pelletMat);
      pickups.push({ cell: take(), kind: "pellet", slot: i, mesh, taken: false });
      scene.add(mesh);
    }
    for (let i = 0; i < WORD.length; i++) {
      const mesh = new THREE.Mesh(letterGeo, letterMats[i]);
      pickups.push({ cell: take(), kind: "letter", slot: i, mesh, taken: false });
      scene.add(mesh);
    }
    const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    pickups.push({ cell: take(), kind: "shield", slot: 0, mesh: shieldMesh, taken: false });
    scene.add(shieldMesh);
    const boostMesh = new THREE.Mesh(boostGeo, boostMat);
    pickups.push({ cell: take(), kind: "boost", slot: 0, mesh: boostMesh, taken: false });
    scene.add(boostMesh);
    paintBoard();
    emit(true);
  }

  function burst() {
    const cell = cells[body[body.length - 1] ?? 0];
    if (!cell) return;
    for (let i = 0; i < bitVel.length; i++) {
      bitVel[i].set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 4);
      bitPos[i * 3] = cell.pos.x;
      bitPos[i * 3 + 1] = cell.pos.y;
      bitPos[i * 3 + 2] = cell.pos.z;
    }
    bitsGeo.attributes.position.needsUpdate = true;
    bits.visible = true;
    bitLife = 0.7;
    shake = 0.45;
  }

  function die(how: "crash" | "boom") {
    if (phase !== "run") return;
    phase = "dead";
    dead = how;
    burst();
    blip(how === "boom" ? 70 : 110, 0.2);
    emit(true);
  }

  function beginClear() {
    if (phase !== "run") return;
    score += 20;
    phase = "clear";
    clearLeft = 2.3;
    banner = `Round ${level} complete`;
    bannerSub = letters === WORD ? `RARIBLE · Get ready for round ${level + 1}` : `Get ready for round ${level + 1}`;
    blip(520, 0.1);
    blip(700, 0.12);
    blip(880, 0.16);
    emit(true);
  }

  function headPoint(target: THREE.Vector3) {
    const headCell = cells[body[body.length - 1]];
    if (!headCell) return target.set(0, 0, 0);
    const link = headCell.links[heading];
    if (link) target.copy(headCell.pos).lerp(cells[link.to].pos, Math.min(1, Math.max(0, progress)));
    else target.copy(headCell.pos);
    return target;
  }

  function tryCollect() {
    const pos = headPoint(vD);
    let got = false;
    for (const pickup of pickups) {
      if (pickup.taken) continue;
      if (pickup.kind === "letter" && pickup.slot !== letters.length) continue;
      if (pos.distanceTo(cells[pickup.cell].pos) > 0.72) continue;
      pickup.taken = true;
      pickup.mesh.visible = false;
      got = true;
      if (pickup.kind === "pellet") {
        pellets += 1;
        score += 5;
        grow += 1;
        time += 1.2;
        blip(640);
      } else if (pickup.kind === "letter") {
        letters += WORD[pickup.slot];
        score += 8;
        blip(880);
        if (letters === WORD) {
          score += 40;
          time += 10;
          boost = 1;
          cheer = 1.7;
          if (pellets < spec.quota) {
            banner = "RARIBLE";
            bannerSub = "Word complete";
          }
          blip(1040, 0.14);
        }
      } else if (pickup.kind === "shield") {
        shield = true;
        blip(420);
      } else {
        boost = 1;
        time += 8;
        blip(500);
      }
      if (pellets >= spec.quota) {
        beginClear();
        return;
      }
    }
    if (got) emit(true);
  }

  function turnDir(code: string) {
    if (code === "KeyA" || code === "ArrowLeft") return 1;
    if (code === "KeyD" || code === "ArrowRight") return -1;
    return 0;
  }

  function queueTurn(code: string) {
    const dir = turnDir(code);
    if (!dir) return;
    if (pendingTurn.length < 2) pendingTurn.push(dir);
    else pendingTurn[pendingTurn.length - 1] = dir;
  }

  function step(dt: number) {
    if (phase === "clear") {
      clearLeft -= dt;
      if (clearLeft <= 0) {
        phase = "run";
        load(level + 1, true);
        phase = "run";
        emit(true);
      }
      return;
    }
    if (phase !== "run") return;
    if (cheer > 0) {
      cheer -= dt;
      if (cheer <= 0) {
        cheer = 0;
        banner = "";
        bannerSub = "";
        emit(true);
      }
    }
    time -= dt;
    if (time <= 0) {
      time = 0;
      die("boom");
      return;
    }
    const turbo = (keys.has("ShiftLeft") || keys.has("ShiftRight")) && boost > 0.03;
    const brake = keys.has("KeyS") || keys.has("ArrowDown");
    if (turbo) boost = Math.max(0, boost - dt * 0.42);
    else boost = Math.min(1, boost + dt * 0.16);
    const headCell = cells[body[body.length - 1]];
    const link = headCell.links[heading];
    const span = link ? headCell.pos.distanceTo(cells[link.to].pos) : 1;
    const pace = speedFor(level) * (turbo ? 1.85 : 1) * (brake ? 0.42 : 1);
    progress += (pace * dt) / Math.max(0.25, span);
    if (progress < 1) {
      tryCollect();
      return;
    }
    progress -= 1;
    if (!link) {
      const n = headCell.dirs.length;
      const dir = pendingTurn.length ? pendingTurn[0] : 0;
      const turned = dir ? (heading + dir + n) % n : heading;
      const side = dir ? headCell.links[turned] : null;
      if (side) {
        pendingTurn.shift();
        heading = turned;
        progress = 0;
        return;
      }
      if (shield) {
        shield = false;
        heading = (heading + Math.floor(n / 2)) % n;
        progress = 0;
        pendingTurn = [];
        blip(180, 0.08);
        emit(true);
        return;
      }
      die("crash");
      return;
    }
    const nextId = link.to;
    const tail = body[0];
    const occupied = body.includes(nextId) && !(grow === 0 && nextId === tail);
    if (occupied) {
      if (shield) {
        shield = false;
        heading = (heading + Math.floor(headCell.dirs.length / 2)) % headCell.dirs.length;
        progress = 0;
        blip(180, 0.08);
        emit(true);
        return;
      }
      die("crash");
      return;
    }
    const turn = pendingTurn.length ? pendingTurn.shift()! : 0;
    body.push(nextId);
    heading = (link.arrival + turn + cells[nextId].dirs.length) % cells[nextId].dirs.length;
    if (grow > 0) grow -= 1;
    else body.shift();
    tryCollect();
  }

  function placePickup(pickup: Pickup) {
    if (pickup.taken) return;
    const cell = cells[pickup.cell];
    const nextLetter = pickup.kind === "letter" && pickup.slot === letters.length;
    const hop = Math.sin(bob * 3 + pickup.slot) * (nextLetter ? 0.12 : 0.05);
    pickup.mesh.position.copy(cell.pos).addScaledVector(cell.normal, 0.46 + hop);
    basis(cell.normal, cell.dirs[0], mA, pickup.mesh.position);
    pickup.mesh.quaternion.setFromRotationMatrix(mA);
    if (pickup.kind === "letter") {
      pickup.mesh.scale.setScalar(nextLetter ? 1.35 : 0.55);
      pickup.mesh.rotateOnAxis(cell.normal, bob * (nextLetter ? 1.4 : 0.4));
    } else if (pickup.kind === "boost") {
      pickup.mesh.rotateOnAxis(cell.normal, bob * 0.8);
    }
  }

  function renderSnake() {
    if (!bodyMesh) return;
    const last = body.length - 1;
    const n = Math.min(Math.max(0, last), bodyMesh.instanceMatrix.count);
    bodyMesh.count = n;
    const glide = Math.min(1, Math.max(0, progress));
    for (let i = 0; i < n; i++) {
      const from = cells[body[i]];
      const to = cells[body[i + 1]];
      if (!from || !to) continue;
      vE.copy(from.normal).lerp(to.normal, glide);
      if (vE.lengthSq() < 1e-8) vE.copy(from.normal);
      else vE.normalize();
      vA.copy(to.pos).sub(from.pos);
      if (vA.lengthSq() < 1e-8) vA.copy(from.dirs[0]);
      vD.copy(from.pos).lerp(to.pos, glide).addScaledVector(vE, 0.36);
      basis(vE, vA, mA, vD);
      bodyMesh.setMatrixAt(i, mA);
    }
    bodyMesh.instanceMatrix.needsUpdate = true;
    const headCell = cells[body[last]];
    if (!headCell) return;
    const link = headCell.links[heading];
    const next = link ? cells[link.to] : null;
    if (next) {
      vE.copy(headCell.normal).lerp(next.normal, glide);
      if (vE.lengthSq() < 1e-8) vE.copy(headCell.normal);
      else vE.normalize();
      vA.copy(next.pos).sub(headCell.pos);
      vD.copy(headCell.pos).lerp(next.pos, glide);
    } else {
      vE.copy(headCell.normal);
      vA.copy(headCell.dirs[heading] ?? headCell.dirs[0]);
      vD.copy(headCell.pos);
    }
    if (vA.lengthSq() < 1e-8) vA.copy(headCell.dirs[0]);
    vD.addScaledVector(vE, 0.36);
    basis(vE, vA, mA, vD);
    head.position.copy(vD);
    head.quaternion.setFromRotationMatrix(mA);
    vC.set(1, 0, 0).applyQuaternion(head.quaternion);
    if (vA.lengthSq() > 1e-8) vA.normalize();
    eyeL.position.copy(head.position).addScaledVector(vA, 0.22).addScaledVector(vE, 0.16).addScaledVector(vC, 0.16);
    eyeR.position.copy(head.position).addScaledVector(vA, 0.22).addScaledVector(vE, 0.16).addScaledVector(vC, -0.16);
  }

  function aimCamera(dt: number) {
    const headCell = cells[body[body.length - 1]];
    if (!headCell) return;
    const want = vA.copy(headCell.dirs[heading] ?? headCell.dirs[0]);
    want.addScaledVector(headCell.normal, -want.dot(headCell.normal));
    if (want.lengthSq() < 1e-6) want.set(0, 0, -1);
    want.normalize();
    const snap = camNeedsSnap || phase === "idle";
    camNeedsSnap = false;
    const follow = snap || phase !== "run" ? 1 : 1 - Math.exp(-2.4 * dt);
    if (headCell.normal.y > 0.85) camUp.set(0, 1, 0);
    else camUp.lerp(headCell.normal, follow);
    if (camUp.lengthSq() < 1e-6) camUp.copy(headCell.normal);
    camUp.normalize();
    camForward.lerp(want, follow);
    camForward.addScaledVector(camUp, -camForward.dot(camUp));
    if (camForward.lengthSq() < 1e-6) camForward.copy(want);
    camForward.normalize();
    const glide = Math.min(1, Math.max(0, progress));
    const tailFrom = cells[body[0]] ?? headCell;
    const tailTo = body.length > 1 ? cells[body[1]] : null;
    const focus = vE.copy(tailFrom.pos);
    if (tailTo) focus.lerp(tailTo.pos, glide);
    focus.lerp(head.position, 0.72);
    const right = vC.crossVectors(camForward, camUp);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    let desired: THREE.Vector3;
    if (cam === "Top") desired = vB.copy(focus).addScaledVector(camUp, 16);
    else if (cam === "Bumper") desired = vB.copy(focus).addScaledVector(right, 8.2).addScaledVector(camUp, 3.6);
    else desired = vB.copy(focus).addScaledVector(camForward, -7.4).addScaledVector(camUp, 5.4);
    if (shake > 0) {
      desired.x += (Math.random() - 0.5) * shake;
      desired.y += (Math.random() - 0.5) * shake;
      shake = Math.max(0, shake - dt);
    }
    const k = 1 - Math.exp((phase === "run" ? -6 : -10) * dt);
    camera.position.lerp(desired, snap ? 1 : k);
    camera.up.copy(camUp);
    camera.lookAt(focus);
  }

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    bob += dt;
    if (bitLife > 0) {
      bitLife -= dt;
      for (let i = 0; i < bitVel.length; i++) {
        bitPos[i * 3] += bitVel[i].x * dt;
        bitPos[i * 3 + 1] += bitVel[i].y * dt;
        bitPos[i * 3 + 2] += bitVel[i].z * dt;
      }
      bitsGeo.attributes.position.needsUpdate = true;
      if (bitLife <= 0) bits.visible = false;
    }
    acc += dt;
    let guard = 0;
    while (acc >= STEP && guard++ < 5) {
      acc -= STEP;
      step(STEP);
    }
    for (const pickup of pickups) placePickup(pickup);
    renderSnake();
    aimCamera(dt);
    if (phase === "run") emit(false);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }

  function onKey(e: KeyboardEvent, down: boolean) {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code)) e.preventDefault();
    if (down) {
      keys.add(e.code);
      if (!e.repeat) queueTurn(e.code);
    } else keys.delete(e.code);
    if (down && e.code === "KeyC" && phase === "run") {
      cam = CAMS[(CAMS.indexOf(cam) + 1) % CAMS.length];
      emit(true);
    }
  }
  const down = (e: KeyboardEvent) => onKey(e, true);
  const up = (e: KeyboardEvent) => onKey(e, false);
  const blur = () => keys.clear();
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", blur);
  const look = new ResizeObserver(resize);
  look.observe(canvas);
  resize();
  load(1, false);
  emit(true);
  raf = requestAnimationFrame(frame);

  window.__controlsTest = {
    getYaw: yawOf,
    getSpeed: () => (phase === "run" ? speedFor(level) : 0),
    getX: () => cells[body[body.length - 1] ?? 0]?.pos.x ?? 0,
    getRow: () => level,
    getScore: () => score,
    setKeys(codes: string[]) {
      for (const code of codes) {
        if (!keys.has(code)) queueTurn(code);
        keys.add(code);
      }
      for (const code of [...keys]) if (!codes.includes(code)) keys.delete(code);
    },
  };

  return {
    start() {
      unlock();
      dead = "";
      phase = "run";
      load(1, false);
      phase = "run";
      emit(true);
    },
    hold(code: string) {
      if (keys.has(code)) return;
      keys.add(code);
      queueTurn(code);
    },
    release(code: string) {
      keys.delete(code);
    },
    cycleCam() {
      cam = CAMS[(CAMS.indexOf(cam) + 1) % CAMS.length];
      emit(true);
    },
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      look.disconnect();
      if (window.__controlsTest?.getYaw === yawOf) delete window.__controlsTest;
      clearBoard();
      for (const geo of [squareGrout, squareTile, bodyGeo, headGeo, pelletGeo, boostGeo, shieldGeo, letterGeo, bitsGeo, eyeL.geometry]) geo.dispose();
      for (const mat of [groutMat, tileMat, snakeMat, eyeMat, pelletMat, boostMat, shieldMat, bits.material as THREE.Material, ...letterMats]) mat.dispose();
      for (const tex of textures) tex.dispose();
      renderer.dispose();
    },
  };
}
