import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { G, RNG, clamp, damp, lerp, angDiff, PALETTE, BOT_NAMES } from './util.js';
import { initInput, pollInput, InputState, Settings, pointerLocked, releasePointer, embedded } from './input.js';
import { Audio } from './audio.js';
import { Effects, makeSky, makeDecor, animateDecor, stripeTex, tileTex, neonMat, makeSlime } from './fx.js';
import { Char, HATS, PATTERNS, SPECIALS } from './character.js';
import { loadAssets, model, kitMat } from './assets.js';
import { connectNet, MAX_PLAYERS } from './net.js';
import { buildLevel, ROUND_INFO, TEAM_COLORS } from './levels.js';
import { updateBot, resetBrain } from './ai.js';
import { World } from './physics.js';

const $ = (id) => document.getElementById(id);
const show = (id, v = true) => { $(id).hidden = !v; };

// ---------------- persistent profile ----------------
const Profile = {
  name: 'You', color: '#00e5ff', pattern: 'plain', accent: '#ffffff', hat: 'disc',
  crowns: 0, shows: 0, best: 0, players: 20, quality: 'auto', difficulty: 'normal', special: 'slam', look: 2,
  load() { try { Object.assign(this, JSON.parse(localStorage.getItem('dumpguys.profile') || '{}')); } catch (e) {} },
  save() { try { const { load, save, ...d } = this; localStorage.setItem('dumpguys.profile', JSON.stringify(d)); } catch (e) {} },
};
Profile.load(); Settings.load();
if (!HATS.includes(Profile.hat)) Profile.hat = 'disc';
if (!SPECIALS[Profile.special]) Profile.special = 'slam';
// first run of the rebuilt game: move saved profiles off the old neon defaults
if (Profile.look !== 2) { Profile.look = 2; if (Profile.color === '#00e5ff') Profile.color = '#38e8ff'; Profile.save(); }

// ---------------- renderer ----------------
const canvas = $('gl');
const isTouch = matchMedia('(pointer: coarse)').matches;
let quality = Profile.quality === 'auto' ? (isTouch ? 'low' : 'high') : Profile.quality;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
G.renderer = renderer;

const scene = new THREE.Scene();
G.scene = scene;
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2000);
G.camera = camera;
scene.fog = new THREE.Fog('#0a1030', 150, 620);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

// Soft studio-in-space lighting: cool sky fill, a warm key light with shadows, and a coloured rim from behind.
const hemi = new THREE.HemisphereLight('#a9bcff', '#1c1238', 0.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff3dc', 1.7);
sun.castShadow = true;
sun.shadow.camera.left = -38; sun.shadow.camera.right = 38; sun.shadow.camera.top = 38; sun.shadow.camera.bottom = -38;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 160;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun); scene.add(sun.target);
const fill = new THREE.DirectionalLight('#38e8ff', 0.55); scene.add(fill); scene.add(fill.target);
let sky = makeSky(scene);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.38, 0.5, 0.9);
composer.addPass(bloom);
// Final "lens" pass: speed blur, a colour-split kick on big hits, flash, vignette and a touch of grain.
const lens = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, punch: { value: 0 }, blur: { value: 0 }, flash: { value: 0 }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float punch; uniform float blur; uniform float flash; uniform float time; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){ vec2 c = vUv - 0.5; float d = length(c);
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (blur > 0.02) { vec3 acc = col; for (int i = 1; i < 6; i++) { float s = 1.0 - blur * 0.03 * float(i) * d * 2.0; acc += texture2D(tDiffuse, 0.5 + c * s).rgb; } col = mix(col, acc / 6.0, smoothstep(0.08, 0.5, d)); }
      float ca = (0.0012 + punch * 0.014) * d;
      col.r = mix(col.r, texture2D(tDiffuse, vUv + c * ca).r, 0.85);
      col.b = mix(col.b, texture2D(tDiffuse, vUv - c * ca).b, 0.85);
      float l = dot(col, vec3(0.299, 0.587, 0.114)); col = mix(vec3(l), col, 1.1);
      col *= 1.0 - smoothstep(0.42, 0.95, d) * 0.42;
      col += flash * vec3(1.0, 0.98, 0.9);
      col += (hash(vUv * 900.0 + time) - 0.5) * 0.018;
      gl_FragColor = vec4(col, 1.0); }`,
});
composer.addPass(lens);
composer.addPass(new OutputPass());

function applyQuality() {
  const dpr = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.25);
  renderer.setPixelRatio(dpr);
  composer.setPixelRatio && composer.setPixelRatio(dpr);
  const sz = quality === 'high' ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== sz) { sun.shadow.mapSize.set(sz, sz); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  bloom.enabled = quality === 'high'; lens.enabled = quality === 'high';
  renderer.shadowMap.type = quality === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  resize();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = w < h ? 75 : 62;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

const audio = new Audio();
G.audio = audio;
const fx = new Effects(scene);
G.fx = fx;
initInput(canvas, () => audio.unlock());
G.quality = quality;

// ---------------- characters ----------------
const HAT_ICONS = {};
function makePlayerChar() {
  return new Char({ name: Profile.name || 'You', color: Profile.color, pattern: Profile.pattern, accent: Profile.accent, hat: Profile.hat, special: Profile.special, isPlayer: true });
}
function makeBots(n, rng) {
  const names = rng.shuffle(BOT_NAMES.slice());
  const diff = { easy: [0.2, 0.55], normal: [0.4, 0.85], hard: [0.7, 1] }[Profile.difficulty] || [0.4, 0.85];
  const out = [];
  for (let i = 0; i < n; i++) {
    const color = rng.pick(PALETTE);
    let accent = rng.pick(PALETTE); if (accent === color) accent = '#ffffff';
    const c = new Char({ name: names[i % names.length], color, accent, pattern: rng.pick(PATTERNS), hat: rng.pick(HATS), special: rng.pick(Object.keys(SPECIALS)), skill: rng.range(diff[0], diff[1]) });
    c.isBot = true; c.netId = 'b' + i;
    out.push(c);
  }
  return out;
}

// ---------------- camera ----------------
const cam = { yaw: Math.PI, pitch: 0.32, dist: 8.5, target: new THREE.Vector3(), lastLook: 0, mode: 'follow', fly: null, orbit: 0 };
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
function updateCamera(dt, focus) {
  const I = InputState;
  if (cam.mode === 'follow' && focus) {
    if (Math.abs(I.lookX) + Math.abs(I.lookY) > 0.0001) cam.lastLook = 0; else cam.lastLook += dt;
    cam.yaw -= I.lookX; cam.pitch = clamp(cam.pitch + I.lookY, -0.3, 1.15);
    // gentle auto-follow for touch/gamepad when moving
    const sp = Math.hypot(focus.vel.x, focus.vel.z);
    if ((I.isTouch || I.usingPad) && cam.lastLook > 1.2 && sp > 3 && focus.state === 'normal') {
      const behind = focus.yaw + Math.PI;
      cam.yaw += angDiff(cam.yaw, behind) * Math.min(1, dt * 0.8);
    }
    _v.set(focus.pos.x, focus.pos.y + 1.5, focus.pos.z);
    cam.target.x = damp(cam.target.x, _v.x, 14, dt);
    cam.target.z = damp(cam.target.z, _v.z, 14, dt);
    cam.target.y = damp(cam.target.y, _v.y, focus.grounded ? 9 : 4, dt);
    if (cam.target.distanceTo(_v) > 12) cam.target.copy(_v);
    const cp = Math.cos(cam.pitch), sp2 = Math.sin(cam.pitch);
    _v2.set(Math.sin(cam.yaw) * cp, sp2, Math.cos(cam.yaw) * cp);
    let dist = cam.dist;
    // camera collision
    if (G.world) {
      const hit = G.world.ray(cam.target, _v2, dist + 0.4, (c) => c.kind !== 'hazard' && !(c.data && (c.data.tile || c.data.door)) && c.enabled);
      if (hit) dist = Math.max(1.6, hit.t - 0.4);
    }
    camera.position.copy(cam.target).addScaledVector(_v2, dist);
    camera.lookAt(cam.target.x, cam.target.y + 0.2, cam.target.z);
  } else if (cam.mode === 'fly' && cam.fly) {
    const f = cam.fly;
    f.t += dt / f.dur;
    const t = Math.min(1, f.t);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    f.curve.getPoint(e, camera.position);
    f.look.getPoint(e, _v);
    camera.lookAt(_v);
  } else if (cam.mode === 'orbit') {
    cam.orbit += dt * 0.25;
    const c = cam.orbitCenter || _v3.set(0, 1, 0);
    camera.position.set(c.x + Math.sin(cam.orbit) * cam.orbitR, c.y + cam.orbitH, c.z + Math.cos(cam.orbit) * cam.orbitR);
    camera.lookAt(c.x, c.y + (cam.orbitLookY || 0), c.z);
  }
  // shake
  if (fx.shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * fx.shake * 0.5;
    camera.position.y += (Math.random() - 0.5) * fx.shake * 0.5;
    camera.position.z += (Math.random() - 0.5) * fx.shake * 0.5;
  }
  // keep sun shadows around the action
  const sc = focus ? focus.pos : cam.target;
  sun.position.set(sc.x + 30, sc.y + 60, sc.z + 18);
  sun.target.position.set(sc.x, sc.y, sc.z);
  fill.position.set(sc.x - 26, sc.y + 14, sc.z - 30); fill.target.position.set(sc.x, sc.y, sc.z);
  sky.position.copy(camera.position);
}

// ---------------- show state ----------------
const S = {
  phase: 'loading', // menu | intro | countdown | play | roundEnd | results | victory
  chars: [], alive: [], player: null, rng: new RNG(),
  roundIdx: 0, history: [], level: null, phaseT: 0, spectate: null, playerOut: false,
  lobby: null,
};
G.S = S;

// ---------------- lobby (menu backdrop) ----------------
function buildLobby() {
  clearLevel();
  const g = new THREE.Group();
  scene.add(g);
  const world = new World();
  G.world = world;
  const podium = new THREE.Group(); podium.add(model('Podium', { receive: true, rim: 0.4, scale: [0.55, 1, 0.55] }));
  podium.position.y = -0.6; g.add(podium);
  world.addCyl(podium, 1.76, 1.2);
  const top = neonMat(tileTex('#38e8ff', '#38e8ff'), 9, 9);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, 1, 64), [neonMat(stripeTex('#38e8ff', '#ffffff', 12), 8, 1), top, top]);
  const voidGrid = makeSlime(1400, '#38e8ff'); voidGrid.position.y = -14; g.add(voidGrid); S.voidGrid = voidGrid;
  base.position.y = -1.7; base.receiveShadow = true; g.add(base);
  world.addCyl(base, 18, 1);
  const decor = new THREE.Group(); g.add(decor);
  makeDecor(decor, new RNG(7), new THREE.Vector3(), 80);
  const p = makePlayerChar();
  p.place3(new THREE.Vector3(0, 0, 0), 0);
  g.add(p.root);
  const extras = makeBots(6, new RNG(11));
  extras.forEach((b, i) => {
    const a = -0.9 + i * 0.36 + (i > 2 ? 0.5 : 0);
    b.place3(new THREE.Vector3(Math.sin(a) * 7 - 2, -1.2, -Math.cos(a) * 4 - 6), 0.3 - a * 0.3);
    b.tag.visible = false; b.idle = true;
    g.add(b.root);
  });
  S.lobby = { g, p, extras, decor };
  G.chars = [p, ...extras];
  G.hidePlayerTag = true;
  cam.mode = 'orbit'; cam.orbitCenter = new THREE.Vector3(-2.3, 0.6, 0); cam.orbitR = 7.5; cam.orbitH = 1.6; cam.orbit = -0.45; cam.orbitLookY = 0.3;
}
function rebuildLobbyPlayer() {
  if (!S.lobby) return;
  const L = S.lobby;
  L.g.remove(L.p.root); L.p.removeTrail();
  L.p = makePlayerChar();
  L.p.place3(new THREE.Vector3(0, 0, 0), 0);
  L.g.add(L.p.root);
  G.chars[0] = L.p;
  L.p.squashV = 6;
}
function clearLevel() {
  if (S.level) { S.level.dispose(); S.level = null; G.level = null; }
  if (S.lobby) { scene.remove(S.lobby.g); S.lobby = null; }
  for (const c of S.chars) { if (c.root.parent) c.root.parent.remove(c.root); c.removeTrail(); }
  for (const c of G.chars || []) c.removeTrail && c.removeTrail();
  S.voidGrid = null;
  fx.clear();
}

// ---------------- show flow ----------------
function newShow() {
  audio.unlock();
  clearLevel();
  const seed = (Math.random() * 1e9) | 0;
  S.rng = new RNG(seed);
  const total = Profile.players;
  const player = makePlayerChar();
  const bots = makeBots(total - 1, S.rng);
  S.chars = [player, ...bots];
  S.alive = S.chars.slice();
  S.player = player;
  G.player = player;
  S.roundIdx = 0; S.history = []; S.playerOut = false; S.spectate = null; S.reported = false; S.runId = Date.now();
  G.hidePlayerTag = false;
  Profile.shows++; Profile.save();
  show('menu', false);
  if (urlRound && ROUND_INFO[urlRound]) S._force = urlRound;
  if (urlSegs) G.forceSegs = urlSegs.split(',');
  startRound();
}

function paramFor(type, n) {
  if (type === 'race' || type === 'dizzy' || type === 'skyway') return Math.max(2, Math.round(n * 0.7));
  if (type === 'survival' || type === 'storm') return Math.max(1, Math.round(n * 0.3));
  if (type === 'hunt' || type === 'keys') return Math.max(2, Math.round(n * 0.62));
  if (type === 'logic') return Math.max(1, Math.round(n * 0.35));
  return undefined;
}
function planRound() {
  const n = S.alive.length;
  const last = S.history[S.history.length - 1];
  if (S._force) { const type = S._force; S._force = null; return { type, param: paramFor(type, n) }; }
  const RACES = ['race', 'dizzy', 'skyway'];
  if (S.roundIdx === 0) { const type = S.rng.pick(RACES); return { type, param: paramFor(type, n) }; }
  if (n <= 7) return { type: S.rng.chance(0.4) ? 'climb' : 'final' };
  const opts = ['survival', 'storm', 'hunt', 'keys', 'logic', ...RACES];
  if (n >= 8 && !G.net) opts.push('team', 'team');   // Ball Brawl is solo-only for now: its shared ball needs its own sync
  const races = S.history.filter((h) => RACES.includes(h)).length;
  const pool = opts.filter((o) => !S.history.includes(o) || (o === 'team' && o !== last)).filter((o) => !(RACES.includes(o) && races > 1));
  if (!pool.length) pool.push(...opts.filter((o) => o !== last));
  const type = S.rng.pick(pool);
  return { type, param: paramFor(type, n) };
}

function startRound() {
  if (G.net) { if (G.net.host) hostPlanRound(); return; }
  beginRound(planRound(), S.rng.int(1, 1e9));
}
function beginRound(plan, seed) {
  clearLevel();
  S.history.push(plan.type);
  for (const c of S.alive) { c.reset(); resetBrain(c); c.celebrate = false; c.crown.visible = false; c.setTail(false); c.setTeam(-1); }
  const L = buildLevel(plan.type, seed, S.alive, plan.param);
  S.level = L; G.level = L; G.world = L.world; G.chars = S.alive;
  for (const c of S.alive) scene.add(c.root);
  L.placeSpawns();
  if (L.start && plan.type === 'hunt') L.start();
  // theme lighting
  scene.remove(sky); sky = makeSky(scene, L.theme.sky[0], L.theme.sky[1], L.theme.glow);
  fill.color.set(L.theme.glow);
  scene.fog.color.set(L.theme.fog);
  S.phase = 'intro'; S.phaseT = 0;
  G.roundActive = false;
  S.ff = false; S.ffTouched = false; S.doneT = 0; S.ffRate = 6;
  // round card
  const info = ROUND_INFO[plan.type];
  $('cKind').textContent = info.kind;
  $('cTitle').textContent = info.title;
  $('cDesc').textContent = info.desc;
  $('cRound').textContent = info.kind === 'FINAL' ? 'FINAL ROUND' : `ROUND ${S.roundIdx + 1} · ${S.alive.length} PLAYERS`;
  show('card'); show('hud', false); show('results', false); show('banner', false);
  $('cTitle').parentElement.style.animation = 'none'; void $('cTitle').offsetWidth; $('cTitle').parentElement.style.animation = '';
  audio.startMusic(info.music);
  audio.play('reveal');
  // flyover
  const pts = L.flyPath.length ? L.flyPath : [new THREE.Vector3(0, 20, 30), new THREE.Vector3(0, 10, -10)];
  const focus = S.player.out ? S.alive[0] : S.player;
  const endPos = focus.pos.clone().add(new THREE.Vector3(0, 3.5, -8.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), focus.yaw));
  const curve = new THREE.CatmullRomCurve3([...pts, endPos]);
  const lookPts = (L.flyLook && L.flyLook.length ? L.flyLook : pts.map(() => new THREE.Vector3())).concat([focus.pos.clone().add(new THREE.Vector3(0, 1.5, 0))]);
  cam.mode = 'fly'; cam.fly = { t: 0, dur: 4.6, curve, look: new THREE.CatmullRomCurve3(lookPts) };
  cam.yaw = focus.yaw + Math.PI; cam.pitch = 0.3;
  cam.target.copy(focus.pos).add(new THREE.Vector3(0, 1.5, 0));
  $('feed').innerHTML = '';
  setHint(InputState.isTouch ? '' : 'Click the game to aim with the mouse · Press P to pause');
}

function beginCountdown() {
  S.phase = 'countdown'; S.phaseT = 0;
  show('card', false);
  cam.mode = 'follow';
  let n = 3;
  const tick = () => {
    if (S.phase !== 'countdown') return;
    const el = $('count');
    el.hidden = false;
    el.innerHTML = n > 0 ? `<span>${n}</span>` : '<span class="go">GO!</span>';
    audio.play(n > 0 ? 'count' : 'go');
    if (n === 0) { startPlay(); setTimeout(() => { if (S.phase === 'play') show('count', false); }, 800); return; }
    n--; setTimeout(tick, 800);
  };
  tick();
}
function startPlay() {
  S.phase = 'play'; S.phaseT = 0;
  G.roundActive = true;
  S.level.start();
  S.level.elapsed = 0;
  show('hud');
  const info = S.level.info;
  $('hKind').textContent = info.kind; $('hName').textContent = info.title;
}

function endRound(netQ) {
  if (G.net && !G.net.host && !netQ) return;   // online: wait for the host's result
  S.phase = 'roundEnd'; S.phaseT = 0; S.ff = false;
  G.roundActive = false;
  audio.play('whistle');
  const L = S.level;
  let q = netQ ? new Set(netQ.map((id) => G.net.char(id)).filter(Boolean)) : L.results();
  if (q.size === 0) {
    const best = L.chars.filter((c) => !c.out).sort((a, b) => b.progress - a.progress)[0] || L.chars.slice().sort((a, b) => b.progress - a.progress)[0];
    if (best) q = new Set([best]);
  }
  S.lastQualified = q;
  if (G.net && G.net.host && !netQ) G.net.publish('result', { idx: S.roundIdx, q: [...q].map((c) => c.netId) });
  const pq = q.has(S.player);
  if (!S.playerOut) {
    if (pq) { if (L.type !== 'race' && L.type !== 'final' && !S.player.finished) { banner('QUALIFIED!', 'q'); audio.play('qualify'); } }
    else if (!S.player.out || L.type === 'race') { banner('ELIMINATED', 'e', 'Better luck next show'); audio.play('elim'); }
  }
  if (L.type === 'final' || q.size <= 1) {
    setTimeout(() => victory([...q][0]), 2200);
    return;
  }
  setTimeout(showResults, 2400);
}

function showResults() {
  S.phase = 'results';
  show('banner', false); show('hud', false);
  const L = S.level;
  const q = S.lastQualified;
  const grid = $('rGrid');
  grid.innerHTML = '';
  const list = S.alive.slice().sort((a, b) => (q.has(b) - q.has(a)) || (b.isPlayer - a.isPlayer));
  list.forEach((c, i) => {
    const d = document.createElement('div');
    d.className = 'pl ' + (q.has(c) ? 'q' : 'e') + (c.isPlayer ? ' me' : '');
    d.style.animationDelay = i * 0.03 + 's';
    d.innerHTML = `<span class="dot" style="background:${c.color}"></span><span class="nm"></span>`;
    d.querySelector('.nm').textContent = c.name;
    grid.appendChild(d);
  });
  $('rTitle').textContent = `${L.info.title}`;
  $('rSub').textContent = `${q.size} OF ${S.alive.length} ADVANCE`;
  const acts = $('rActions');
  acts.innerHTML = '';
  const playerIn = q.has(S.player) && !S.playerOut;
  const next = document.createElement('button');
  const waitHost = G.net && !G.net.host;
  next.className = 'btn primary'; next.textContent = waitHost ? 'Waiting for the host…' : playerIn ? 'Next round ▸' : 'Keep watching ▸';
  next.disabled = !!waitHost;
  next.onclick = () => { audio.play('ui'); advance(); };
  acts.appendChild(next);
  if (G.net && G.net.host) { const idx = S.roundIdx; setTimeout(() => { if (G.net && S.phase === 'results' && S.roundIdx === idx) advance(); }, 15000); }
  if (!playerIn) {
    const quit = document.createElement('button');
    quit.className = 'btn alt'; quit.textContent = 'New show';
    quit.onclick = () => { audio.play('ui'); newShow(); };
    if (!G.net) acts.appendChild(quit);
    const m = document.createElement('button');
    m.className = 'btn alt'; m.textContent = 'Menu';
    m.onclick = () => { audio.play('ui'); toMenu(); };
    acts.appendChild(m);
  }
  show('results');
  releasePointer();
  S.resultsAuto = playerIn ? 0 : 0;
}
// Tell the host page (e.g. the Rarible Droid) how this show went. Sent once per show:
// when the player is knocked out, or when the show ends with them still in.
// Same-origin hosts get it on location.origin; cross-origin hosts can listen for channel 'dump-guys-run-end'.
function reportResult(crowned, place, winner) {
  S.reported = true;
  const roundsPlayed = S.roundIdx + 1;
  // an online show counts as multiplayer only if at least two people started it
  const online = !!G.net && S.humansAtStart >= 2;
  const points = crowned ? (online ? 1000 : 100) : Math.min(60, roundsPlayed * 10 + Math.max(0, 20 - place));
  const msg = { channel: 'dump-guys-run-end', source: 'dump-guys', type: 'show-result', run: S.runId, crowned, place, rounds: roundsPlayed, players: S.chars.length, winner: winner ? winner.name : null, points, online };
  try {
    if (window.parent !== window) {
      let sameOrigin = false;
      try { sameOrigin = window.parent.location.origin === location.origin; } catch (e) {}
      window.parent.postMessage(msg, sameOrigin ? location.origin : '*');
    }
  } catch (e) {}
}
function advance() {
  const q = S.lastQualified;
  for (const c of S.alive) if (!q.has(c)) { c.out = true; }
  if (!q.has(S.player) && !S.playerOut) { S.playerOut = true; if (!S.reported) reportResult(false, S.alive.length, null); }
  S.alive = S.alive.filter((c) => q.has(c));
  for (const c of S.alive) c.out = false;
  S.roundIdx++;
  show('results', false);
  if (S.alive.length <= 1) { victory(S.alive[0]); return; }
  startRound();
}

function victory(winner) {
  S.phase = 'victory';
  show('hud', false); show('results', false); show('count', false);
  G.roundActive = false;
  clearLevel();
  // ceremony stage
  const g = new THREE.Group(); scene.add(g);
  const world = new World(); G.world = world;
  const stage = new THREE.Group(); stage.add(model('Podium', { receive: true, rim: 0.5, glow: '#fbf000', scale: [1.25, 1.33, 1.25] }));
  const vg = makeSlime(1400, '#fbf000'); vg.position.y = -14; g.add(vg); S.voidGrid = vg;
  stage.position.y = -0.8; g.add(stage);
  world.addCyl(stage, 4, 1.6);
  const decor = new THREE.Group(); g.add(decor); makeDecor(decor, new RNG(3), new THREE.Vector3(), 70);
  S.lobby = { g, decor, extras: [] };
  scene.remove(sky); sky = makeSky(scene, '#0a0616', '#3a2a14', '#ffc930');
  scene.fog.color.set('#140e22'); fill.color.set('#ffc930');
  if (winner) {
    winner.reset(); winner.out = false; winner.finished = true; winner.celebrate = true;
    winner.place3(new THREE.Vector3(0, 0, 0), 0);
    winner.crown.visible = true;
    g.add(winner.root);
    G.chars = [winner];
  }
  const won = winner && winner.isPlayer;
  cam.mode = 'orbit'; cam.orbitCenter = new THREE.Vector3(0, 0.8, 0); cam.orbitR = 6; cam.orbitH = 1.4; cam.orbit = 0; cam.orbitLookY = 0.3;
  audio.startMusic('win');
  audio.play(won ? 'win' : 'elim');
  if (won) { Profile.crowns++; }
  const place = won ? 1 : S.alive.length + 1;
  Profile.best = Profile.best ? Math.min(Profile.best, place) : place;
  Profile.save();
  banner(won ? 'CROWNED!' : `${winner ? winner.name.toUpperCase() : 'NOBODY'} WINS`, won ? 'w' : 'e', won ? 'You are the last Dump Guy standing' : 'They took the crown this time');
  S.fireworks = won ? 6 : 2.5;
  if (!S.reported) reportResult(won, won ? 1 : place, winner);
  setTimeout(() => {
    const acts = $('rActions'); acts.innerHTML = '';
    $('rTitle').textContent = won ? 'You won the show!' : 'Show over';
    $('rSub').textContent = `${S.chars.length} PLAYERS · ${S.history.length} ROUNDS`;
    const grid = $('rGrid'); grid.innerHTML = '';
    S.history.forEach((h, i) => { const d = document.createElement('div'); d.className = 'pl q'; d.textContent = `${i + 1}. ${ROUND_INFO[h].title}`; grid.appendChild(d); });
    const again = document.createElement('button'); again.className = 'btn primary'; again.textContent = G.net && !G.net.host ? 'Waiting for the host…' : 'Play again ▸'; again.disabled = !!(G.net && !G.net.host); again.onclick = () => { audio.play('ui'); if (G.net) hostNewShow(); else newShow(); };
    const menu = document.createElement('button'); menu.className = 'btn alt'; menu.textContent = 'Menu'; menu.onclick = () => { audio.play('ui'); toMenu(); };
    acts.append(again, menu);
    show('banner', false); show('results');
    releasePointer();
  }, 4200);
}

function toMenu() {
  clearInterval(S.roomsPoll);
  if (G.net) { const listed = S.roomCodeSent; S.phase = 'menu'; if (listed) announceRoom(true); G.net.leave(); G.net = null; S.net = null; }
  show('netwait', false);
  S.phase = 'menu';
  G.roundActive = false;
  show('hud', false); show('results', false); show('banner', false); show('card', false); show('count', false); show('pause', false);
  for (const c of S.chars) if (c.root.parent) c.root.parent.remove(c.root);
  S.chars = []; S.alive = [];
  buildLobby();
  scene.remove(sky); sky = makeSky(scene);
  scene.fog.color.set('#0a1030'); fill.color.set('#38e8ff');
  show('menu');
  $('sCrowns').textContent = Profile.crowns; $('sShows').textContent = Profile.shows; $('sBest').textContent = Profile.best ? '#' + Profile.best : '–';
  audio.startMusic('menu');
  setHint('');
  releasePointer();
}

// ---------------- online play (Playroom) ----------------
// On the Rarible Droid site the page around the game tells it who is playing (name and profile picture).
const Member = { name: '', avatar: '' };
const safePic = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]{4,300}$/.test(u) ? u : '');
window.addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || ev.source !== window.parent) return;
  const d = ev.data;
  if (d && d.channel === 'dump-guys-rooms') { if (S.phase === 'netwait' && !G.net) renderRooms(d.rooms, d.failed === true); return; }
  if (d && d.channel === 'dump-guys-room-listed') { S.roomListed = d.ok === true; return; }
  if (!d || d.channel !== 'dump-guys-member') return;
  Member.name = String(d.name || '').trim().slice(0, 14);
  Member.avatar = safePic(d.avatar);
  if (G.net && G.net.tr) G.net.tr.setMine('look', myLook(), true);
});
// ---- open rooms (listed by the Rarible Droid site; outside the site there is no list) ----
function toSite(msg) { try { if (window.parent !== window && window.parent.location.origin === location.origin) { window.parent.postMessage(msg, location.origin); return true; } } catch (e) {} return false; }
const askRooms = () => toSite({ channel: 'dump-guys-rooms-list' });
function renderRooms(rooms, failed) {
  const box = $('openRooms'), list = $('openList');
  if (failed) { S.roomsSig = 'failed'; box.hidden = false; list.textContent = ''; const d = document.createElement('div'); d.className = 'none'; d.textContent = 'The list of open rooms could not be loaded. You can still create a room or join with a code.'; list.appendChild(d); return; }
  const good = (Array.isArray(rooms) ? rooms : []).filter((r) => r && /^[A-Z0-9]{3,8}$/.test(String(r.code))).slice(0, 20);
  const sig = JSON.stringify(good.map((r) => [r.code, r.host, r.players]));
  if (!box.hidden && sig === S.roomsSig) return;   // unchanged: leave the buttons alone so a click is never lost
  S.roomsSig = sig; box.hidden = false; list.textContent = '';
  if (!good.length) { const d = document.createElement('div'); d.className = 'none'; d.textContent = 'No open rooms right now. Create one and others can join.'; list.appendChild(d); return; }
  for (const r of good) {
    const row = document.createElement('div'); row.className = 'room';
    const nm = document.createElement('b'); nm.textContent = String(r.host || 'Player').slice(0, 14) + "'s room";
    const n = document.createElement('span'); n.textContent = `${Math.max(1, r.players | 0)} / ${r.max | 0 || MAX_PLAYERS}`;
    const j = document.createElement('button'); j.className = 'btn small'; j.textContent = 'Join';
    j.onclick = () => { audio.play('ui'); playOnline({ code: String(r.code) }); };
    row.append(nm, n, j); list.appendChild(row);
  }
}
/** Host only: keep my room on the open list while it is waiting in the lobby, and take it off otherwise. */
function announceRoom(force) {
  const net = G.net;
  const open = !!net && net.host && S.phase === 'lobby' && S.roomOpen !== false;
  const code = net && net.tr ? String(net.tr.roomCode() || '').toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
  const key = open ? code + '|' + net.tr.ids().length : '';
  const now = performance.now();
  if (!force && key === S.roomKey && (!open || now - (S.roomAt || 0) < 12000)) return;
  if (!open && !S.roomKey && !force) return;
  S.roomKey = key; S.roomAt = now;
  if (open && code) toSite({ channel: 'dump-guys-room-set', code, players: net.tr.ids().length, open: true });
  else if (S.roomCodeSent || force) toSite({ channel: 'dump-guys-room-set', code: S.roomCodeSent || code || 'NONE', players: 1, open: false });
  S.roomCodeSent = open ? code : '';
}
function askMember() { try { if (window.parent !== window && window.parent.location.origin === location.origin) window.parent.postMessage({ channel: 'dump-guys-hello' }, location.origin); } catch (e) {} }
const myLook = () => ({ pic: Member.avatar, name: Member.name || Profile.name, color: Profile.color, accent: Profile.accent, pattern: Profile.pattern, hat: Profile.hat, special: Profile.special });
const netView = (which) => { for (const k of ['netChoose', 'netBusy', 'netLobby']) $(k).hidden = k !== which; };
/** Menu button: choose between making a room and joining one. */
function openOnline() {
  if (G.net) return;
  show('menu', false); netView('netChoose'); show('netwait'); S.phase = 'netwait';
  $('openRooms').hidden = true; S.roomsSig = null;
  askRooms();
  clearInterval(S.roomsPoll);
  S.roomsPoll = setInterval(() => { if (S.phase === 'netwait' && !G.net && !S.connecting) askRooms(); else if (S.phase !== 'netwait') clearInterval(S.roomsPoll); }, 5000);
}
async function playOnline(opts = {}) {
  if (G.net || S.connecting) return;
  if (urlMp === 'localrooms') opts = { local: true, lobby: true, room: opts.code || 'T' + Math.random().toString(36).slice(2, 5).toUpperCase(), want: 1 };   // test hook: rooms without Playroom
  askMember();
  audio.unlock();
  show('menu', false);
  $('netMsg').textContent = opts.code ? 'Joining room ' + opts.code + '…' : 'Opening the lobby…'; netView('netBusy'); show('netwait');
  S.phase = 'netwait'; S.connecting = true;
  let net = null;
  try { net = await connectNet(myLook(), opts); }
  catch (e) {
    console.error(e); S.connecting = false;
    const full = /ROOM_LIMIT/.test(String(e && e.message));
    netView('netChoose'); G.toast(full ? 'That room is full' : 'Could not open the lobby');
    return;
  }
  S.connecting = false;
  if (S.phase !== 'netwait') { net.leave(); return; }   // cancelled while connecting
  G.net = net; wireNet(net);
  S.inShow = false; S.lobbyT = 9; S.lobbySig = ''; S.roomListed = undefined;
  S.phase = 'lobby'; netView('netLobby');
  if (opts.local && !opts.lobby && net.host) hostNewShow();   // automated tests skip the lobby
}
function inviteLink() {
  const code = G.net.tr.roomCode();
  let base = location.href.split('#')[0];
  // on the Rarible Droid site the game sits in a frame: invite people to the site page, so points still count
  try { if (window.parent !== window && window.parent.location.origin === location.origin) base = window.parent.location.href.split('#')[0]; } catch (e) {}
  return base + '#r=R' + code;
}
/** Redraw the lobby a few times a second: who is here, who is host, what happens next. */
function lobbyFrame(dt) {
  S.lobbyT += dt; if (S.lobbyT < 0.4) return; S.lobbyT = 0;
  const net = G.net, looks = net.looks(), ids = net.tr.ids(), host = net.host;
  $('lobbyCode').textContent = net.tr.roomCode() || '----';
  const size = onlineField(ids.length);
  $('lobbyCount').textContent = `PLAYERS ${ids.length} / ${MAX_PLAYERS}`;
  const sig = JSON.stringify([ids.map((id) => [id, (looks[id] || {}).name, (looks[id] || {}).pic, (looks[id] || {}).color]), size]);
  const list = $('lobbyList');
  if (sig !== S.lobbySig) { S.lobbySig = sig; list.textContent = '';
  for (const id of ids) {
    const lk = looks[id] || {};
    const d = document.createElement('div'); d.className = 'pl q' + (id === net.me ? ' me' : '');
    const pic = safePic(lk.pic);
    let dot;
    if (pic) { dot = document.createElement('img'); dot.className = 'pfp'; dot.alt = ''; dot.referrerPolicy = 'no-referrer'; dot.src = pic; dot.style.borderColor = lk.color || '#38e8ff'; }
    else { dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = lk.color || '#38e8ff'; dot.style.color = lk.color || '#38e8ff'; }
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = String(lk.name || lk.prName || 'Player').slice(0, 14);
    d.append(dot, nm); list.appendChild(d);
  }
  if (size > ids.length) { const d = document.createElement('div'); d.className = 'pl bot'; d.textContent = `+ ${size - ids.length} bots`; list.appendChild(d); }
  }
  $('bNetStart').hidden = !host;
  const ob = $('bNetOpen'); ob.hidden = !host; ob.textContent = S.roomOpen === false ? 'Invite only' : 'Open to everyone'; ob.classList.toggle('on', S.roomOpen !== false);
  announceRoom();
  $('lobbyMsg').textContent = host ? (S.roomOpen !== false && S.roomListed === false ? 'Your room could not be put on the open list (run /verify in Discord and reopen the site). Sharing the code still works.' : S.roomOpen !== false && S.roomListed ? 'You are the host. Your room is on the open list. Start when everyone is in.' : 'You are the host. Share the code, then start when everyone is in.')
    : S.lobbyLate ? 'A show is running. You are in for the next one.' : 'Waiting for the host to start the show…';
}
// Online field size: bots are most of the network traffic, so a small party gets a smaller field.
const onlineField = (humans) => Math.max(humans, Math.min(Profile.players, humans <= 6 ? 12 : humans <= 12 ? 20 : MAX_PLAYERS));
function hostNewShow() {
  S.phase = 'netwait'; announceRoom(true);   // the show is starting: take the room off the open list
  const ids = G.net.tr.ids();
  const total = onlineField(ids.length);
  netBuildShow(G.net.publish('show', { seed: (Math.random() * 1e9) | 0, ids, bots: total - ids.length, diff: Profile.difficulty }));
  hostPlanRound();
}
function netBuildShow(sh) {
  S.inShow = true;
  clearLevel();
  S.rng = new RNG(sh.seed);
  const looks = G.net.looks();
  const humans = sh.ids.map((id) => {
    const lk = looks[id] || {}, mine = id === G.net.me;
    const c = new Char({ name: String(lk.name || lk.prName || 'Player').slice(0, 14), color: lk.color || '#38e8ff', accent: lk.accent || '#ffffff', pattern: lk.pattern, hat: lk.hat, special: lk.special, isPlayer: mine, remote: !mine });
    c.netId = 'p:' + id; c.ownerId = id;
    return c;
  });
  const keep = Profile.difficulty; Profile.difficulty = sh.diff || 'normal';
  const bots = makeBots(sh.bots, S.rng);
  Profile.difficulty = keep;
  for (const b of bots) b.remote = !G.net.host;
  S.humansAtStart = humans.length;
  S.chars = [...humans, ...bots]; S.alive = S.chars.slice();
  S.player = humans.find((c) => c.isPlayer) || humans[0]; G.player = S.player;
  S.roundIdx = 0; S.history = []; S.playerOut = false; S.spectate = null; S.reported = false; S.runId = Date.now();
  G.hidePlayerTag = false;
  G.net.register(S.chars);
  Profile.shows++; Profile.save();
}
function hostPlanRound() {
  const plan = planRound(), seed = S.rng.int(1, 1e9);
  netBeginRound(G.net.publish('round', { idx: S.roundIdx, type: plan.type, param: plan.param, seed, alive: S.alive.map((c) => c.netId), t0: G.net.now() + 8200 }));
}
function netBeginRound(r) {
  const before = S.alive.length;
  S.net = { round: r, counted: -1 };
  S.roundIdx = r.idx;
  for (const c of S.chars) c.out = !r.alive.includes(c.netId);
  S.alive = S.chars.filter((c) => !c.out);
  if (S.player.out && !S.playerOut) { S.playerOut = true; if (!S.reported) reportResult(false, before, null); }
  show('results', false); show('netwait', false); show('banner', false);
  beginRound({ type: r.type, param: r.param }, r.seed);
}
function netFrame(dt) {
  const net = G.net;
  if (S.phase === 'lobby') lobbyFrame(dt);
  while (net.quit.length) {
    const c = net.char('p:' + net.quit.shift());
    if (c && !c.out) { if (S.level && !c.finished) S.level.eliminate(c); c.out = true; feed(`${c.name} left`, 'e'); }
  }
  if (!net.host) {
    const sh = net.fresh('show');
    if (sh) { if (sh.ids.includes(net.me)) { S.lobbyLate = false; netBuildShow(sh); } else if (!S.inShow) S.lobbyLate = true; }   // joined mid-show: wait in the lobby
    const r = net.fresh('round'); if (r && S.inShow) netBeginRound(r);
    const res = net.fresh('result'); if (res && S.inShow && S.net && res.idx === S.net.round.idx && S.phase === 'play') endRound(res.q);
  }
  const R = S.net && S.net.round;
  if (R && S.level) {
    const left = (R.t0 - net.now()) / 1000;
    G.time = 1000 - left;   // the shared round clock: every obstacle is a function of this
    if (S.phase === 'intro' && left <= 2.45) { S.phase = 'countdown'; show('card', false); cam.mode = 'follow'; }
    if (S.phase === 'countdown') {
      const n = Math.ceil(left / 0.8);
      if (left <= 0) { $('count').innerHTML = '<span class="go">GO!</span>'; show('count'); audio.play('go'); startPlay(); setTimeout(() => { if (S.phase === 'play') show('count', false); }, 800); }
      else if (n !== S.net.counted) { S.net.counted = n; show('count'); $('count').innerHTML = `<span>${n}</span>`; audio.play('count'); }
    }
    if (S.phase === 'play') S.level.elapsed = Math.max(0, -left - dt);
  }
  net.sync(S.chars, dt, S.player);
}
function wireNet(net) {
  const lv = () => S.level, ch = (id) => net.char(id);
  net.on('kn', (d) => { const c = ch(d[0]); if (c && !c.remote && !(c.state === 'stun' && c.stateT < 0.3)) c.knock(new THREE.Vector3(d[1], d[2], d[3]), d[4], d[5], d[6]); });
  net.on('sp', (d) => {
    const c = ch(d[0]); if (!c || !c.remote) return;
    if (d[1] === 'vortex') c.startVortex();
    else if (d[1] === 'dash') { fx.dashStart(c, c.glow); audio.play('dash', c.audibility()); }
    else { fx.ring(c.pos.clone(), '#fbf000', 2.6, 0.3); audio.play('charge', c.audibility()); }
  });
  net.on('fx', (d) => { if (d[0] === 'slam') { const q = new THREE.Vector3(d[1], d[2], d[3]); const near = clamp(1.4 - camera.position.distanceTo(q) / 22, 0, 0.8); fx.slamImpact(q, near * 0.6); audio.play('slam', near); } });
  net.on('door', (i) => { const L = lv(), row = L && L.doorRows && L.doorRows[Math.floor(i / 8)], door = row && row.doors[i % 8]; if (door && !door.broken) { door.net = true; door.broken = true; door.col.enabled = false; door.dir = 1; audio.play('break', 0.4); } });
  net.on('tile', (i) => { const L = lv(); if (L && L.hitTile) L.hitTile(i); });
  net.on('pk', (i) => { const L = lv(), pk = L && L.pickups[i]; if (pk) { pk.cd = 9; pk.g.visible = false; } });
  net.on('out', (id) => { const L = lv(), c = ch(id); if (L && c && !c.out) L.eliminate(c); });
  net.on('q', (id) => { const L = lv(), c = ch(id); if (L && c && L.finish) L.finish(c, true); });
  net.on('tail', (d) => { const a = ch(d[0]), b = ch(d[1]); if (a) a.setTail(false); if (b) { b.setTail(true); b.tailCD = 1.6; } });
  net.on('grab', (d) => { const a = ch(d[0]), b = ch(d[1]); if (!a || !b) return; if (!b.remote) { b.slowT = 0.8; if (b.isPlayer) G.toast('GRABBED!'); } if (net.host && lv() && lv().onGrab) { lv().onGrab(a, b); if (lv().type === 'hunt') net.event('tails', lv().chars.filter((c) => c.hasTail).map((c) => c.netId)); } });
  net.on('tails', (ids) => { const L = lv(); if (L && L.type === 'hunt') for (const c of L.chars) { const has = ids.includes(c.netId); if (!!c.hasTail !== has) c.setTail(has); } });
  net.on('key', (d) => { const L = lv(); if (L && L.keys && L.keys[d[0]] && L.keys[d[0]].gen === d[1]) L.grantKey(d[0], ch(d[2])); });
  net.on('host:fin', (id) => { const L = lv(), c = ch(id); if (L && c && L.finish) L.finish(c); });
  net.on('host:key', (d) => { const L = lv(); if (L && L.keys && L.keys[d[0]] && L.keys[d[0]].gen === d[1]) { L.grantKey(d[0], ch(d[2])); net.event('key', d); } });
}

// ---------------- notifications ----------------
function banner(text, cls, sub) {
  const b = $('banner');
  b.innerHTML = `<div class="b ${cls}">${text}${sub ? `<span class="sub">${sub}</span>` : ''}</div>`;
  b.hidden = false;
}
let toastTimer = 0;
G.toast = (msg, color) => {
  const t = $('toast');
  t.textContent = msg; t.style.color = color || '';
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
};
function feed(msg, cls) {
  const f = $('feed');
  const d = document.createElement('div'); d.className = cls; d.textContent = msg;
  f.prepend(d);
  while (f.children.length > 5) f.lastChild.remove();
  setTimeout(() => d.remove(), 4000);
}
function setHint(t) { const h = $('hint'); h.textContent = t; h.hidden = !t; if (t) setTimeout(() => { if (h.textContent === t) h.hidden = true; }, 6000); }
G.onQualified = (c, place) => {
  if (c.isPlayer) { banner('QUALIFIED!', 'q', `#${place} across the line`); audio.play('qualify'); setTimeout(() => { if (S.phase === 'play') show('banner', false); }, 2200); }
  else { feed(`${c.name} qualified`, 'q'); audio.play('otherq', 0.6); }
};
G.onEliminated = (c) => {
  if (c.isPlayer) { banner('ELIMINATED', 'e', 'Spectating the rest of the round'); audio.play('elim'); setTimeout(() => { if (S.phase === 'play') show('banner', false); }, 2400); }
  else feed(`${c.name} eliminated`, 'e');
};
G.onPlayerPower = (type) => {
  const names = { turbo: 'TURBO', spring: 'SUPER SPRING', shield: 'SHIELD UP', zap: 'ZAP', slam: 'SPECIAL CHARGED' };
  G.toast(names[type]);
  if (type === 'zap') { flash(0.5); fx.flash = 0.5; }
};
function flash(a) { const f = $('flash'); f.style.transition = 'none'; f.style.opacity = a; void f.offsetWidth; f.style.transition = 'opacity .4s'; f.style.opacity = 0; }

// ---------------- simulation helpers ----------------
function charCollisions(chars, dt) {
  for (let i = 0; i < chars.length; i++) {
    const a = chars[i];
    if (a.out || a.finished || a.state === 'mantle') continue;
    for (let j = i + 1; j < chars.length; j++) {
      const b = chars[j];
      if (b.out || b.finished || b.state === 'mantle' || (a.remote && b.remote)) continue;
      const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z, dy = a.pos.y - b.pos.y;
      if (Math.abs(dy) > 1.15) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 > 0.78 * 0.78 || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      // stomp
      if (dy > 0.75 && a.vel.y < 0) { a.vel.y = 8; a.squashV = 4; b.squashV = -5; audio.play('boing', a.audibility() * 0.6); continue; }
      if (-dy > 0.75 && b.vel.y < 0) { b.vel.y = 8; b.squashV = 4; a.squashV = -5; audio.play('boing', b.audibility() * 0.6); continue; }
      const pen = (0.78 - d) * 0.5;
      a.pos.x += nx * pen; a.pos.z += nz * pen; b.pos.x -= nx * pen; b.pos.z -= nz * pen;
      const rv = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
      if (rv < 0) {
        const imp = -rv * 0.5;
        a.vel.x += nx * imp; a.vel.z += nz * imp; b.vel.x -= nx * imp; b.vel.z -= nz * imp;
        if (-rv > 9.5) {
          // big hit: whoever was slower falls
          const sa = Math.hypot(a.vel.x, a.vel.z), sb = Math.hypot(b.vel.x, b.vel.z);
          const victim = a.state === 'dive' ? b : b.state === 'dive' ? a : sa < sb ? a : b;
          const s = victim === a ? 1 : -1;
          victim.knock(_v.set(nx * s, 0.2, nz * s).normalize(), 6, 4, 0.8);
        }
      }
    }
  }
}
function ballCollisions(L, chars) {
  for (const ball of L.balls) {
    for (const c of chars) {
      if (c.out || c.finished || c.remote) continue;
      _v.set(c.pos.x, c.pos.y + 0.6, c.pos.z);
      _v2.subVectors(_v, ball.pos);
      const d = _v2.length(), R = ball.r + 0.55;
      if (d > R || d < 1e-4) continue;
      const n = _v2.divideScalar(d);
      const pen = R - d;
      if (ball.kind === 'hazard') {
        c.pos.addScaledVector(n, pen);
        const sp = ball.vel.length();
        if (c.knock(_v3.set(n.x, 0.4, n.z).normalize(), 9 + sp * 0.5, 7, 1.3)) {}
      } else {
        c.pos.addScaledVector(n, pen * 0.7);
        ball.pos.addScaledVector(n, -pen * 0.3);
        const rel = (c.vel.x - ball.vel.x) * -n.x + (c.vel.y - ball.vel.y) * -n.y + (c.vel.z - ball.vel.z) * -n.z;
        if (rel > 0) {
          const k = c.state === 'dive' ? 1.25 : 0.55;
          ball.vel.addScaledVector(n, -rel * k);
          ball.vel.y += rel * 0.08;
          c.vel.addScaledVector(n, rel * 0.35);
        }
        const bs = ball.vel.length();
        if (bs > 13 && c.state === 'normal') c.knock(_v3.set(n.x, 0.3, n.z).normalize(), 6, 4, 0.7);
      }
    }
  }
}

function playerControl(p, dt) {
  const I = pollInput(dt);
  const fx_ = -Math.sin(cam.yaw), fz_ = -Math.cos(cam.yaw);
  const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
  p.ctl.mx = fx_ * I.my + rx * I.mx;
  p.ctl.mz = fz_ * I.my + rz * I.mx;
  p.ctl.jumpP = I.jumpP; p.ctl.jump = I.jump; p.ctl.diveP = I.diveP; p.ctl.grab = I.grab; p.ctl.specialP = I.specialP;
  if (I.pauseP && S.phase === 'play') togglePause();
  return I;
}

// ---------------- simulation tick (bots + physics, no rendering) ----------------
function simTick(L, dt, t, active) {
  const chars = L.chars;
  for (const c of chars) if (!c.isPlayer && !c.remote) { if (active) updateBot(c, dt, L); else { c.ctl.mx = c.ctl.mz = 0; c.ctl.jumpP = c.ctl.diveP = c.ctl.grab = c.ctl.specialP = false; } }
  if (!active && S.player) { S.player.ctl.mx = S.player.ctl.mz = 0; }
  const steps = Math.max(1, Math.ceil(dt / (1 / 90)));
  const sdt = dt / steps;
  for (let s = 0; s < steps; s++) {
    L.update(sdt, t - dt + sdt * (s + 1));
    L.world.refreshDynamic();
    for (const c of chars) {
      c.step(sdt);
      if (s === 0) { c.ctl.jumpP = false; c.ctl.diveP = false; c.ctl.specialP = false; }
    }
    charCollisions(chars, sdt);
    ballCollisions(L, chars);
    for (const c of chars) if (!c.out && !c.finished && !c.remote && c.pos.y < L.killY) L.onFall(c);
  }
}
// headless benchmark used by the test harness: simulate a round without rendering
function simulate(seconds, dt = 1 / 60) {
  const L = S.level; if (!L) return null;
  if (S.phase !== 'play') { G.roundActive = true; S.phase = 'play'; L.start(); }
  const fin = [];
  let t = 0;
  const stuck = {};
  for (; t < seconds && !L.done; t += dt) {
    G.time += dt;
    simTick(L, dt, G.time, true);
    for (const c of L.chars) if (c.finished && !fin.includes(c)) fin.push(c);
    if (G.trace) for (const c of L.chars) { if (c.isPlayer || (G.traceZ && (c.pos.z < G.traceZ[0] || c.pos.z > G.traceZ[1]))) continue; if (Math.round(t / dt) % (G.traceEvery || 6) === 0) G.trace.push(`${t.toFixed(1)} ${c.pos.x.toFixed(1)},${c.pos.y.toFixed(1)},${c.pos.z.toFixed(1)} ${c.state}${c.grounded ? 'G' : 'A'} v${c.vel.x.toFixed(1)},${c.vel.y.toFixed(1)},${c.vel.z.toFixed(1)} wp${c.brain && c.brain.wp} m${c.ctl.mx.toFixed(1)},${c.ctl.mz.toFixed(1)}`); }
    if (L.segRanges) for (const c of L.chars) { if (c.isPlayer || c.finished) continue; const sg = L.segRanges.find((r) => c.pos.z >= r.z0 && c.pos.z < r.z1); if (sg) sg.time = (sg.time || 0) + dt; }
  }
  return { simT: +t.toFixed(1), done: L.done, finished: L.qualified ? L.qualified.size : 0, need: L.qualifyCount,
    elim: L.eliminated.size, alive: L.chars.filter((c) => !c.out).length,
    behind: L.chars.filter((c) => !c.finished && !c.out).map((c) => `${c.name}@${c.pos.x.toFixed(0)},${c.pos.y.toFixed(0)},${c.pos.z.toFixed(0)} wp${c.brain ? c.brain.wp : '-'} sk${c.skill.toFixed(2)}`),
    length: L.finishZ, segStats: L.segRanges ? L.segRanges.map((r) => `${r.name}: ${((r.time || 0) / 19).toFixed(1)}s/bot falls=${r.falls || 0}`) : [] };
}

// ---------------- HUD ----------------
let hudAcc = 0;
function updateHUD(dt) {
  hudAcc += dt;
  if (hudAcc < 0.1) return;
  hudAcc = 0;
  const L = S.level; if (!L) return;
  const h = L.hud();
  $('hCount').textContent = h.a; $('hCountL').textContent = h.aLabel;
  const ns = $('netStat'); ns.hidden = !G.net; if (G.net && G.net.lag !== undefined) { const ms = Math.round(G.net.lag * 1000); ns.textContent = `NET ${ms >= 600 ? '600+' : ms} ms`; ns.className = ms > 300 ? 'bad' : ''; }
  const tl = L.type === 'final' || L.type === 'logic' ? null : L.timeLeft();
  const te = $('hTimer');
  if (tl === null) { te.textContent = L.type === 'logic' ? `${Math.min(L.cycle + 1, L.maxCycles)}/${L.maxCycles}` : fmt(L.elapsed); te.classList.remove('hot'); }
  else { te.textContent = fmt(tl); te.classList.toggle('hot', tl < 10); }
  // fast-forward once the player's part in this round is over
  const doneMe = S.playerOut || S.player.finished || S.player.out;
  const ffb = $('bFF');
  ffb.hidden = !doneMe || !!G.net;
  if (doneMe) {
    S.doneT = (S.doneT || 0) + 0.1;
    if (S.doneT > 2.5 && !S.ffTouched && !S.ff && !G.net) { S.ff = true; S.ffRate = 6; }
    ffb.classList.toggle('on', !!S.ff);
    ffb.textContent = S.ff ? 'Fast-forward 6× · tap for normal speed' : 'Fast-forward ▸▸';
  }
  const p = S.spectate && S.playerOut ? S.spectate : S.player;
  const pw = $('hPowers');
  const items = [];
  if (p.turbo > 0) items.push(['»', 'TURBO', p.turbo / 4.5]);
  if (p.spring > 0) items.push(['⇈', 'SPRING', p.spring / 7]);
  if (p.shield > 0) items.push(['◎', 'SHIELD', p.shield / 7]);
  if (p.hasTail) items.push(['✦', 'TAIL', 1]);
  if (p.vortexT > 0) items.push(['◉', 'GRAVITY WELL', p.vortexT / 1.3]);
  pw.innerHTML = items.map(([i, n, f]) => `<div class="pw"><i>${i}</i>${n}<div class="fill" style="width:${(f * 100) | 0}%"></div></div>`).join('');
  $('hMeterF').style.width = (p.meter * 100) + '%';
  $('hMeter').classList.toggle('ready', p.meter >= 1);
  const spn = (SPECIALS[p.special] || 'Slam').toUpperCase();
  $('hMeterT').textContent = p.meter >= 1 ? (InputState.isTouch ? `${spn} READY` : `${spn} [Q]`) : spn;
  $('speed').style.opacity = (p.turbo > 0 || (p.state === 'dive' && !p.grounded)) ? 1 : 0;
}
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// ---------------- pause ----------------
function togglePause(force) {
  const on = force !== undefined ? force : !G.paused;
  G.paused = on;
  show('pause', on);
  if (!on && S.settingsFromPause) { S.settingsFromPause = false; show('settings', false); }
  if (on) releasePointer();
}
$('bPause').onclick = () => togglePause(true);
$('bFF').onclick = () => { S.ffTouched = true; S.ff = !S.ff; S.ffRate = 6; audio.play('ui'); hudAcc = 1; };
window.addEventListener('keydown', (e) => { if ((e.code === 'Enter' || e.code === 'KeyF') && S.phase === 'play' && !$('bFF').hidden && e.code === 'Enter') $('bFF').click(); });
$('bResume').onclick = () => togglePause(false);
$('bQuit').onclick = () => { togglePause(false); toMenu(); };
$('bNetLeave').onclick = () => { audio.play('ui'); toMenu(); };
// Settings replaces the pause menu while it is open; Done brings the pause menu back.
$('bPSettings').onclick = () => { audio.play('ui'); S.settingsFromPause = true; show('pause', false); show('settings'); buildSettings(); };

// ---------------- menus ----------------
function openPanel(id) { audio.unlock(); audio.play('ui'); show(id); }
$('bPlay').onclick = () => { audio.play('ui'); newShow(); };
$('bOnline').onclick = () => { audio.play('ui'); openOnline(); };
$('bNetCreate').onclick = () => { audio.play('ui'); playOnline(); };
$('bNetJoin').onclick = () => { const code = $('netCode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^R(?=.{4,}$)/, ''); if (!code) { G.toast('Type the room code'); return; } audio.play('ui'); playOnline({ code }); };
$('netCode').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('bNetJoin').click(); });
$('bNetBack').onclick = $('bNetCancel').onclick = () => { audio.play('ui'); toMenu(); };
$('bNetStart').onclick = () => { if (G.net && G.net.host && S.phase === 'lobby') { audio.play('ui'); hostNewShow(); } };
$('bNetOpen').onclick = () => { audio.play('ui'); S.roomOpen = S.roomOpen === false; S.lobbyT = 9; };
$('bNetCopy').onclick = async () => { const link = inviteLink(); try { await navigator.clipboard.writeText(link); G.toast('Invite link copied'); } catch (e) { window.prompt('Copy this invite link', link); } };
$('bCustom').onclick = () => { openPanel('custom'); buildCustomizer(); };
$('bHow').onclick = () => openPanel('how');
$('bSettings').onclick = () => { openPanel('settings'); buildSettings(); };
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => {
  audio.play('ui');
  const panel = b.closest('.ui');
  panel.hidden = true;
  Profile.save();
  if (panel.id === 'settings' && S.settingsFromPause) { S.settingsFromPause = false; if (G.paused) show('pause'); }
}));

function buildCustomizer() {
  const nameIn = $('nameIn');
  nameIn.value = Profile.name;
  nameIn.oninput = () => { Profile.name = nameIn.value.trim().slice(0, 14) || 'You'; Profile.save(); clearTimeout(nameIn._t); nameIn._t = setTimeout(rebuildLobbyPlayer, 300); };
  const row = (id, items, key, render) => {
    const r = $(id); r.innerHTML = '';
    for (const it of items) {
      const b = render(it);
      if (Profile[key] === it) b.classList.add('on');
      b.onclick = () => { Profile[key] = it; Profile.save(); audio.play('ui'); buildCustomizer(); rebuildLobbyPlayer(); };
      r.appendChild(b);
    }
  };
  row('colRow', PALETTE, 'color', (c) => { const b = document.createElement('button'); b.className = 'sw'; b.style.background = c; b.setAttribute('aria-label', c); return b; });
  row('accRow', PALETTE, 'accent', (c) => { const b = document.createElement('button'); b.className = 'sw'; b.style.background = c; b.setAttribute('aria-label', c); return b; });
  row('patRow', PATTERNS, 'pattern', (p) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = p; return b; });
  row('hatRow', HATS, 'hat', (h) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = h; return b; });
  row('spRow', Object.keys(SPECIALS), 'special', (k) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = SPECIALS[k]; return b; });
  $('tb_special').textContent = (SPECIALS[Profile.special] || 'Slam').split(' ').pop().toUpperCase();
}
$('bRandom').onclick = () => {
  const r = new RNG();
  Profile.color = r.pick(PALETTE); Profile.accent = r.pick(PALETTE); Profile.pattern = r.pick(PATTERNS); Profile.hat = r.pick(HATS); Profile.special = r.pick(Object.keys(SPECIALS));
  Profile.save(); audio.play('ui'); buildCustomizer(); rebuildLobbyPlayer();
};
function buildSettings() {
  const chips = (id, items, get, set, label = (x) => x) => {
    const r = $(id); r.innerHTML = '';
    for (const it of items) {
      const b = document.createElement('button'); b.className = 'chip' + (get() === it ? ' on' : ''); b.textContent = label(it);
      b.onclick = () => { set(it); Profile.save(); audio.play('ui'); buildSettings(); };
      r.appendChild(b);
    }
  };
  chips('pcRow', [8, 12, 20, 30], () => Profile.players, (v) => { Profile.players = v; });
  chips('qRow', ['auto', 'high', 'low'], () => Profile.quality, (v) => { Profile.quality = v; quality = v === 'auto' ? (isTouch ? 'low' : 'high') : v; applyQuality(); });
  chips('dRow', ['easy', 'normal', 'hard'], () => Profile.difficulty, (v) => { Profile.difficulty = v; });
  const s = $('sens'); s.value = Settings.sens; s.oninput = () => { Settings.sens = +s.value; Settings.save(); };
  const tog = (id, on) => $(id).classList.toggle('on', on);
  tog('tMusic', audio.musicOn); tog('tSfx', !audio.muted); tog('tInvert', Settings.invertY);
  $('tMusic').onclick = () => { audio.setMusic(!audio.musicOn); buildSettings(); };
  $('tSfx').onclick = () => { audio.setMuted(!audio.muted); buildSettings(); };
  $('tInvert').onclick = () => { Settings.invertY = !Settings.invertY; Settings.save(); buildSettings(); };
}

// ---------------- phone controls on the Rarible Droid site ----------------
// The site draws the move pad and buttons above its footer; it shows them only while a round runs.
let lastStatus = '';
function postStatus() {
  const panelOpen = ['settings', 'how', 'custom', 'results'].some((id) => $(id) && !$(id).hidden);
  const active = ['intro', 'countdown', 'play', 'roundEnd'].includes(S.phase) && !panelOpen;
  // The touch layer (swipe to look, in-game stick) exists only during a round. On menus it would
  // sit on top of the buttons and swallow taps meant for Play.
  const touchUI = $('touchUI');
  const wantTouch = InputState.isTouch && active && !G.paused;
  if (touchUI.hidden === wantTouch) touchUI.hidden = !wantTouch;
  if (!embedded) return;
  const special = (SPECIALS[(S.player && S.player.special) || Profile.special] || 'Dump Slam').split(' ').pop().toUpperCase();
  // show: a show is running (rounds and the screens between them), so a phone page can give the
  // game the whole screen until the player is back on the main menu
  const show = ['intro', 'countdown', 'play', 'roundEnd', 'results', 'victory'].includes(S.phase);
  const status = JSON.stringify({ active, show, paused: !!G.paused, special });
  if (status === lastStatus) return;
  lastStatus = status;
  try { window.parent.postMessage({ channel: 'dump-guys-status', active, show, paused: !!G.paused, special }, location.origin); } catch (e) {}
}

// ---------------- main loop ----------------
const MAXDT = /fastsim/.test(location.search) ? 0.12 : 0.05;
let last = performance.now();
let fwT = 0;
function frame(now) {
  postStatus();
  requestAnimationFrame(frame);
  let dt = Math.min(MAXDT, (now - last) / 1000);
  last = now;
  if (G.paused && !G.net) { pollInput(dt); composer.render(); return; }
  if (fx.slow > 0 && !G.net) dt *= 0.3;   // a beat of slow motion on a big slam
  G.time += dt;
  if (G.net) netFrame(dt);
  const t = G.time;
  S.phaseT += dt;

  const L = S.level;
  if (S.phase === 'intro') {
    if (!G.net && (S.phaseT > 4.8 || (S.phaseT > 1 && (InputState.jumpP || InputState.diveP)))) beginCountdown();
  }
  // player input
  let I = null;
  if (S.player && !S.player.out && (S.phase === 'play' || S.phase === 'countdown')) {
    I = playerControl(S.player, dt);
    if (S.phase === 'countdown') { S.player.ctl.mx = S.player.ctl.mz = 0; S.player.ctl.jumpP = S.player.ctl.diveP = false; }
  } else {
    I = pollInput(dt);
    if (S.phase === 'intro' && I.jumpP) {}
  }

  if (L && (S.phase === 'play' || S.phase === 'countdown' || S.phase === 'intro' || S.phase === 'roundEnd')) {
    const chars = L.chars;
    const active = S.phase === 'play';
    // fast-forward once the player is done with this round
    const ff = active && S.ff ? S.ffRate : 1;
    for (let k = 0; k < ff; k++) {
      if (k > 0) G.time += dt;
      simTick(L, dt, G.time, active);
      if (L.done) break;
    }
    for (const c of chars) c.animate(dt, t);
    if (active && L.done) endRound();
    if (active) updateHUD(dt);
  } else if (S.lobby) {
    // lobby / ceremony idle animation
    for (const c of G.chars) {
      c.vel.set(0, 0, 0); c.grounded = true;
      if (c.idle) { c.celebrate = Math.sin(t * 0.8 + c.skill * 20) > 0.6; }
      if (c.celebrate && Math.random() < 0.01) c.squashV = 5;
      c.animate(dt, t);
    }
    animateDecor(S.lobby.decor, t);
    if (S.voidGrid) S.voidGrid.material.uniforms.time.value = t;
    if (S.phase === 'victory' && S.fireworks > 0) {
      fwT -= dt;
      if (fwT <= 0) {
        fwT = 0.35 + Math.random() * 0.4;
        fx.firework(new THREE.Vector3((Math.random() - 0.5) * 24, 9 + Math.random() * 8, (Math.random() - 0.5) * 24));
        audio.play('firework', 0.6);
        fx.parts.confetti(new THREE.Vector3(0, 8, 0), 25, 8, 3);
      }
    }
  }

  // camera focus
  let focus = null;
  if (S.player && S.level) {
    if (!S.player.out && !S.playerOut && !(S.player.finished && S.phase === 'play' && S.doneT > 2)) focus = S.player;
    else {
      if (!S.spectate || S.spectate.out || S.spectate.finished || !S.level.chars.includes(S.spectate) || (I && I.jumpP)) {
        const cands = S.level.chars.filter((c) => !c.out && !c.finished && !c.isPlayer && c !== S.spectate);
        const cand2 = S.level.chars.filter((c) => !c.out && !c.isPlayer);
        S.spectate = cands.length ? cands[(Math.random() * cands.length) | 0] : cand2[0] || null;
        if (S.spectate && S.phase === 'play') setHint(`Spectating ${S.spectate.name} · ${InputState.isTouch ? 'tap JUMP' : 'press Space'} to switch`);
      }
      focus = S.spectate;
    }
  }
  updateCamera(dt, focus);
  fx.update(dt);
  if (sky.material.uniforms) sky.material.uniforms.time.value = t;
  lens.uniforms.punch.value = fx.punch; lens.uniforms.blur.value = fx.blur; lens.uniforms.flash.value = fx.flash; lens.uniforms.time.value = t % 10;
  composer.render();
}

// ---------------- boot ----------------
async function boot() {
  applyQuality();
  await loadAssets();
  buildLobby();
  $('sCrowns').textContent = Profile.crowns; $('sShows').textContent = Profile.shows; $('sBest').textContent = Profile.best ? '#' + Profile.best : '–';
  show('loading', false);
  show('menu');
  S.phase = 'menu';
  requestAnimationFrame((n) => { last = n; frame(n); });
  // music needs a gesture
  const startMusic = () => { audio.unlock(); if (S.phase === 'menu') audio.startMusic('menu'); window.removeEventListener('pointerdown', startMusic); window.removeEventListener('keydown', startMusic); };
  window.addEventListener('pointerdown', startMusic); window.addEventListener('keydown', startMusic);
  // debug / automation hooks
  window.DumpGuys = { G, S, cam, simulate, newShow, startRound, beginCountdown, toMenu, Profile, renderer, fx, playOnline, forceRound: (type) => { S._force = type; startRound(); } };
  askMember();
  if (/[#&]r=/.test(location.hash)) playOnline();   // opened from an invite link: go straight to the room
  if (urlMp === 'local') playOnline({ local: true, room: QS.get('room') || 'test', want: +(QS.get('want') || 2), lobby: QS.get('lobby') === '1', lag: +(QS.get('lagms') || 0) });
}
// ?round=survival etc. forces the first round type (handy for testing)
let urlRound = null, urlSegs = null, urlMp = null;
const QS = (() => { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(); } })();
urlRound = QS.get('round'); urlSegs = QS.get('segs'); urlMp = QS.get('mp');
boot().catch((e) => { console.error(e); const m = $('loadMsg'); if (m) m.textContent = 'Could not start: ' + e.message; });
