export type OrbitPhase = "idle" | "run" | "dead";
export type Weapon = "bolt" | "spread" | "lance" | "burst";
export type OrbitHud = {
  phase: OrbitPhase;
  score: number;
  lives: number;
  wave: number;
  weapon: Weapon;
  shield: boolean;
};

export type OrbitHandle = {
  start: () => void;
  hold: (code: string) => void;
  release: (code: string) => void;
  dispose: () => void;
};

type Rock = { id: number; x: number; y: number; vx: number; vy: number; size: number; r: number; spin: number; ang: number; pts: number[] };
type Shot = { x: number; y: number; vx: number; vy: number; life: number; r: number; kind: Weapon; pierce: boolean; hit: number[] };
type Drop = { x: number; y: number; vx: number; vy: number; kind: Weapon | "rapid" | "shield" | "life"; life: number };
type Bit = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string };
type Ring = { x: number; y: number; life: number; max: number; color: string };
type Saucer = { x: number; y: number; vx: number; vy: number; cool: number } | null;

const W = 960;
const H = 540;
const RAD = [0, 13, 24, 44];
const PAY = [0, 1, 1, 1];

export function mountOrbit(canvas: HTMLCanvasElement, onHud: (hud: OrbitHud) => void): OrbitHandle {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { start() {}, hold() {}, release() {}, dispose() {} };
  }
  const g = ctx;

  const keys = new Set<string>();
  let phase: OrbitPhase = "idle";
  let yaw = Math.PI / 2;
  let x = W / 2;
  let y = H / 2;
  let vx = 0;
  let vy = 0;
  let lives = 3;
  let score = 0;
  let wave = 1;
  let weapon: Weapon = "bolt";
  let weaponLeft = 0;
  let rapidLeft = 0;
  let shieldLeft = 0;
  let cool = 0;
  let invuln = 0;
  let respawn = 0;
  let waveWait = 0;
  let shake = 0;
  let thrustOn = false;
  let saucerIn = 0;
  let saucerDue = false;
  let raf = 0;
  let last = performance.now();
  let acc = 0;
  let seq = 1;
  let ac: AudioContext | null = null;
  let noise: AudioBuffer | null = null;
  const rocks: Rock[] = [];
  const shots: Shot[] = [];
  const drops: Drop[] = [];
  const bits: Bit[] = [];
  const rings: Ring[] = [];
  let foe: Saucer = null;
  const foeShots: Shot[] = [];
  const stars = Array.from({ length: 70 }, () => ({ x: Math.random() * W, y: Math.random() * H, s: Math.random() > 0.8 ? 2 : 1 }));

  function emit() {
    onHud({ phase, score, lives, wave, weapon, shield: shieldLeft > 0 });
  }

  function unlock() {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    ac = ac || new Ctx();
    if (ac.state === "suspended") void ac.resume();
    if (!noise && ac) {
      noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.35), ac.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
  }

  function tone(freq: number, dur: number, type: OscillatorType, gain = 0.04) {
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

  function boom(big: boolean) {
    if (!ac || !noise) return;
    const src = ac.createBufferSource();
    src.buffer = noise;
    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = big ? 420 : 900;
    const amp = ac.createGain();
    amp.gain.setValueAtTime(big ? 0.16 : 0.07, ac.currentTime);
    amp.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + (big ? 0.38 : 0.2));
    src.connect(filter);
    filter.connect(amp);
    amp.connect(ac.destination);
    src.start();
    src.stop(ac.currentTime + 0.4);
  }

  function wrap(px: number, py: number) {
    let nx = px;
    let ny = py;
    if (nx < 0) nx += W;
    if (nx >= W) nx -= W;
    if (ny < 0) ny += H;
    if (ny >= H) ny -= H;
    return { x: nx, y: ny };
  }

  function delta(a: number, b: number, span: number) {
    let d = a - b;
    if (d > span / 2) d -= span;
    if (d < -span / 2) d += span;
    return d;
  }

  function burst(px: number, py: number, color: string, n: number, speed: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.65);
      bits.push({ x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + Math.random() * 0.4, max: 0.75, color });
    }
    if (bits.length > 220) bits.splice(0, bits.length - 220);
    rings.push({ x: px, y: py, life: 0.38, max: 0.38, color });
    if (rings.length > 16) rings.shift();
  }

  function makeRock(size: number, px: number, py: number, pvx: number, pvy: number): Rock {
    const r = RAD[size] ?? 16;
    const pts: number[] = [];
    let seed = (seq * 97 + size * 13) >>> 0;
    for (let i = 0; i < 10; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const jag = 0.7 + (seed % 90) / 220;
      const a = (i / 10) * Math.PI * 2;
      pts.push(Math.cos(a) * r * jag, Math.sin(a) * r * jag);
    }
    return { id: seq++, x: px, y: py, vx: pvx, vy: pvy, size, r, spin: (Math.random() - 0.5) * 1.4, ang: Math.random() * 6, pts };
  }

  function edgeRock(size: number) {
    const edge = Math.floor(Math.random() * 4);
    const px = edge < 2 ? Math.random() * W : edge === 2 ? 30 : W - 30;
    const py = edge >= 2 ? Math.random() * H : edge === 0 ? 30 : H - 30;
    const ang = Math.random() * Math.PI * 2;
    const sp = 28 + wave * 6 + Math.random() * 30;
    rocks.push(makeRock(size, px, py, Math.cos(ang) * sp, Math.sin(ang) * sp));
  }

  function openWave() {
    const count = Math.min(7, 2 + wave);
    for (let i = 0; i < count; i++) edgeRock(3);
    saucerDue = wave >= 2;
    saucerIn = saucerDue ? 4 : 0;
    foe = null;
  }

  function nose() {
    return { fx: Math.cos(yaw), fy: -Math.sin(yaw) };
  }

  function shoot(kind: Weapon, ox: number, oy: number, ang: number, speed: number, life: number, pierce = false) {
    const c = Math.cos(ang);
    const s = -Math.sin(ang);
    shots.push({ x: ox + c * 18, y: oy + s * 18, vx: c * speed, vy: s * speed, life, r: kind === "burst" ? 7 : kind === "lance" ? 3 : 2.5, kind, pierce, hit: [] });
  }

  function fire() {
    const rate = rapidLeft > 0 ? 0.1 : weapon === "lance" ? 0.28 : weapon === "burst" ? 0.48 : 0.18;
    if (cool > 0 || shots.length > 48) return;
    cool = rate;
    const { fx, fy } = nose();
    const ang = Math.atan2(-fy, fx);
    if (weapon === "spread") {
      shoot("spread", x, y, ang - 0.28, 500, 0.72);
      shoot("spread", x, y, ang, 520, 0.72);
      shoot("spread", x, y, ang + 0.28, 500, 0.72);
      tone(760, 0.05, "square", 0.03);
    } else if (weapon === "lance") {
      shoot("lance", x, y, ang, 760, 0.42, true);
      tone(1240, 0.07, "sawtooth", 0.03);
    } else if (weapon === "burst") {
      shoot("burst", x, y, ang, 280, 0.55);
      tone(220, 0.08, "square", 0.04);
    } else {
      shoot("bolt", x, y, ang, 560, 0.7);
      tone(880, 0.04, "square", 0.028);
    }
  }

  function popBurst(shot: Shot) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      shots.push({ x: shot.x, y: shot.y, vx: Math.cos(a) * 260, vy: Math.sin(a) * 260, life: 0.32, r: 2.2, kind: "bolt", pierce: false, hit: [] });
    }
    burst(shot.x, shot.y, "#fbf000", 10, 160);
    boom(false);
  }

  function split(rock: Rock) {
    const pay = PAY[rock.size] ?? 1;
    score += pay;
    burst(rock.x, rock.y, rock.size === 1 ? "#ffffff" : "#fbf000", rock.size === 3 ? 18 : 12, 140 + rock.size * 20);
    shake = Math.max(shake, rock.size === 3 ? 8 : 4);
    boom(rock.size === 3);
    if (rock.size > 1 && rocks.length < 36) {
      for (let i = 0; i < 2; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 50 + Math.random() * 50;
        rocks.push(makeRock(rock.size - 1, rock.x, rock.y, rock.vx * 0.4 + Math.cos(a) * sp, rock.vy * 0.4 + Math.sin(a) * sp));
      }
    }
    if (rock.size >= 2 && Math.random() < 0.22) dropAt(rock.x, rock.y);
    emit();
  }

  function dropAt(px: number, py: number) {
    const roll = Math.random();
    const kind: Drop["kind"] = roll < 0.08 && lives < 4 ? "life" : roll < 0.28 ? "shield" : roll < 0.46 ? "rapid" : roll < 0.64 ? "spread" : roll < 0.82 ? "lance" : "burst";
    drops.push({ x: px, y: py, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, kind, life: 11 });
  }

  function killShip() {
    if (invuln > 0) return;
    if (shieldLeft > 0) {
      shieldLeft = 0;
      burst(x, y, "#fbf000", 14, 180);
      tone(520, 0.12, "triangle", 0.04);
      invuln = 0.6;
      emit();
      return;
    }
    burst(x, y, "#fbf000", 26, 220);
    burst(x, y, "#ffffff", 10, 120);
    boom(true);
    shake = 14;
    lives -= 1;
    vx = 0;
    vy = 0;
    emit();
    if (lives <= 0) {
      phase = "dead";
      emit();
      return;
    }
    respawn = 1.1;
  }

  function placeShip() {
    x = W / 2;
    y = H / 2;
    vx = 0;
    vy = 0;
    invuln = 2;
  }

  function hitRock(shot: Shot, rock: Rock) {
    if (shot.hit.includes(rock.id)) return false;
    const dx = delta(shot.x, rock.x, W);
    const dy = delta(shot.y, rock.y, H);
    return dx * dx + dy * dy < (rock.r + shot.r) * (rock.r + shot.r);
  }

  function step(dt: number) {
    for (const rock of rocks) {
      rock.x += rock.vx * dt;
      rock.y += rock.vy * dt;
      if (rock.x < 0) rock.x += W;
      else if (rock.x >= W) rock.x -= W;
      if (rock.y < 0) rock.y += H;
      else if (rock.y >= H) rock.y -= H;
      rock.ang += rock.spin * dt;
    }
    if (phase === "run" && respawn <= 0) {
      let steer = 0;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) steer += 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) steer -= 1;
      yaw += steer * 3.5 * dt;
      const { fx, fy } = nose();
      thrustOn = keys.has("KeyW") || keys.has("ArrowUp");
      if (thrustOn) {
        vx += fx * 340 * dt;
        vy += fy * 340 * dt;
        if (Math.random() < 0.7) bits.push({ x: x - fx * 14, y: y - fy * 14, vx: -fx * 80 + (Math.random() - 0.5) * 40, vy: -fy * 80 + (Math.random() - 0.5) * 40, life: 0.18, max: 0.18, color: "#fbf000" });
      }
      const drag = (keys.has("KeyS") || keys.has("ArrowDown") ? 2.4 : 0.45) * dt;
      const damp = Math.exp(-drag);
      vx *= damp;
      vy *= damp;
      const sp = Math.hypot(vx, vy);
      if (sp > 400) {
        vx = (vx / sp) * 400;
        vy = (vy / sp) * 400;
      }
      const moved = wrap(x + vx * dt, y + vy * dt);
      x = moved.x;
      y = moved.y;
      cool = Math.max(0, cool - dt);
      if (keys.has("Space") || keys.has("KeyJ")) fire();
      if (weaponLeft > 0) {
        weaponLeft -= dt;
        if (weaponLeft <= 0) {
          weapon = "bolt";
          emit();
        }
      }
      rapidLeft = Math.max(0, rapidLeft - dt);
      if (shieldLeft > 0) {
        shieldLeft -= dt;
        if (shieldLeft <= 0) emit();
      }
      invuln = Math.max(0, invuln - dt);
    } else {
      thrustOn = false;
      if (respawn > 0) {
        respawn -= dt;
        if (respawn <= 0 && phase === "run") placeShip();
      }
    }

    for (let i = shots.length - 1; i >= 0; i--) {
      const shot = shots[i]!;
      shot.life -= dt;
      const moved = wrap(shot.x + shot.vx * dt, shot.y + shot.vy * dt);
      shot.x = moved.x;
      shot.y = moved.y;
      if (shot.life <= 0) {
        if (shot.kind === "burst") popBurst(shot);
        shots.splice(i, 1);
      }
    }
    for (let i = foeShots.length - 1; i >= 0; i--) {
      const shot = foeShots[i]!;
      shot.life -= dt;
      const moved = wrap(shot.x + shot.vx * dt, shot.y + shot.vy * dt);
      shot.x = moved.x;
      shot.y = moved.y;
      if (shot.life <= 0) foeShots.splice(i, 1);
    }
    for (let i = bits.length - 1; i >= 0; i--) {
      const bit = bits[i]!;
      bit.life -= dt;
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      if (bit.life <= 0) bits.splice(i, 1);
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const ring = rings[i]!;
      ring.life -= dt;
      if (ring.life <= 0) rings.splice(i, 1);
    }
    for (const star of stars) {
      star.y += star.s * 12 * dt;
      if (star.y > H) star.y -= H;
    }
    for (const drop of drops) {
      const moved = wrap(drop.x + drop.vx * dt, drop.y + drop.vy * dt);
      drop.x = moved.x;
      drop.y = moved.y;
      drop.life -= dt;
    }
    for (let i = drops.length - 1; i >= 0; i--) if (drops[i]!.life <= 0) drops.splice(i, 1);

    if (phase !== "run") return;

    for (let s = shots.length - 1; s >= 0; s--) {
      const shot = shots[s]!;
      let spent = false;
      for (let r = rocks.length - 1; r >= 0; r--) {
        const rock = rocks[r]!;
        if (!hitRock(shot, rock)) continue;
        shot.hit.push(rock.id);
        rocks.splice(r, 1);
        split(rock);
        if (!shot.pierce) {
          spent = true;
          if (shot.kind === "burst") popBurst(shot);
          break;
        }
      }
      if (foe && !spent) {
        const dx = delta(shot.x, foe.x, W);
        const dy = delta(shot.y, foe.y, H);
        if (dx * dx + dy * dy < 18 * 18) {
          score += 8;
          burst(foe.x, foe.y, "#ffffff", 16, 180);
          boom(false);
          foe = null;
          emit();
          if (!shot.pierce) spent = true;
        }
      }
      if (spent) shots.splice(s, 1);
    }

    if (respawn <= 0) {
      for (let r = rocks.length - 1; r >= 0; r--) {
        const rock = rocks[r]!;
        const dx = delta(x, rock.x, W);
        const dy = delta(y, rock.y, H);
        if (dx * dx + dy * dy < (rock.r + 12) * (rock.r + 12)) {
          if (shieldLeft > 0 || invuln > 0) {
            if (shieldLeft > 0 && invuln <= 0) {
              rocks.splice(r, 1);
              split(rock);
              killShip();
            }
          } else {
            rocks.splice(r, 1);
            split(rock);
            killShip();
          }
          break;
        }
      }
      for (let i = drops.length - 1; i >= 0 && phase === "run"; i--) {
        const drop = drops[i]!;
        const dx = delta(x, drop.x, W);
        const dy = delta(y, drop.y, H);
        if (dx * dx + dy * dy > 26 * 26) continue;
        drops.splice(i, 1);
        if (drop.kind === "life") lives = Math.min(5, lives + 1);
        else if (drop.kind === "shield") shieldLeft = 7;
        else if (drop.kind === "rapid") rapidLeft = 9;
        else {
          weapon = drop.kind;
          weaponLeft = 14;
        }
        tone(660, 0.06, "triangle", 0.04);
        tone(990, 0.08, "triangle", 0.03);
        emit();
      }
      for (let i = foeShots.length - 1; i >= 0; i--) {
        const shot = foeShots[i]!;
        const dx = delta(shot.x, x, W);
        const dy = delta(shot.y, y, H);
        if (dx * dx + dy * dy < 14 * 14) {
          foeShots.splice(i, 1);
          killShip();
        }
      }
      if (foe) {
        const dx = delta(foe.x, x, W);
        const dy = delta(foe.y, y, H);
        if (dx * dx + dy * dy < 26 * 26) {
          foe = null;
          burst(x, y, "#ffffff", 12, 140);
          killShip();
        }
      }
    }

    if (foe && phase === "run") {
      foe.x += foe.vx * dt;
      foe.y += foe.vy * dt;
      if (foe.y < 40 || foe.y > H - 40) foe.vy *= -1;
      if ((foe.vx > 0 && foe.x > W + 24) || (foe.vx < 0 && foe.x < -24)) foe = null;
      else {
        foe.cool -= dt;
        if (foe.cool <= 0 && respawn <= 0) {
          foe.cool = 1.35;
          const aim = Math.atan2(y - foe.y, x - foe.x) + (Math.random() - 0.5) * 0.35;
          foeShots.push({ x: foe.x, y: foe.y, vx: Math.cos(aim) * 220, vy: Math.sin(aim) * 220, life: 2.2, r: 2.5, kind: "bolt", pierce: false, hit: [] });
          tone(180, 0.06, "square", 0.02);
        }
      }
    } else if (phase === "run" && saucerDue && !foe) {
      saucerIn -= dt;
      if (saucerIn <= 0) {
        const fromLeft = Math.random() < 0.5;
        foe = { x: fromLeft ? -20 : W + 20, y: 80 + Math.random() * (H - 160), vx: fromLeft ? 90 : -90, vy: (Math.random() - 0.5) * 40, cool: 0.8 };
        saucerDue = false;
        saucerIn = 0;
      }
    }

    if (phase === "run" && rocks.length === 0 && !foe && !saucerDue) {
      waveWait -= dt;
      if (waveWait <= 0) {
        score += 5;
        wave += 1;
        tone(520, 0.08, "triangle", 0.04);
        tone(780, 0.1, "triangle", 0.035);
        emit();
        openWave();
        waveWait = 1.15;
      }
    } else if (rocks.length > 0 || foe) {
      waveWait = 1.15;
    }
  }

  function draw() {
    const cssW = canvas.clientWidth || 1;
    const cssH = canvas.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.max(1, Math.floor(cssW * dpr));
    const bh = Math.max(1, Math.floor(cssH * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const scale = Math.min(cssW / W, cssH / H);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#000";
    g.fillRect(0, 0, bw, bh);
    g.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (cssW - W * scale) / 2, dpr * (cssH - H * scale) / 2);
    const jx = shake > 0 ? (Math.random() - 0.5) * shake : 0;
    const jy = shake > 0 ? (Math.random() - 0.5) * shake : 0;
    g.translate(jx, jy);
    g.fillStyle = "#3a3a3a";
    for (const star of stars) g.fillRect(star.x, star.y, star.s, star.s);

    for (const rock of rocks) {
      g.save();
      g.translate(rock.x, rock.y);
      g.rotate(rock.ang);
      g.beginPath();
      g.moveTo(rock.pts[0]!, rock.pts[1]!);
      for (let i = 2; i < rock.pts.length; i += 2) g.lineTo(rock.pts[i]!, rock.pts[i + 1]!);
      g.closePath();
      g.fillStyle = rock.size === 3 ? "#111" : "#000";
      g.strokeStyle = rock.size === 1 ? "#fff" : "#fbf000";
      g.lineWidth = 2;
      g.fill();
      g.stroke();
      g.restore();
    }

    for (const drop of drops) {
      g.save();
      g.translate(drop.x, drop.y);
      g.strokeStyle = "#fbf000";
      g.fillStyle = drop.kind === "lance" || drop.kind === "rapid" ? "#fff" : "#fbf000";
      g.lineWidth = 2;
      g.beginPath();
      g.rect(-11, -11, 22, 22);
      g.stroke();
      g.fill();
      g.fillStyle = "#111";
      g.font = "700 11px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      const label = drop.kind === "life" ? "+" : drop.kind === "shield" ? "O" : drop.kind === "rapid" ? "R" : drop.kind === "spread" ? "3" : drop.kind === "lance" ? "L" : "B";
      g.fillText(label, 0, 1);
      g.restore();
    }

    g.lineWidth = 2;
    for (const shot of shots) {
      g.strokeStyle = shot.kind === "lance" ? "#fff" : "#fbf000";
      g.beginPath();
      g.moveTo(shot.x, shot.y);
      const len = shot.kind === "lance" ? 22 : shot.kind === "burst" ? 0 : 10;
      if (len === 0) {
        g.fillStyle = "#fbf000";
        g.beginPath();
        g.arc(shot.x, shot.y, shot.r, 0, Math.PI * 2);
        g.fill();
      } else {
        const mag = Math.hypot(shot.vx, shot.vy) || 1;
        g.lineTo(shot.x - (shot.vx / mag) * len, shot.y - (shot.vy / mag) * len);
        g.stroke();
      }
    }
    g.strokeStyle = "#fff";
    for (const shot of foeShots) {
      g.beginPath();
      g.arc(shot.x, shot.y, 2.4, 0, Math.PI * 2);
      g.stroke();
    }

    if (foe) {
      g.save();
      g.translate(foe.x, foe.y);
      g.strokeStyle = "#fff";
      g.fillStyle = "#111";
      g.beginPath();
      g.moveTo(-16, 0);
      g.lineTo(-8, -7);
      g.lineTo(8, -7);
      g.lineTo(16, 0);
      g.lineTo(8, 7);
      g.lineTo(-8, 7);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }

    for (const bit of bits) {
      g.globalAlpha = Math.max(0, bit.life / bit.max);
      g.fillStyle = bit.color;
      g.fillRect(bit.x, bit.y, 3, 3);
    }
    g.globalAlpha = 1;
    for (const ring of rings) {
      const t = 1 - ring.life / ring.max;
      g.globalAlpha = Math.max(0, ring.life / ring.max);
      g.strokeStyle = ring.color;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(ring.x, ring.y, 6 + t * 42, 0, Math.PI * 2);
      g.stroke();
    }
    g.globalAlpha = 1;

    if (phase === "run" && respawn <= 0 && (invuln <= 0 || Math.floor(invuln * 12) % 2 === 0)) {
      const { fx, fy } = nose();
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(fy, fx));
      g.beginPath();
      g.moveTo(16, 0);
      g.lineTo(-12, 8);
      g.lineTo(-6, 0);
      g.lineTo(-12, -8);
      g.closePath();
      g.fillStyle = "#fbf000";
      g.fill();
      if (thrustOn) {
        g.beginPath();
        g.moveTo(-8, 0);
        g.lineTo(-18 - Math.random() * 6, 0);
        g.strokeStyle = "#fff";
        g.stroke();
      }
      if (shieldLeft > 0) {
        g.beginPath();
        g.arc(0, 0, 20, 0, Math.PI * 2);
        g.strokeStyle = "#fbf000";
        g.stroke();
      }
      g.restore();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  function frame(now: number) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    acc += dt;
    let guard = 0;
    while (acc >= 1 / 60 && guard < 5) {
      step(1 / 60);
      acc -= 1 / 60;
      guard += 1;
    }
    if (guard >= 5) acc = 0;
    shake = Math.max(0, shake - dt * 18);
    draw();
    raf = requestAnimationFrame(frame);
  }

  function onDown(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (["KeyA", "KeyD", "KeyW", "KeyS", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "KeyJ"].includes(e.code)) e.preventDefault();
    keys.add(e.code);
  }
  function onUp(e: KeyboardEvent) {
    keys.delete(e.code);
  }
  const onBlur = () => keys.clear();
  window.addEventListener("keydown", onDown);
  window.addEventListener("keyup", onUp);
  window.addEventListener("blur", onBlur);

  for (let i = 0; i < 4; i++) edgeRock(3);
  emit();
  raf = requestAnimationFrame(frame);

  window.__controlsTest = {
    getYaw: () => yaw,
    getSpeed: () => Math.hypot(vx, vy),
    getX: () => x,
    getRow: () => wave,
    getScore: () => score,
    getRocks: () => rocks.length,
    getLives: () => lives,
    getWeapon: () => weapon,
    setKeys: (codes) => {
      keys.clear();
      for (const code of codes) keys.add(code);
    },
    setSteer: () => undefined,
    ...(import.meta.env.DEV
      ? {
          wipe: () => {
            if (phase !== "run") return;
            lives = 1;
            shieldLeft = 0;
            invuln = 0;
            killShip();
          },
          grant: (kind: string) => {
            const allowed = ["spread", "lance", "burst", "rapid", "shield", "life"];
            if (!allowed.includes(kind) || phase !== "run") return;
            drops.push({ x, y, vx: 0, vy: 0, kind: kind as Drop["kind"], life: 5 });
          },
        }
      : {}),
  };

  return {
    start() {
      rocks.length = 0;
      shots.length = 0;
      drops.length = 0;
      bits.length = 0;
      rings.length = 0;
      foeShots.length = 0;
      foe = null;
      lives = 3;
      score = 0;
      wave = 1;
      weapon = "bolt";
      weaponLeft = 0;
      rapidLeft = 0;
      shieldLeft = 0;
      cool = 0;
      respawn = 0;
      waveWait = 1.2;
      yaw = Math.PI / 2;
      phase = "run";
      placeShip();
      openWave();
      emit();
      unlock();
    },
    hold(code) {
      keys.add(code);
    },
    release(code) {
      keys.delete(code);
    },
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
      if (window.__controlsTest?.getYaw) delete window.__controlsTest;
      ac?.close().catch(() => undefined);
    },
  };
}
