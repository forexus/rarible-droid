import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export const MINT_WORTH = 5;

export type MintPhase = "idle" | "run" | "dead";
export type MintEnding = "clip" | "bank";
export type MintHud = { phase: MintPhase; row: number; mints: number; bank: number; ending: MintEnding };
export type MintDir = "f" | "b" | "l" | "r";

export type MintHandle = {
  start: () => void;
  bank: () => void;
  tap: (dir: MintDir) => void;
  holdDir: (dir: MintDir) => void;
  releaseDir: (dir: MintDir) => void;
  dispose: () => void;
};

type VehKind = "car" | "truck" | "van";
type Veh = { x: number; len: number; kind: VehKind; mesh: THREE.Group };
type Lane = {
  kind: "safe" | "road";
  dir: 1 | -1;
  speed: number;
  vehs: Veh[];
  blocks: number[];
  mint: number | null;
};
type RowView = { group: THREE.Group; coin: THREE.Object3D | null };
type Hop = { fx: number; fr: number; tx: number; tr: number; t: number; dir: MintDir };

const HOP = 0.17;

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

function hash(n: number) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

export function mountMintRush(canvas: HTMLCanvasElement, onHud: (hud: MintHud) => void): MintHandle {
  const geos = new Map<string, THREE.BufferGeometry>();
  const box = (w: number, h: number, d: number) => {
    const key = `b${w}x${h}x${d}`;
    let geo = geos.get(key);
    if (!geo) {
      geo = new THREE.BoxGeometry(w, h, d);
      geos.set(key, geo);
    }
    return geo;
  };

  const mark = document.createElement("canvas");
  mark.width = 128;
  mark.height = 128;
  const pen = mark.getContext("2d");
  if (pen) {
    pen.fillStyle = "#fbf000";
    pen.fillRect(0, 0, 128, 128);
    pen.fillStyle = "#111111";
    pen.font = "900 92px sans-serif";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillText("R", 64, 72);
  }
  const markTex = new THREE.CanvasTexture(mark);
  markTex.colorSpace = THREE.SRGBColorSpace;
  markTex.anisotropy = 4;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, canvas.clientWidth < 700 ? 1.25 : 1.6));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.Fog(0x000000, 26, 48);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 80);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd4d4d4, 1.08));
  const sun = new THREE.DirectionalLight(0xffffff, 0.48);
  sun.position.set(5.5, 12, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  const shade = sun.shadow.camera;
  shade.near = 1;
  shade.far = 36;
  shade.left = -12;
  shade.right = 12;
  shade.top = 14;
  shade.bottom = -14;
  scene.add(sun, sun.target);

  const ink = new THREE.MeshLambertMaterial({ color: 0x111111 });
  const asphalt = new THREE.MeshLambertMaterial({ color: 0x1c1c1c });
  const volt = new THREE.MeshLambertMaterial({ color: 0xfbf000 });
  const token = new THREE.MeshBasicMaterial({ color: 0xffffff, map: markTex });
  const face = new THREE.MeshBasicMaterial({ color: 0xffffff, map: markTex });
  const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const vehMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  treeMat.shadowSide = THREE.FrontSide;
  vehMat.shadowSide = THREE.FrontSide;
  let treeGeo: THREE.BufferGeometry | null = null;
  const vehGeo: Record<VehKind, THREE.BufferGeometry | null> = { car: null, van: null, truck: null };
  const vehLen: Record<VehKind, number> = { car: 1.61, van: 1.7, truck: 2.46 };
  let disposed = false;

  function sprout(group: THREE.Object3D) {
    if (!treeGeo || group.children.length) return;
    group.add(new THREE.Mesh(treeGeo, treeMat));
    const leaf = group.children[0] as THREE.Mesh;
    leaf.castShadow = true;
    leaf.receiveShadow = true;
  }

  function plantTrees() {
    if (!treeGeo) return;
    scene.traverse((obj) => {
      if (obj.name === "mint-tree") sprout(obj);
    });
  }

  new GLTFLoader().load("/tree.glb", (gltf) => {
    if (disposed) return;
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const parts: THREE.BufferGeometry[] = [];
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const geo = mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrixWorld);
      parts.push(geo);
    });
    const merged = mergeGeometries(parts, false);
    for (const geo of parts) geo.dispose();
    if (!merged) return;
    merged.computeBoundingBox();
    const bb = merged.boundingBox;
    if (!bb) return;
    const height = Math.max(0.001, bb.max.y - bb.min.y);
    const span = Math.max(0.001, bb.max.x - bb.min.x, bb.max.z - bb.min.z);
    merged.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    // Already standing on the trunk. Fit the canopy on one curb.
    merged.scale(0.82 / span, 1.12 / height, 0.82 / span);
    treeGeo = merged;
    plantTrees();
  }, undefined, (err) => {
    console.error(err);
  });

  function bakeUpright(gltf: { scene: THREE.Group }, fitWidth: number, opts?: { skipTilt?: boolean; yaw?: number }) {
    const root = gltf.scene;
    if (!opts?.skipTilt) root.rotation.x = -Math.PI / 2;
    if (opts?.yaw) root.rotation.y = opts.yaw;
    root.updateMatrixWorld(true);
    const parts: THREE.BufferGeometry[] = [];
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const geo = mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrixWorld);
      parts.push(geo);
    });
    const merged = mergeGeometries(parts, false);
    for (const geo of parts) geo.dispose();
    if (!merged) return null;
    merged.computeBoundingBox();
    const bb = merged.boundingBox;
    if (!bb) return null;
    const width = Math.max(0.001, bb.max.z - bb.min.z);
    const scale = fitWidth / width;
    merged.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    merged.scale(scale, scale, scale);
    return merged;
  }

  function mountVeh(group: THREE.Object3D, kind: VehKind) {
    const geo = vehGeo[kind];
    if (!geo || group.children.length) return;
    const mesh = new THREE.Mesh(geo, vehMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  function plantVehs(kind: VehKind) {
    const geo = vehGeo[kind];
    if (!geo) return;
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    if (bb) vehLen[kind] = bb.max.x - bb.min.x;
    for (const lane of lanes.values()) {
      for (const veh of lane.vehs) {
        if (veh.kind !== kind) continue;
        veh.len = vehLen[kind];
        mountVeh(veh.mesh, kind);
      }
    }
  }

  const vehFit: Record<VehKind, { url: string; width: number; skipTilt?: boolean; yaw?: number }> = {
    car: { url: "/car.glb", width: 0.86, skipTilt: true, yaw: Math.PI },
    van: { url: "/ambulance.glb", width: 0.84, skipTilt: true, yaw: Math.PI },
    truck: { url: "/truck.glb", width: 0.86, skipTilt: true, yaw: Math.PI },
  };
  (Object.keys(vehFit) as VehKind[]).forEach((kind) => {
    const spec = vehFit[kind];
    new GLTFLoader().load(spec.url, (gltf) => {
      if (disposed) return;
      const geo = bakeUpright(gltf, spec.width, { skipTilt: spec.skipTilt, yaw: spec.yaw });
      if (!geo) return;
      vehGeo[kind] = geo;
      plantVehs(kind);
    }, undefined, (err) => {
      console.error(err);
    });
  });

  type BldgKind = "store" | "bar" | "police" | "hospital" | "tower";
  type BldgSign = { geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial };
  type BldgAsset = { body: THREE.BufferGeometry; signs: BldgSign[] };
  const bldgAssets = new Map<BldgKind, BldgAsset>();
  const bldgMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const BLDG_KINDS: BldgKind[] = ["store", "bar", "police", "hospital", "tower"];
  const BLDG_URL: Record<BldgKind, string> = {
    store: "/rarible-storefront.glb",
    bar: "/bar.glb",
    police: "/police-station.glb",
    hospital: "/hospital.glb",
    tower: "/building.glb",
  };

  function prepareBody(geo: THREE.BufferGeometry) {
    for (const key of Object.keys(geo.attributes)) {
      if (key !== "position" && key !== "normal" && key !== "color") geo.deleteAttribute(key);
    }
    const color = geo.getAttribute("color");
    if (color && (color.itemSize !== 3 || color.normalized)) {
      const arr = new Float32Array(color.count * 3);
      for (let i = 0; i < color.count; i++) {
        arr[i * 3] = color.getX(i);
        arr[i * 3 + 1] = color.getY(i);
        arr[i * 3 + 2] = color.getZ(i);
      }
      geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    }
    if (!geo.getAttribute("normal")) geo.computeVertexNormals();
    if (!geo.getAttribute("color")) {
      const pos = geo.getAttribute("position");
      const arr = new Float32Array(pos.count * 3);
      arr.fill(1);
      geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    }
  }

  function bakeBuilding(gltf: { scene: THREE.Group }): BldgAsset | null {
    const root = gltf.scene;
    // Facades face +Z. Swing that face onto -X so the street edge is min X.
    root.rotation.y = -Math.PI / 2;
    root.updateMatrixWorld(true);
    const bodyParts: THREE.BufferGeometry[] = [];
    const signParts: { geo: THREE.BufferGeometry; map: THREE.Texture }[] = [];
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const geo = mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrixWorld);
      const raw = mesh.material;
      const mat = (Array.isArray(raw) ? raw[0] : raw) as THREE.MeshStandardMaterial | undefined;
      const label = `${mesh.name} ${mat?.name ?? ""}`.toLowerCase();
      if (label.includes("sign") && mat?.map) signParts.push({ geo, map: mat.map });
      else {
        prepareBody(geo);
        bodyParts.push(geo);
      }
    });
    const body = mergeGeometries(bodyParts, false);
    for (const geo of bodyParts) geo.dispose();
    if (!body) {
      for (const sign of signParts) sign.geo.dispose();
      return null;
    }
    body.computeBoundingBox();
    const bb = body.boundingBox?.clone() ?? new THREE.Box3();
    for (const sign of signParts) {
      sign.geo.computeBoundingBox();
      if (sign.geo.boundingBox) bb.union(sign.geo.boundingBox);
    }
    const along = Math.max(0.001, bb.max.z - bb.min.z);
    const height = Math.max(0.001, bb.max.y - bb.min.y);
    let scale = 3.5 / along;
    if (height * scale > 4.5) scale = 4.5 / height;
    const ox = -bb.min.x;
    const oy = -bb.min.y;
    const oz = -(bb.min.z + bb.max.z) / 2;
    body.translate(ox, oy, oz);
    body.scale(scale, scale, scale);
    const signs: BldgSign[] = signParts.map(({ geo, map }) => {
      geo.translate(ox, oy, oz);
      geo.scale(scale, scale, scale);
      map.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.45 });
      return { geo, mat };
    });
    return { body, signs };
  }

  function mountBldg(group: THREE.Object3D) {
    const kind = group.userData.kind as BldgKind;
    const side = group.userData.side as 1 | -1;
    const asset = bldgAssets.get(kind);
    if (!asset || group.children.length) return;
    group.position.x = side * 7.05;
    group.rotation.y = side === 1 ? 0 : Math.PI;
    const shell = new THREE.Mesh(asset.body, bldgMat);
    shell.castShadow = false;
    shell.receiveShadow = true;
    group.add(shell);
    for (const sign of asset.signs) {
      const card = new THREE.Mesh(sign.geo, sign.mat);
      card.castShadow = false;
      card.receiveShadow = false;
      group.add(card);
    }
  }

  function plantBuildings() {
    scene.traverse((obj) => {
      if (obj.name === "mint-bldg") mountBldg(obj);
    });
  }

  function addSideBuilding(parent: THREE.Group, row: number, side: 1 | -1) {
    const pitch = 4;
    const phase = side === 1 ? 1 : 3;
    if (row < 1 || row % pitch !== phase) return;
    const slot = side === 1 ? (row - 1) / pitch : (row - 3) / pitch;
    const kind = BLDG_KINDS[(slot + (side === 1 ? 0 : 2)) % BLDG_KINDS.length];
    const g = new THREE.Group();
    g.name = "mint-bldg";
    g.userData.kind = kind;
    g.userData.side = side;
    parent.add(g);
    mountBldg(g);
  }

  (Object.keys(BLDG_URL) as BldgKind[]).forEach((kind) => {
    new GLTFLoader().load(BLDG_URL[kind], (gltf) => {
      if (disposed) return;
      const asset = bakeBuilding(gltf);
      if (!asset || disposed) return;
      bldgAssets.set(kind, asset);
      plantBuildings();
    }, undefined, (err) => {
      console.error(err);
    });
  });

  function vehicle(kind: VehKind) {
    const g = new THREE.Group();
    g.name = "mint-veh";
    g.userData.kind = kind;
    mountVeh(g, kind);
    return { group: g, len: vehLen[kind] };
  }

  const droid = new THREE.Group();
  scene.add(droid);
  const frogMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  let frogMixer: THREE.AnimationMixer | null = null;
  let frogJump: THREE.AnimationClip | null = null;

  new GLTFLoader().load("/frog.glb", (gltf) => {
    if (disposed) return;
    const model = gltf.scene;
    model.updateMatrixWorld(true);
    const fitted = new THREE.Box3().setFromObject(model);
    const height = Math.max(0.001, fitted.max.y - fitted.min.y);
    const fit = 0.46 / height;
    model.scale.setScalar(fit);
    model.position.set(
      -((fitted.min.x + fitted.max.x) / 2) * fit,
      -fitted.min.y * fit,
      -((fitted.min.z + fitted.max.z) / 2) * fit,
    );
    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = frogMat;
      mesh.receiveShadow = true;
      const part = mesh.name;
      mesh.castShadow = /torso|head|thigh|foot/i.test(part) && !/toe|finger/i.test(part);
    });
    droid.add(model);
    const clip = gltf.animations.find((anim) => /jump/i.test(anim.name)) ?? gltf.animations[0];
    if (!clip) return;
    frogJump = clip;
    frogMixer = new THREE.AnimationMixer(model);
    const action = frogMixer.clipAction(clip);
    action.play();
  }, undefined, (err) => {
    console.error(err);
  });

  const lanes = new Map<number, Lane>();
  const views = new Map<number, RowView>();
  let top = -1;
  let phase: MintPhase = "idle";
  let ending: MintEnding = "clip";
  let best = 0;
  let mints = 0;
  let shake = 0;
  let snap = true;
  let bumpAt = 0;
  let clock = 0;
  const player = { x: 0, row: 0, face: "f" as MintDir };
  let hop: Hop | null = null;
  let intent: MintDir | null = null;
  const pressed: string[] = [];
  let ac: AudioContext | null = null;

  const desired = new THREE.Vector3();
  const look = new THREE.Vector3();

  function ground(row: number) {
    if (row <= 0) return 0.16;
    const lane = lanes.get(row);
    return lane?.kind === "safe" ? 0.12 : 0.08;
  }

  function yaw(dir: MintDir) {
    if (dir === "f") return Math.PI;
    if (dir === "b") return 0;
    if (dir === "l") return -Math.PI / 2;
    return Math.PI / 2;
  }

  function bankScore() {
    return best + mints * MINT_WORTH;
  }

  function emit() {
    onHud({ phase, row: best, mints, bank: bankScore(), ending });
  }

  function blip(freq: number, dur: number, type: OscillatorType, gain: number) {
    if (!ac) return;
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    amp.gain.setValueAtTime(gain, ac.currentTime);
    amp.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
    osc.connect(amp);
    amp.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + dur);
  }

  function buildView(row: number, lane: Lane): RowView {
    const group = new THREE.Group();
    group.position.z = -row;
    if (row <= 0) {
      const curb = new THREE.Mesh(box(14, 0.16, 1), ink);
      curb.position.y = 0.08;
      group.add(curb);
      const lip = new THREE.Mesh(box(14, 0.04, 0.08), volt);
      lip.position.set(0, 0.18, -0.42);
      group.add(lip);
    } else if (lane.kind === "safe") {
      const slab = new THREE.Mesh(box(14, 0.12, 1), ink);
      slab.position.y = 0.06;
      group.add(slab);
      const lip = new THREE.Mesh(box(14, 0.03, 0.06), volt);
      lip.position.set(0, 0.135, 0.44);
      group.add(lip);
    } else {
      const slab = new THREE.Mesh(box(14, 0.08, 1), asphalt);
      slab.position.y = 0.04;
      group.add(slab);
      for (const x of [-4.5, -1.5, 1.5, 4.5]) {
        const dash = new THREE.Mesh(box(0.72, 0.03, 0.07), volt);
        dash.position.set(x, 0.1, 0);
        group.add(dash);
      }
      for (const z of [-0.42, 0.42]) {
        const edge = new THREE.Mesh(box(14, 0.025, 0.05), volt);
        edge.position.set(0, 0.1, z);
        group.add(edge);
      }
    }
    addSideBuilding(group, row, 1);
    addSideBuilding(group, row, -1);
    for (const x of lane.blocks) {
      const tree = new THREE.Group();
      tree.name = "mint-tree";
      tree.position.set(x, ground(row), 0);
      tree.rotation.y = ((hash(row * 17 + Math.round((x + 8) * 10)) % 360) * Math.PI) / 180;
      sprout(tree);
      group.add(tree);
    }
    let coin: THREE.Object3D | null = null;
    if (lane.mint !== null) {
      const size = 0.25;
      coin = new THREE.Mesh(box(size, size, size), token);
      coin.position.set(lane.mint, ground(row) + size / 2 + 0.02, 0);
      coin.rotation.set(0.4, 0.2, 0.5);
      group.add(coin);
    }
    scene.add(group);
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      let decor = false;
      let parent: THREE.Object3D | null = mesh;
      while (parent) {
        if (parent.name === "mint-bldg") {
          decor = true;
          break;
        }
        parent = parent.parent;
      }
      // Buildings only receive. Traffic and trees cast, so the shadow pass stays small.
      const params = (mesh.geometry as THREE.BoxGeometry).parameters;
      mesh.castShadow = !decor && !params;
    });
    return { group, coin };
  }

  function makeLane(row: number): Lane {
    if (row <= 0) return { kind: "safe", dir: 1, speed: 0, vehs: [], blocks: [], mint: null };
    const gap = row < 10 ? 3 : row < 28 ? 4 : 5;
    if ((row - 1) % gap === gap - 1) {
      const blocks: number[] = [];
      const h = hash(row);
      const a = (h % 4) + 1;
      const side = h % 2 === 0 ? 1 : -1;
      if (row > 2) blocks.push(side * a);
      if (row > 14 && (h >> 3) % 2 === 0) {
        const b = -side * (((h >> 4) % 3) + 2);
        if (!blocks.includes(b)) blocks.push(b);
      }
      let mintX = ((h >> 16) % 9) - 4;
      if (blocks.includes(mintX)) mintX = blocks.includes(0) ? 2 : 0;
      return { kind: "safe", dir: 1, speed: 0, vehs: [], blocks, mint: mintX };
    }
    const dir: 1 | -1 = row % 2 === 0 ? 1 : -1;
    const speed = row < 6 ? 2.15 + row * 0.08 : 2.7 + Math.min(6.2, (row - 6) * 0.12);
    const count = row < 12 ? 2 : 3;
    const vehs: Veh[] = [];
    const lane: Lane = { kind: "road", dir, speed, vehs, blocks: [], mint: null };
    for (let i = 0; i < count; i++) {
      const kind: VehKind = row % 6 === 0 && i === 0 ? "truck" : (row + i) % 4 === 0 ? "van" : "car";
      const built = vehicle(kind);
      built.group.rotation.y = dir === 1 ? 0 : Math.PI;
      const gap = 24 / count;
      let x = -12 + gap * (i + 0.5);
      if (row < 5 && Math.abs(x) < 2.6) x += x < 0 ? -2.4 : 2.4;
      built.group.position.set(x, 0.08, 0);
      lane.vehs.push({ x, len: built.len, kind, mesh: built.group });
    }
    return lane;
  }

  function ensure(upTo: number) {
    while (top < upTo) {
      top += 1;
      const lane = makeLane(top);
      lanes.set(top, lane);
      const view = buildView(top, lane);
      views.set(top, view);
      for (const veh of lane.vehs) view.group.add(veh.mesh);
    }
  }

  function wipe() {
    for (const view of views.values()) scene.remove(view.group);
    views.clear();
    lanes.clear();
    top = -1;
  }

  function cull() {
    for (const [row, view] of views) {
      if (row < player.row - 8) {
        scene.remove(view.group);
        views.delete(row);
        lanes.delete(row);
      }
    }
  }

  function overlap(row: number, x: number) {
    const lane = lanes.get(row);
    if (!lane || lane.kind !== "road") return false;
    for (const veh of lane.vehs) {
      if (Math.abs(veh.x - x) < veh.len * 0.5 + 0.34) return true;
    }
    return false;
  }

  function dirFrom(code: string): MintDir | null {
    if (code === "KeyA" || code === "ArrowLeft") return "l";
    if (code === "KeyD" || code === "ArrowRight") return "r";
    if (code === "KeyW" || code === "ArrowUp") return "f";
    return code === "KeyS" || code === "ArrowDown" ? "b" : null;
  }

  function takeDir(): MintDir | null {
    if (intent) {
      const next = intent;
      intent = null;
      return next;
    }
    for (let i = pressed.length - 1; i >= 0; i--) {
      const next = dirFrom(pressed[i] ?? "");
      if (next) return next;
    }
    return null;
  }

  function bump() {
    if (clock - bumpAt < 0.16) return;
    bumpAt = clock;
    shake = Math.max(shake, 0.18);
    blip(140, 0.04, "square", 0.02);
  }

  function begin(dir: MintDir) {
    let nx = player.x;
    let nr = player.row;
    if (dir === "f") nr += 1;
    else if (dir === "b") nr -= 1;
    else if (dir === "l") nx -= 1;
    else nx += 1;
    if (nx < -5 || nx > 5 || nr < 0) {
      bump();
      return;
    }
    ensure(nr + 16);
    const lane = lanes.get(nr);
    if (!lane || lane.blocks.includes(nx)) {
      bump();
      return;
    }
    hop = { fx: player.x, fr: player.row, tx: nx, tr: nr, t: 0, dir };
    player.face = dir;
    blip(dir === "f" ? 540 : 420, 0.045, "square", 0.025);
  }

  function land() {
    if (!hop) return;
    player.x = hop.tx;
    player.row = hop.tr;
    player.face = hop.dir;
    hop = null;
    if (player.row > best) best = player.row;
    const lane = lanes.get(player.row);
    if (lane && lane.mint === player.x) {
      lane.mint = null;
      mints += 1;
      const view = views.get(player.row);
      if (view?.coin) view.coin.visible = false;
      blip(920, 0.09, "triangle", 0.04);
    }
    ensure(player.row + 18);
    cull();
    emit();
  }

  function die() {
    if (phase !== "run") return;
    ending = "clip";
    phase = "dead";
    hop = null;
    shake = 1;
    emit();
    blip(72, 0.28, "sawtooth", 0.05);
  }

  function moveTraffic(dt: number) {
    for (const lane of lanes.values()) {
      if (lane.kind !== "road") continue;
      const stepX = lane.dir * lane.speed * dt;
      for (const veh of lane.vehs) {
        veh.x += stepX;
        if (veh.x > 12) veh.x = -12;
        if (veh.x < -12) veh.x = 12;
        veh.mesh.position.x = veh.x;
      }
    }
  }

  function step(dt: number) {
    clock += dt;
    moveTraffic(dt);
    if (phase !== "run") return;
    if (!hop) {
      const dir = takeDir();
      if (dir) begin(dir);
    }
    if (hop) {
      hop.t += dt;
      const u = Math.min(1, hop.t / HOP);
      const e = u * u * (3 - 2 * u);
      const x = hop.fx + (hop.tx - hop.fx) * e;
      if (phase === "run" && u < 0.78 && overlap(hop.fr, x)) die();
      if (phase === "run" && hop && u >= 0.32 && overlap(hop.tr, x)) die();
      if (phase === "run" && hop && hop.t >= HOP) land();
    } else if (overlap(player.row, player.x)) die();
  }

  function pose(dt: number) {
    let px = player.x;
    let rowF = player.row;
    let py = ground(player.row);
    let faceDir = player.face;
    if (hop && phase === "run") {
      const u = Math.min(1, hop.t / HOP);
      const e = u * u * (3 - 2 * u);
      px = hop.fx + (hop.tx - hop.fx) * e;
      rowF = hop.fr + (hop.tr - hop.fr) * e;
      py = ground(hop.fr) + (ground(hop.tr) - ground(hop.fr)) * e + Math.sin(u * Math.PI) * 0.58;
      faceDir = hop.dir;
      droid.scale.set(1, 1, 1);
      if (frogMixer && frogJump) {
        // Stretch pose sits at 0.16s of the 0.6s clip. Hold that on the top of the arc.
        const peak = Math.min(0.16, frogJump.duration * 0.27);
        const clipTime = u <= 0.5 ? (u / 0.5) * peak : peak + ((u - 0.5) / 0.5) * (frogJump.duration - peak);
        frogMixer.setTime(clipTime);
      }
    } else if (phase === "dead" && ending === "clip") {
      droid.scale.set(1.25, 0.16, 1.25);
      py = 0.05;
      frogMixer?.setTime(0);
    } else {
      const bob = phase === "run" ? Math.sin(clock * 6) * 0.02 : 0;
      droid.scale.set(1, 1, 1);
      py += bob;
      frogMixer?.setTime(0);
    }
    const pz = -rowF;
    droid.position.set(px, py, pz);
    droid.rotation.y = yaw(faceDir);
    for (const view of views.values()) {
      if (view.coin?.visible) view.coin.rotation.y += dt * 2.2;
    }
    desired.set(px, 7.2, pz + 5.6);
    if (shake > 0) {
      shake = Math.max(0, shake - dt);
      desired.x += Math.sin(clock * 46) * shake * 0.28;
      desired.y += Math.cos(clock * 37) * shake * 0.12;
    }
    look.set(px, 0.35, pz - 2.4);
    if (snap) {
      camera.position.copy(desired);
      snap = false;
    } else {
      camera.position.lerp(desired, 1 - Math.exp(-8 * dt));
    }
    camera.lookAt(look);
    sun.position.set(px + 5.5, 12, pz + 4.5);
    sun.target.position.set(px, 0.2, pz - 1.2);
  }

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w < 700 ? 1.25 : 1.6));
    renderer.setSize(w, h, false);
    const map = w < 700 ? 512 : 1024;
    if (sun.shadow.mapSize.x !== map) {
      sun.shadow.mapSize.set(map, map);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
  }

  function hold(code: string) {
    const at = pressed.indexOf(code);
    if (at >= 0) pressed.splice(at, 1);
    pressed.push(code);
    const dir = dirFrom(code);
    if (dir) intent = dir;
  }

  function release(code: string) {
    const at = pressed.indexOf(code);
    if (at >= 0) pressed.splice(at, 1);
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (!dirFrom(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    hold(e.code);
  };
  const onKeyUp = (e: KeyboardEvent) => release(e.code);
  const onBlur = () => {
    pressed.length = 0;
  };
  let touchX = 0;
  let touchY = 0;
  const onTouchStart = (e: TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t) return;
    touchX = t.clientX;
    touchY = t.clientY;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t || phase !== "run") return;
    const dx = t.clientX - touchX;
    const dy = t.clientY - touchY;
    if (Math.hypot(dx, dy) < 22) {
      intent = "f";
      return;
    }
    intent = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "r" : "l") : dy > 0 ? "b" : "f";
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  canvas.addEventListener("touchstart", onTouchStart, { passive: true });
  canvas.addEventListener("touchend", onTouchEnd, { passive: true });
  const observer = new ResizeObserver(() => resize());
  observer.observe(canvas);

  ensure(16);
  resize();
  emit();

  let acc = 0;
  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    let frame = (now - last) / 1000;
    last = now;
    if (frame > 0.25) frame = 0.25;
    acc += frame;
    let guard = 0;
    while (acc >= 1 / 60 && guard < 6) {
      step(1 / 60);
      acc -= 1 / 60;
      guard += 1;
    }
    if (guard >= 6) acc = 0;
    pose(frame);
    renderer.render(scene, camera);
  });

  window.__controlsTest = {
    getYaw: () => droid.rotation.y,
    getSpeed: () => (phase === "run" ? (hop || player.row > 0 ? 1 : 0.2) : 0),
    getX: () => player.x,
    getRow: () => player.row,
    setKeys: (codes) => {
      pressed.length = 0;
      intent = null;
      for (const code of codes) hold(code);
    },
    setSteer: () => undefined,
  };

  return {
    start() {
      wipe();
      player.x = 0;
      player.row = 0;
      player.face = "f";
      hop = null;
      best = 0;
      mints = 0;
      ending = "clip";
      shake = 0;
      phase = "run";
      snap = true;
      intent = null;
      ensure(18);
      emit();
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx && !ac) ac = new Ctx();
      if (ac?.state === "suspended") void ac.resume();
    },
    bank() {
      if (phase !== "run") return;
      ending = "bank";
      phase = "dead";
      hop = null;
      emit();
      blip(680, 0.12, "triangle", 0.04);
    },
    tap(dir) {
      intent = dir;
    },
    holdDir(dir: MintDir) {
      hold(dir === "f" ? "KeyW" : dir === "b" ? "KeyS" : dir === "l" ? "KeyA" : "KeyD");
    },
    releaseDir(dir: MintDir) {
      release(dir === "f" ? "KeyW" : dir === "b" ? "KeyS" : dir === "l" ? "KeyA" : "KeyD");
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      canvas.removeEventListener("touchstart", onTouchStart);
      canvas.removeEventListener("touchend", onTouchEnd);
      if (window.__controlsTest?.getX) delete window.__controlsTest;
      wipe();
      scene.remove(droid);
      droid.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) mesh.geometry?.dispose();
      });
      renderer.dispose();
      markTex.dispose();
      for (const geo of geos.values()) geo.dispose();
      for (const mat of [ink, asphalt, volt, token, face, treeMat, vehMat, bldgMat, frogMat]) mat.dispose();
      treeGeo?.dispose();
      for (const geo of Object.values(vehGeo)) geo?.dispose();
      for (const asset of bldgAssets.values()) {
        asset.body.dispose();
        for (const sign of asset.signs) {
          sign.geo.dispose();
          sign.mat.map?.dispose();
          sign.mat.dispose();
        }
      }
      ac?.close().catch(() => undefined);
    },
  };
}
