// ============================================================================
// 3D scene (three.js): the 2D physics runs on the table plane (x, y) -> world (x, 0, z);
// the flat playfield art and lamps are a live canvas texture, everything else is real geometry.
// ============================================================================
const glCv = $('#table'), VIEW_W = 540, VIEW_H = 800, WALL_H = 26;
let R3, scene, cam, pfTex, sun;
const M3 = {}, ballMesh = [], bumperObj = [], flipObj = [], tgtObj = {}, spinObj = {}, slingObj = {};
let gateObj, ringObj, ringLight, plungerObj, frame3 = 0;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function stdMat(col, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: col, roughness: 0.45, metalness: 0.1 }, o || {})); }
// extrude a 2D outline (table x, y) upward from y0 to y0 + h
function prism(pts, h, mat, y0) {
  const sh = new THREE.Shape(); sh.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) sh.lineTo(pts[i], pts[i + 1]);
  const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false }); g.rotateX(Math.PI / 2); g.translate(0, h + (y0 || 0), 0);
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
}
function pathHeight(name, u) { return name === 'ring' ? 70 * Math.pow(u, 0.8) : name === 'rampL' || name === 'rampR' ? 58 * Math.sin(Math.PI * Math.min(1, u * 1.04)) * (u < 0.5 ? 1 : 0.55 + 0.45 * Math.sin(Math.PI * u)) : 0; }
function init3D() {
  R3 = new THREE.WebGLRenderer({ canvas: glCv, antialias: true, powerPreference: 'high-performance' });
  R3.shadowMap.enabled = true; R3.shadowMap.type = THREE.PCFSoftShadowMap; R3.outputEncoding = THREE.sRGBEncoding;
  R3.toneMapping = THREE.NoToneMapping;
  scene = new THREE.Scene(); scene.background = new THREE.Color(0x070707); scene.fog = new THREE.Fog(0x070707, 1900, 3200);
  cam = new THREE.PerspectiveCamera(33, VIEW_W / VIEW_H, 20, 5000);
  // studio reflections for the chrome ball: dark room with yellow and white light bars
  { const e = document.createElement('canvas'); e.width = 512; e.height = 256; const q = e.getContext('2d');
    const g = q.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#3a3a3a'); g.addColorStop(0.5, '#0c0c0c'); g.addColorStop(1, '#151500'); q.fillStyle = g; q.fillRect(0, 0, 512, 256);
    q.fillStyle = '#ffffff'; q.fillRect(40, 30, 120, 16); q.fillRect(300, 46, 150, 12); q.fillStyle = '#faff00'; q.fillRect(190, 20, 80, 22); q.fillRect(0, 150, 512, 10); q.fillRect(420, 90, 60, 30);
    const t = new THREE.CanvasTexture(e); t.mapping = THREE.EquirectangularReflectionMapping; t.encoding = THREE.sRGBEncoding;
    const pm = new THREE.PMREMGenerator(R3); scene.environment = pm.fromEquirectangular(t).texture; pm.dispose(); }
  scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2a10, 0.42));
  sun = new THREE.DirectionalLight(0xffffff, 0.62); sun.position.set(60, 900, 380); sun.target.position.set(270, 0, 560); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -360; sc.right = 360; sc.top = 620; sc.bottom = -620; sc.near = 100; sc.far = 2200; sun.shadow.bias = -0.0006; sun.shadow.radius = 3;
  scene.add(sun);
  M3.wall = stdMat(0xfaff00, { emissive: 0xfaff00, emissiveIntensity: 0.3, roughness: 0.5, envMapIntensity: 0.2 });
  M3.ink = stdMat(0x0d0d0d, { roughness: 0.6, envMapIntensity: 0.25 }); M3.white = stdMat(0xe8e8e8, { roughness: 0.4, envMapIntensity: 0.3 });
  M3.chrome = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.08, envMapIntensity: 1.5 });
  M3.steel = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, metalness: 1, roughness: 0.25, envMapIntensity: 1.1 });
  // playfield
  pfTex = new THREE.CanvasTexture(cv); pfTex.encoding = THREE.sRGBEncoding; pfTex.minFilter = THREE.LinearFilter; pfTex.generateMipmaps = false; pfTex.anisotropy = R3.capabilities.getMaxAnisotropy();
  { const g = new THREE.PlaneGeometry(W, H); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: pfTex, emissiveMap: pfTex, emissive: 0xffffff, emissiveIntensity: 0.7, roughness: 0.35, metalness: 0, envMapIntensity: 0.12 }));
    m.position.set(W / 2, 0, H / 2); m.receiveShadow = true; scene.add(m); }
  // cabinet: side rails, back box with the Rarible mark, floor
  { const cab = stdMat(0x0b0b0b, { roughness: 0.7, envMapIntensity: 0.1 });
    const box = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || cab); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
    box(26, 70, H + 60, -6, 22, H / 2); box(26, 70, H + 60, W + 6, 22, H / 2); box(W + 38, 70, 26, W / 2, 22, H + 18); box(W + 38, 130, 30, W / 2, 52, -20);
    box(W + 38, 6, 30, W / 2, 120, -20, M3.wall); box(8, 8, H + 60, -18, 60, H / 2, M3.wall); box(8, 8, H + 60, W + 18, 60, H / 2, M3.wall);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1 })); floor.rotation.x = -Math.PI / 2; floor.position.set(270, -40, 500); scene.add(floor);
}
  // header: a yellow bar across the back of the cabinet with the R mark and the wordmark in black
  { hdrCv = document.createElement('canvas'); hdrCv.width = 1156; hdrCv.height = 240; hdrTex = new THREE.CanvasTexture(hdrCv); hdrTex.encoding = THREE.sRGBEncoding;
    const m = new THREE.Mesh(new THREE.BoxGeometry(W + 38, 120, 12), [M3.wall, M3.wall, M3.wall, M3.wall, new THREE.MeshBasicMaterial({ map: hdrTex }), M3.ink]);
    m.position.set(W / 2, 183, -29); scene.add(m); buildHeader(); }
  // walls: one instanced box per segment, round pegs on every corner
  { let n = 0, v = 0; for (const wp of wallPaths) { n += wp.p.length / 2 - 1; v += wp.p.length / 2; }
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, WALL_H, 5), M3.wall, n), pg = new THREE.InstancedMesh(new THREE.CylinderGeometry(2.5, 2.5, WALL_H, 10), M3.wall, v);
    const d = new THREE.Object3D(); let i = 0, j = 0;
    for (const wp of wallPaths) { const p = wp.p;
      for (let k = 0; k + 3 < p.length; k += 2) { const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1]; d.position.set((p[k] + p[k + 2]) / 2, WALL_H / 2, (p[k + 1] + p[k + 3]) / 2); d.rotation.set(0, -Math.atan2(dz, dx), 0); d.scale.set(Math.hypot(dx, dz), 1, 1); d.updateMatrix(); im.setMatrixAt(i++, d.matrix); }
      for (let k = 0; k < p.length; k += 2) { d.position.set(p[k], WALL_H / 2, p[k + 1]); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.updateMatrix(); pg.setMatrixAt(j++, d.matrix); } }
    im.castShadow = pg.castShadow = true; im.receiveShadow = true; scene.add(im, pg); }
  for (const c of circs) if (!c.bump) { const m = new THREE.Mesh(new THREE.CylinderGeometry(c.r, c.r + 1, WALL_H + 4, 14), M3.white); m.position.set(c.x, (WALL_H + 4) / 2, c.y); m.castShadow = true; scene.add(m); }
  // solid blocks and apron
  [[62, 262, 120, 268, 120, 350, 114, 440, 114, 384, 62, 384], [274, 270, 300, 271, 300, 350, 274, 350], [356, 274, 384, 278, 384, 350, 356, 350]].forEach((p) => scene.add(prism(p, WALL_H + 2, M3.ink)));
  [[20, 978, 172, 1012, 172, 1040, 20, 1040], [470, 978, 318, 1012, 318, 1040, 470, 1040]].forEach((p) => scene.add(prism(p, WALL_H, M3.wall)));
  // bumpers
  for (const b of BUMPERS) {
    const g = new THREE.Group(); g.position.set(b.x, 0, b.y);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(19, 21, 22, 8), M3.ink); body.position.y = 11; body.rotation.y = Math.PI / 8;
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(23, 23, 4, 8), M3.steel); skirt.position.y = 9; skirt.rotation.y = Math.PI / 8;
    const capM = stdMat(0xf2f2f2, { emissive: 0xfaff00, emissiveIntensity: 0.1, roughness: 0.4, envMapIntensity: 0.3 });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(26, 23, 7, 8), capM); cap.position.y = 26; cap.rotation.y = Math.PI / 8;
    const gem = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 4, 8), stdMat(0xfaff00, { emissive: 0xfaff00, emissiveIntensity: 0.8 })); gem.position.y = 31;
    const lt = new THREE.PointLight(0xfaff00, 0, 220, 2); lt.position.y = 40;
    g.add(body, skirt, cap, gem, lt); g.traverse((o) => { if (o.isMesh) o.castShadow = true; }); scene.add(g); bumperObj.push({ b, g, cap, capM, gem, lt });
  }
  // slingshots
  ['slingL', 'slingR'].forEach((id) => { const s = tgt[id], L = id === 'slingL';
    scene.add(prism(L ? [98, 772, 98, 848, 146, 875] : [MX(98), 772, MX(98), 848, MX(146), 875], 18, M3.ink));
    const mat = stdMat(0xfaff00, { emissive: 0xfaff00, emissiveIntensity: 0.4 }), len = Math.hypot(s.dx, s.dy);
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 9, 4), mat); m.position.set((s.x1 + s.x2) / 2, 13, (s.y1 + s.y2) / 2); m.rotation.y = -Math.atan2(s.dy, s.dx); m.castShadow = true; scene.add(m);
    slingObj[id] = { m, mat, bx: m.position.x, bz: m.position.z, nx: (L ? 1 : -1) * 0.906, nz: -0.423 }; });
  // standup targets
  [['tA', 0x8fd0ff], ['tB', 0xffffff], ['tSave', 0x38f08a], ['t2x', 0x38f08a]].forEach(([id, col]) => { const s = tgt[id], mat = stdMat(col, { emissive: col, emissiveIntensity: 0.3 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(s.dx, s.dy), 18, 5), mat); m.position.set((s.x1 + s.x2) / 2, 10, (s.y1 + s.y2) / 2); m.rotation.y = -Math.atan2(s.dy, s.dx); m.castShadow = true; scene.add(m); tgtObj[id] = { m, mat, s }; });
  // Gas Gate
  { gateObj = new THREE.Group(); gateObj.position.set(222, 0, 357); const mat = stdMat(0xff4a2e, { emissive: 0xff4a2e, emissiveIntensity: 0.5 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(48, 20, 6), mat); bar.position.set(24, 12, 0); bar.castShadow = true;
    for (let i = 0; i < 4; i++) { const st = new THREE.Mesh(new THREE.BoxGeometry(5, 20.4, 6.4), M3.ink); st.position.set(7 + i * 12, 12, 0); st.rotation.z = -0.4; gateObj.add(st); }
    gateObj.add(bar); gateObj.userData.mat = mat; scene.add(gateObj); }
  // spinners
  for (const k in spinners) { const sp = spinners[k], g = new THREE.Group(); g.position.set(sp.x, 13, sp.y);
    const pl = new THREE.Mesh(new THREE.BoxGeometry(28, 15, 1.6), stdMat(0xfaff00, { emissive: 0xfaff00, emissiveIntensity: 0.35, metalness: 0.4 })); pl.castShadow = true;
    const ax = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 38, 6), M3.steel); ax.rotation.z = Math.PI / 2; g.add(pl, ax); scene.add(g); spinObj[k] = pl; }
  // flippers
  for (const f of [FL, FR]) { const pts = [], off = Math.asin((f.r0 - f.r1) / f.len);
    for (let i = 0; i <= 10; i++) { const a = Math.PI / 2 - off + (Math.PI + 2 * off) * i / 10; pts.push(Math.cos(a) * f.r0, Math.sin(a) * f.r0); }
    for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + off + (Math.PI - 2 * off) * i / 8; pts.push(f.len + Math.cos(a) * f.r1, Math.sin(a) * f.r1); }
    const g = new THREE.Group(); g.position.set(f.px, 0, f.py);
    const rubber = prism(pts, 9, M3.ink, 3), top = prism(pts.map((v, i) => (i % 2 ? v * 0.78 : (v - 2) * 0.96 + 2)), 5, stdMat(0xffffff, { roughness: 0.25 }), 11);
    const stripe = prism([8, -2.2, f.len - 4, -1.2, f.len - 4, 1.2, 8, 2.2], 1.2, stdMat(0xfaff00, { emissive: 0xfaff00, emissiveIntensity: 0.6 }), 16);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 3, 12), M3.steel); cap.position.y = 17.5;
    g.add(rubber, top, stripe, cap); scene.add(g); flipObj.push({ f, g }); }
  // ramps: steel rails over a tinted bed
  ['rampL', 'rampR', 'ring'].forEach((n) => { const P = PATHS[n], pts = [], N = 70, a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    const start = n === 'ring' ? 0 : 0; const railM = n === 'ring' ? stdMat(0xfaff00, { metalness: 0.9, roughness: 0.25, emissive: 0xfaff00, emissiveIntensity: 0.25 }) : M3.steel;
    const L = [], Rr = [], C = [];
    for (let i = 0; i <= N; i++) { const s = start + (P.len - start) * i / N; pathAt(P, s, a); pathAt(P, Math.min(P.len, s + 3), b); let dx = b.x - a.x, dz = b.y - a.y; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const y = pathHeight(n, s / P.len) + 2; if (i === N && l < 0.5 && C.length) { continue; }
      C.push(V3(a.x, y, a.y)); L.push(V3(a.x + dz * 13, y + 9, a.y - dx * 13)); Rr.push(V3(a.x - dz * 13, y + 9, a.y + dx * 13)); }
    [L, Rr].forEach((arr) => { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arr), 90, 1.7, 7), railM); m.castShadow = true; scene.add(m); });
    // bed ribbon
    const pos = [], idx = []; for (let i = 0; i < C.length; i++) { const l = L[i], r = Rr[i]; pos.push(l.x, l.y - 9, l.z, r.x, r.y - 9, r.z); if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const bed = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: n === 'ring' ? 0xfaff00 : 0xffffff, transparent: true, opacity: n === 'ring' ? 0.3 : 0.2, side: THREE.DoubleSide, roughness: 0.2, metalness: 0.3, depthWrite: false })); scene.add(bed);
    for (let i = 6; i < C.length - 2; i += 8) { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([L[i], V3(C[i].x, C[i].y - 3, C[i].z), Rr[i]]), 8, 1.1, 5), railM); scene.add(m); if (C[i].y > 20) { const post = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, C[i].y - 3, 6), M3.steel); post.position.set(C[i].x, (C[i].y - 3) / 2, C[i].z); scene.add(post); } }
  });
  // the Ring: stands upright over the table, facing the player
  { const mat = stdMat(0xfaff00, { metalness: 0.85, roughness: 0.2, emissive: 0xfaff00, emissiveIntensity: 0.35, envMapIntensity: 1.2 });
    ringObj = new THREE.Group(); ringObj.position.set(RING.x, 72, RING.y);
    const t = new THREE.Mesh(new THREE.TorusGeometry(36, 7.5, 16, 48), mat), t2 = new THREE.Mesh(new THREE.TorusGeometry(36, 8.4, 4, 8), M3.ink); t2.scale.set(1.04, 1.04, 0.5);
    t.castShadow = true; ringObj.add(t2, t); ringObj.userData.mat = mat; scene.add(ringObj);
    [-41, 41].forEach((dx) => { const leg = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 70, 8), M3.ink); leg.position.set(RING.x + dx, 35, RING.y + 4); leg.castShadow = true; scene.add(leg); });
    ringLight = new THREE.PointLight(0xfaff00, 0, 420, 2); ringLight.position.set(RING.x, 70, RING.y + 20); scene.add(ringLight); }
  // plunger
  plungerObj = new THREE.Group(); { const rod = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 60, 10), M3.steel); rod.rotation.x = Math.PI / 2; rod.position.z = 34; const tip = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 6, 14), M3.wall); tip.rotation.x = Math.PI / 2; plungerObj.add(rod, tip); plungerObj.position.set(499, 11, 1001); scene.add(plungerObj); }
  for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(BR, 32, 20), M3.chrome); m.castShadow = true; m.visible = false; scene.add(m); ballMesh.push(m); }
}
let hdrCv, hdrTex, hdrN = -1;
function buildHeader() {
  const q = hdrCv.getContext('2d'), cw = hdrCv.width, ch = hdrCv.height; hdrN = imgN;
  q.fillStyle = '#faff00'; q.fillRect(0, 0, cw, ch);
  const okW = wordImg.complete && wordImg.naturalWidth;
  const wh = 132, ww = okW ? wh * wordImg.naturalWidth / wordImg.naturalHeight : 560, x0 = (cw - ww) / 2;
  if (okW) { // the supplied wordmark is white on black: turn its brightness into black ink on the yellow bar
    const t = document.createElement('canvas'); t.width = Math.round(ww); t.height = wh; const tq = t.getContext('2d'); tq.drawImage(wordImg, 0, 0, t.width, t.height);
    const d = tq.getImageData(0, 0, t.width, t.height), px = d.data;
    for (let i = 0; i < px.length; i += 4) { const l = (px[i] + px[i + 1] + px[i + 2]) / 3; px[i] = px[i + 1] = px[i + 2] = 10; px[i + 3] = l; }
    tq.putImageData(d, 0, 0); q.drawImage(t, x0, (ch - wh) / 2);
  } else { q.fillStyle = '#0a0a0a'; q.font = '700 110px ' + FONT; q.textBaseline = 'middle'; q.textAlign = 'center'; q.fillText('RARIBLE', cw / 2, ch / 2 + 6); }
  hdrTex.needsUpdate = true;
}
function draw3D() {
  if (!R3) return;
  if (hdrN !== imgN) buildHeader();
  if ((frame3++ & 1) === 0 || flashAll > 0) pfTex.needsUpdate = true;
  const pl = playing();
  // camera: player's view from the front of the cabinet, with a little shake
  const sx = shake ? (Math.random() - 0.5) * shake * 1.2 : 0, sy = shake ? (Math.random() - 0.5) * shake * 1.2 : 0;
  cam.position.set(270 + sx, 1060 + sy, 1800); cam.lookAt(270 + sx * 0.5, 0, 520);
  let i = 0;
  for (const b of balls) { if (b.hid > 0 || i >= ballMesh.length) continue; const m = ballMesh[i++]; m.visible = true;
    const y = b.path ? pathHeight(b.path.name, Math.min(1, b.path.s / b.path.P.len)) + 2 : 0; m.position.set(b.x, BR + y, b.y);
    m.rotation.x += b.vy * 0.0008; m.rotation.z -= b.vx * 0.0008; }
  for (; i < ballMesh.length; i++) ballMesh[i].visible = false;
  for (const o of flipObj) o.g.rotation.y = -o.f.a;
  for (const o of bumperObj) { const k = o.b.flash, need = pl && S.cur && S.cur.type === 'bumps'; o.cap.position.y = 26 - k * 5; o.capM.emissiveIntensity = 0.15 + k * 1.6 + (need && bl(4) ? 0.5 : 0); o.lt.intensity = k * 2.4; o.gem.rotation.y = now * 0.8 + o.b.i; }
  for (const id in slingObj) { const o = slingObj[id], k = tgt[id].flash; o.m.position.x = o.bx + o.nx * k * 9; o.m.position.z = o.bz + o.nz * k * 9; o.mat.emissiveIntensity = 0.4 + k * 2; }
  const lit = { tA: pl && S.it.C < 9 && !S.frenzy, tB: pl && S.it.R < 7 && !S.frenzy, tSave: pl && !S.saveL && bl(1.5), t2x: pl && !S.saveR && bl(1.5) };
  for (const id in tgtObj) { const o = tgtObj[id], k = o.s.flash; o.mat.emissiveIntensity = (lit[id] ? 0.8 : 0.2) + k * 2; o.m.position.y = 10 - k * 3; }
  { const open = BGATE.off, target = open ? 1.36 : 0; gateObj.rotation.y += (target - gateObj.rotation.y) * 0.25; gateObj.userData.mat.emissiveIntensity = open ? 0.25 : 0.6 + BGATE.flash * 2 + (bl(3) ? 0.3 : 0); gateObj.position.x = 222 + (open ? 0 : Math.sin(now * 60) * BGATE.flash * 1.5); }
  for (const k in spinObj) spinObj[k].rotation.x = spinners[k].a;
  const held = balls.find((b) => b.path && b.path.name === 'ring' && b.path.held !== undefined);
  const ringOn = pl && !S.mb && (S.modeLit || S.wizLit) && !S.cur;
  ringObj.userData.mat.emissiveIntensity = held ? 1.6 + Math.random() * 0.8 : ringOn ? 0.5 + Math.sin(now * 5) * 0.3 : (pl ? 0.25 : 0.4 + Math.sin(now * 2) * 0.2);
  ringLight.intensity = held ? 3 + Math.random() * 2 : ringOn ? 0.8 : 0;
  ringObj.rotation.y = held ? Math.sin(now * 40) * 0.05 : 0;
  plungerObj.position.z = 1001 + plunger.charge * 26;
  R3.render(scene, cam);
}
