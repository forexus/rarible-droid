import * as THREE from 'three';
import { G, clamp, lerp } from './util.js';
import { TEAM_COLORS } from './levels.js';

const DOWN = new THREE.Vector3(0, -1, 0);
const _v = new THREE.Vector3();
const _o = new THREE.Vector3();
const _l = new THREE.Vector3();
const _pv = new THREE.Vector3();
const _q = new THREE.Vector3();

function brain(bot) {
  if (!bot.brain) {
    bot.brain = {
      lane: Math.random() * 2 - 1, wp: 0, react: 0, stuckT: 0, stuckPos: bot.pos.clone(), diveAt: false,
      think: 0, target: null, door: null, tried: new Set(), home: null, homeT: 0, mem: new Map(),
      decideT: 0, troll: 0, jumpCD: 0,
    };
  }
  return bot.brain;
}
export function resetBrain(bot) { bot.brain = null; }

function probe(x, y, z, drop = 4) {
  _o.set(x, y, z);
  const h = G.world.ray(_o, DOWN, drop);
  return h;
}

export function updateBot(bot, dt, L) {
  const b = brain(bot);
  const ctl = bot.ctl;
  ctl.jumpP = false; ctl.diveP = false; ctl.specialP = false; ctl.grab = false; ctl.jump = false;
  if (bot.out || bot.finished) { ctl.mx = ctl.mz = 0; return; }
  b.react -= dt; b.jumpCD -= dt; b.think -= dt;
  const skill = bot.skill;

  // ---- level goal ----
  let goal = null;
  if (G.roundActive) {
    if (L.type === 'race') goal = raceGoal(bot, b, L, dt);
    else if (L.type === 'survival') goal = survivalGoal(bot, b, L, dt);
    else if (L.type === 'hunt') goal = huntGoal(bot, b, L);
    else if (L.type === 'logic') goal = logicGoal(bot, b, L, dt);
    else if (L.type === 'team') goal = teamGoal(bot, b, L);
    else if (L.type === 'final') goal = finalGoal(bot, b, L, dt);
    else if (L.type === 'keys') goal = keysGoal(bot, b, L);
    else if (L.type === 'storm') goal = stormGoal(bot, b, L, dt);
  }
  if (!goal) { ctl.mx = ctl.mz = 0; return; }

  // detour to nearby pickups
  if (L.pickups.length && !goal.noDetour) {
    for (const p of L.pickups) {
      if (p.cd > 0) continue;
      const d = p.g.position.distanceTo(bot.pos);
      if (d < 6 && Math.abs(p.g.position.y - 1.1 - bot.pos.y) < 1.5 && (L.type !== 'race' || p.g.position.z > bot.pos.z + 0.5)) { goal.x = p.g.position.x; goal.z = p.g.position.z; break; }
    }
  }

  let dx = goal.x - bot.pos.x, dz = goal.z - bot.pos.z;
  // on a moving/rotating floor: run so that run + floor velocity points at the goal
  if (bot.grounded && L.type === 'race') {
    const gvx = bot.groundVel.x, gvz = bot.groundVel.z;
    if (gvx * gvx + gvz * gvz > 1) {
      const T = clamp(Math.hypot(dx, dz) / 8, 0.2, 0.9);
      dx -= gvx * T; dz -= gvz * T;
    }
  }
  const dist = Math.hypot(dx, dz);
  let spd = goal.speed ?? 1;
  if (dist < (goal.arrive ?? 0.6)) spd = 0;
  else if (dist < 2 && !goal.noSlow) spd *= clamp(dist / 2, 0.35, 1);
  if (dist > 0.001) { dx /= dist; dz /= dist; }
  spd *= L.type === 'race' ? 0.96 + 0.04 * skill : 0.9 + 0.1 * skill;
  if (goal.wait) spd = Math.min(spd, goal.waitSpeed ?? 0);

  // ---- hazard reactions ----
  if (L.avoid && bot.state === 'normal') {
    for (const c of L.avoid) {
      if (!c.enabled || !c.data) continue;
      if (c.center.distanceToSquared(bot.pos) > (c.radius + 4) ** 2) continue;
      _v.set(bot.pos.x, bot.pos.y + 0.6, bot.pos.z);
      _l.copy(_v).applyMatrix4(c.inv);
      const t = c.data.avoid;
      if (c.type === 'box') {
        const h = c.half;
        if (Math.abs(_l.x) > h.x + 0.8 || Math.abs(_l.y) > h.y + 1.6) continue;
        _q.set(clamp(_l.x, -h.x, h.x), 0, 0);
        c.pointVel(_q, 1 / 60, _pv);
        _q.applyMatrix4(c.M);
        _o.subVectors(_v, _q); _o.y = 0;
        const dd = _o.length();
        const rel = _pv.clone().sub(bot.vel); rel.y = 0;
        const closing = rel.dot(_o) / Math.max(0.01, dd);
        const tti = closing > 0.3 ? (dd - 0.7) / closing : 99;
        if (t === 'low' && tti < 0.28 + 0.12 * Math.random() && bot.grounded && b.react <= 0) {
          b.react = 0.25;
          if (Math.random() < 0.72 + 0.28 * skill) { ctl.jumpP = true; ctl.jump = true; }
        } else if (t === 'high' && tti < 0.4 && b.react <= 0) {
          b.react = 0.3;
          if (Math.random() < 0.72 + 0.28 * skill) ctl.diveP = true;
        }
      } else if (t === 'swing') {
        _o.subVectors(c.center, bot.pos); _o.y = 0;
        const dd = _o.length();
        if (dd < 4.5 && Math.random() < skill * 0.9) {
          c.pointVel(_q.set(0, 0, 0), 1 / 60, _pv);
          // ball heading toward my x? wait
          if (Math.sign(_pv.x) === Math.sign(bot.pos.x - c.center.x) || Math.abs(c.center.x - bot.pos.x) < 2) {
            if (c.center.z > bot.pos.z) spd *= 0.15;
          }
        }
      }
    }
  }

  // ---- terrain: gaps, steps, walls ----
  if (bot.grounded && bot.state === 'normal' && spd > 0.1) {
    const sp = Math.hypot(bot.vel.x - bot.groundVel.x, bot.vel.z - bot.groundVel.z);
    const ahead = 0.55 + sp * 0.06;
    const h = probe(bot.pos.x + dx * ahead, bot.pos.y + 1.4, bot.pos.z + dz * ahead, 4.5);
    const edge = !h || h.c.kind === 'hazard' || h.p.y < bot.pos.y - 2.2 || (h.c.data && h.c.data.tile && h.c.data.tile.state !== 'idle' && L.type === 'final' && false);
    if (edge) {
      let land = 0;
      for (const d of [1.6, 2.4, 3.2, 4.0, 4.8, 5.6, 6.4]) {
        // account for drift inherited from a moving platform
        const gx = bot.groundVel.x * 0.65, gz = bot.groundVel.z * 0.65;
        const lh = probe(bot.pos.x + dx * d + gx, bot.pos.y + 3, bot.pos.z + dz * d + gz, 8);
        if (lh && lh.n.y > 0.5 && lh.c.kind !== 'hazard' && lh.p.y < bot.pos.y + 1.5 && lh.p.y > bot.pos.y - 7) {
          const tile = lh.c.data && lh.c.data.tile;
          if (tile && tile.state !== 'idle') continue;
          land = d; break;
        }
      }
      if (land && b.jumpCD <= 0) {
        if (Math.random() < 0.75 + 0.25 * skill || land < 3) { ctl.jumpP = true; ctl.jump = true; b.diveAt = land > 5.0; b.jumpCD = 0.35; }
      } else if (!land) {
        if (L.type === 'race') {
          // hold the edge and slide sideways toward the goal line (e.g. waiting for a moving platform)
          const lx = goal.x - bot.pos.x;
          if (Math.abs(lx) > 0.35) {
            const side = probe(bot.pos.x + Math.sign(lx) * 0.8, bot.pos.y + 1.4, bot.pos.z, 4.5);
            if (side && side.c.kind !== 'hazard' && side.p.y > bot.pos.y - 1) { dx = Math.sign(lx); dz = 0; spd = 0.6; }
            else spd = 0;
          } else spd = 0;
        } else spd = goal.mustGo ? spd : 0;
        if (L.type === 'final' || L.type === 'survival' || L.type === 'hunt' || L.type === 'storm' || L.type === 'keys') { b.target = null; b.home = null; b.key = null; }
      }
    } else if (h && h.p.y > bot.pos.y + 0.35 && h.p.y < bot.pos.y + 1.6 && b.jumpCD <= 0) {
      ctl.jumpP = true; ctl.jump = true; b.jumpCD = 0.4;
    }
    if (bot.wall && Math.abs(bot.wallN.y) < 0.3 && (bot.wallN.x * dx + bot.wallN.z * dz) < -0.5 && b.jumpCD <= 0) {
      ctl.jumpP = true; ctl.jump = true; b.jumpCD = 0.5; b.mantle = 0.6;
    }
  }
  if (b.mantle > 0) { b.mantle -= dt; ctl.grab = true; }
  // airborne and touching a ledge: always try to catch it
  if (!bot.grounded && bot.wall) ctl.grab = true;
  if (!bot.grounded && bot.state === 'normal' && bot.vel.y < 2.5 && skill > 0.25) {
    // physics-based dive decision: will I make the next platform without diving?
    const vh = Math.hypot(bot.vel.x, bot.vel.z);
    const below = probe(bot.pos.x, bot.pos.y + 0.3, bot.pos.z, 12);
    const safeBelow = below && below.c.kind !== 'hazard' && bot.pos.y - below.p.y < 3;
    if (!safeBelow && vh > 0.5) {
      const ux = bot.vel.x / vh, uz = bot.vel.z / vh;
      let near = 0, top = 0;
      for (let d = 0.6; d <= 7; d += 0.4) {
        const lh = probe(bot.pos.x + ux * d, bot.pos.y + 1.2, bot.pos.z + uz * d, 6);
        if (lh && lh.c.kind !== 'hazard' && lh.n.y > 0.5 && lh.p.y < bot.pos.y + 0.6) { near = d; top = lh.p.y; break; }
      }
      if (near) {
        const g = 27, dh = bot.pos.y - top;
        const tFall = (bot.vel.y + Math.sqrt(Math.max(0, bot.vel.y * bot.vel.y + 2 * g * dh))) / g;
        const reach = vh * tFall;
        if (reach < near + 0.45 && bot.pos.y > top + 0.3 && Math.random() < 0.5 + 0.5 * skill) ctl.diveP = true;
      }
    }
  }
  b.diveAt = false;

  // ---- stuck detection ----
  b.stuckT += dt;
  if (b.stuckT > 1.4) {
    const moved = b.stuckPos.distanceTo(bot.pos);
    if (moved < 0.8 && spd > 0.3 && bot.state === 'normal') {
      ctl.jumpP = true; ctl.jump = true; b.mantle = 0.8;
      b.lane = Math.random() * 2 - 1;
      b.stuck = (b.stuck || 0) + 1;
      if (L.type !== 'race') b.target = null;
    } else b.stuck = 0;
    b.stuckT = 0; b.stuckPos.copy(bot.pos);
  }

  // ---- mischief: grabs & specials ----
  if (goal.grab) ctl.grab = true;
  if (b.troll > 0) { b.troll -= dt; ctl.grab = true; }
  else if (L.type === 'race' && Math.random() < 0.0015 * (1.2 - skill)) {
    for (const o of G.chars) if (o !== bot && !o.out && !o.finished && o.pos.distanceToSquared(bot.pos) < 2) { b.troll = 0.8 + Math.random(); break; }
  }
  if (bot.meter >= 1 && Math.random() < 0.03) {
    for (const o of G.chars) {
      if (o === bot || o.out || o.finished || (bot.team >= 0 && o.team === bot.team)) continue;
      if (o.pos.distanceToSquared(bot.pos) < 10) { ctl.specialP = true; break; }
    }
  }
  if (goal.dive && bot.state === 'normal' && b.react <= 0) { ctl.diveP = true; b.react = 0.8; }

  ctl.mx = dx * spd; ctl.mz = dz * spd;
}

// ---------------- per-round goals ----------------
function raceGoal(bot, b, L, dt) {
  const W = L.waypoints;
  while (b.wp > 0 && W[b.wp - 1].z > bot.pos.z + 3) b.wp--;
  while (b.wp < W.length - 1 && bot.pos.z > W[b.wp].z - 0.8 && (bot.grounded || bot.pos.z > W[b.wp].z + 1.5 || !(W[b.wp].options || W[b.wp].track))) {
    if (W[b.wp].doorRow && bot.pos.z < W[b.wp].z + 1) break;
    b.wp++; b.door = null;
  }
  const w = W[b.wp];
  let x;
  if (w.track) {
    // lead a moving platform: where will it be when I land?
    const vx = w.track.userData.vx || 0;
    x = w.track.position.x + w.x + vx * 0.55;
  } else if (w.options) {
    // stepping stones: choose the nearest stone in this row (re-pick only when the row changes)
    if (b.optRow !== w) { b.optRow = w; b.optX = w.options.reduce((a, c) => Math.abs(c - bot.pos.x) < Math.abs(a - bot.pos.x) ? c : a, w.options[0]); }
    x = b.optX;
  } else x = w.x + b.lane * w.w * 0.5;
  let z = w.z + 1;
  const res = { x, z, arrive: 0.1, noSlow: true, speed: w.track ? 0.68 : w.options ? 0.85 : 1 };
  // look ahead: blend toward the next waypoint when close, so bots don't zig-zag
  const nx = W[b.wp + 1];
  if (nx && !w.doorRow && !w.track && !w.options && !nx.track && !nx.options && !nx.doorRow && w.z - bot.pos.z < 3) {
    const k = clamp(1 - (w.z - bot.pos.z) / 3, 0, 0.6);
    res.x = lerp(x, nx.x + b.lane * nx.w * 0.5, k); res.z = lerp(z, nx.z, k);
  }
  // punchers: run in the lane the fist can't reach, and wait if caught on the wrong side
  if (L.punchers) {
    for (const pu of L.punchers) {
      if (pu.z < bot.pos.z - 1.6 || pu.z > bot.pos.z + 5) continue;
      const laneX = -pu.side * 2.1;
      res.x = laneX; res.z = pu.z + 2;
      const k = ((G.time + pu.ph) % pu.period) / pu.period;
      const danger = k < 0.66 || k > 0.94;
      if (Math.abs(bot.pos.x - laneX) > 0.6 && bot.pos.z < pu.z - 1.9) {
        // not in the safe lane yet: slide over, and hold short of the fist while it's dangerous
        if (danger) res.z = Math.min(res.z, pu.z - 2.8);
        else res.z = Math.min(res.z, bot.pos.z + 1.2);
      }
      break;
    }
  }
  // steer around bumper posts / pillars in my path
  if (!L.bumperCols) L.bumperCols = L.world.colliders.filter((c) => c.kind === 'bumper');
  {
    let ax = res.x - bot.pos.x, az = res.z - bot.pos.z; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    for (const c of L.bumperCols) {
      const ox = c.center.x - bot.pos.x, oz = c.center.z - bot.pos.z;
      if (Math.abs(c.center.y - bot.pos.y) > 3) continue;
      const along = ox * ax + oz * az;
      if (along < 0 || along > 4.5) continue;
      const lat = ox * az - oz * ax; // signed lateral offset
      const need = c.r + 1.0;
      if (Math.abs(lat) < need) {
        const sgn = lat > 0 ? -1 : 1;
        res.x = bot.pos.x + ax * along + az * sgn * (need + 0.4) * 1.0;
        res.z = bot.pos.z + az * along - ax * sgn * (need + 0.4) * 1.0;
        break;
      }
    }
  }
  // rolling balls on the slope: sidestep anything heading my way
  if (L.balls && L.balls.length) {
    let best = null, bd = 1e9;
    for (const bl of L.balls) {
      const dz2 = bl.pos.z - bot.pos.z;
      if (dz2 < -1 || dz2 > 11) continue;
      if (Math.abs(bl.pos.x - bot.pos.x) > bl.r + 1.4) continue;
      if (dz2 < bd) { bd = dz2; best = bl; }
    }
    if (best) { const sgn = Math.sign(bot.pos.x - best.pos.x) || (Math.random() < 0.5 ? -1 : 1); res.x = clamp(best.pos.x + sgn * (best.r + 2.2), -7.5, 7.5); res.z = bot.pos.z + 3; }
  }
  if (w.doorRow) {
    const row = w.doorRow;
    const broken = row.doors.filter((d) => d.broken);
    if (broken.length) {
      let best = broken[0];
      for (const d of broken) if (Math.abs(d.x - bot.pos.x) < Math.abs(best.x - bot.pos.x)) best = d;
      b.door = best;
    } else if (!b.door || b.tried.has(b.door)) {
      const options = row.doors.filter((d) => !b.tried.has(d));
      b.door = options.length ? options[(Math.random() * options.length) | 0] : row.doors[(Math.random() * row.doors.length) | 0];
    }
    x = b.door.x;
    z = row.z + 3;
    res.x = x; res.z = z;
    // line up in front of the door before pushing through (avoid snagging on pillars)
    if (Math.abs(bot.pos.x - x) > 0.8 && bot.pos.z > row.z - 3) { res.z = row.z - 2.6; }
    // blocked at a solid door?
    if (!b.door.broken && bot.pos.z > row.z - 1.6 && Math.abs(bot.pos.x - b.door.x) < 1.4) {
      b.doorPush = (b.doorPush || 0) + dt;
      if (b.doorPush > 0.35) { b.tried.add(b.door); b.door = null; b.doorPush = 0; }
    }
    if (bot.pos.z > row.z - 4 && bot.pos.z < row.z - 1.5 && Math.abs(bot.pos.x - x) < 1 && Math.random() < 0.03 * bot.skill) res.dive = true;
  }
  return res;
}

// Key Rush: head for a nearby key on my level; better bots pick the closest one more often.
function keysGoal(bot, b, L) {
  if (!b.key || b.keyGen !== b.key.gen || b.think <= 0) {
    b.think = 0.5 + Math.random();
    const opts = L.keys.filter((k) => k.hide <= 0 && Math.abs(k.spot.y - bot.pos.y) < 1.2)
      .map((k) => ({ k, d: k.g.position.distanceTo(bot.pos) })).sort((a, c) => a.d - c.d);
    const pick = opts[Math.min(opts.length - 1, Math.random() < bot.skill ? 0 : (Math.random() * 3) | 0)];
    b.key = pick ? pick.k : null; b.keyGen = b.key ? b.key.gen : 0;
  }
  if (!b.key) return { x: 0, z: 8, arrive: 3 };
  return { x: b.key.g.position.x, z: b.key.g.position.z, arrive: 0.2 };
}

// Meteor Storm: stand on a healthy tile, and move when a warning ring lands nearby.
function stormGoal(bot, b, L, dt) {
  b.homeT -= dt;
  const bad = (x, z) => L.warns.some((w) => w.until > L.elapsed && Math.hypot(w.x - x, w.z - z) < 4.4);
  const here = bad(bot.pos.x, bot.pos.z);
  if (here && b.dodge === undefined) b.dodge = (1 - bot.skill) * 0.7;
  if (b.dodge !== undefined) { b.dodge -= dt; if (b.dodge <= 0) { b.home = null; b.dodge = undefined; } }
  if (!b.home || b.homeT <= 0 || (b.homeTile && b.homeTile.state !== 'idle')) {
    const live = L.tiles.filter((t) => t.state === 'idle' && !bad(t.x, t.z));
    const near = live.sort((a, c) => Math.hypot(a.x - bot.pos.x, a.z - bot.pos.z) - Math.hypot(c.x - bot.pos.x, c.z - bot.pos.z)).slice(0, 4);
    const tl = near[(Math.random() * near.length) | 0];
    if (tl) { b.homeTile = tl; b.home = new THREE.Vector3(tl.x + (Math.random() - 0.5) * 3.6, 0, tl.z + (Math.random() - 0.5) * 3.6); }
    else b.home = new THREE.Vector3(bot.pos.x, 0, bot.pos.z);
    b.homeT = 2 + Math.random() * 3;
  }
  return { x: b.home.x, z: b.home.z, arrive: 0.8, speed: here ? 1 : 0.8 };
}

function survivalGoal(bot, b, L, dt) {
  b.homeT -= dt;
  if (!b.home || b.homeT <= 0) {
    const a = Math.random() * Math.PI * 2, r = 5 + Math.random() * 7;
    b.home = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r); b.homeT = 3 + Math.random() * 5;
  }
  return { x: b.home.x, z: b.home.z, arrive: 1.2, speed: 0.8 };
}

function huntGoal(bot, b, L) {
  if (!bot.hasTail) {
    if (!b.target || !b.target.hasTail || b.target.out || b.think <= 0) {
      b.think = 1.2 + Math.random();
      let best = null, bd = 1e9;
      for (const o of L.chars) {
        if (o === bot || !o.hasTail || o.out) continue;
        const d = o.pos.distanceTo(bot.pos) + (o.tailCD > 0 ? 6 : 0) + Math.random() * 4;
        if (d < bd) { bd = d; best = o; }
      }
      b.target = best;
    }
    const t = b.target;
    if (!t) return { x: 0, z: 0, arrive: 3 };
    const px = t.pos.x + t.vel.x * 0.35, pz = t.pos.z + t.vel.z * 0.35;
    const d = t.pos.distanceTo(bot.pos);
    const grab = d < 1.9 && t.tailCD <= 0;
    return { x: px, z: pz, arrive: 0.2, grab, dive: d > 2 && d < 3.2 && Math.random() < 0.01 * bot.skill, noDetour: d < 8 };
  }
  // flee
  let threat = null, td = 1e9;
  for (const o of L.chars) {
    if (o === bot || o.hasTail || o.out) continue;
    const d = o.pos.distanceTo(bot.pos);
    if (d < td) { td = d; threat = o; }
  }
  if (!threat || td > 11) {
    if (!b.home || bot.pos.distanceTo(b.home) < 2 || b.think <= 0) { b.think = 3; b.home = new THREE.Vector3((Math.random() - 0.5) * 30, 0, (Math.random() - 0.5) * 30); }
    return { x: b.home.x, z: b.home.z, speed: 0.75 };
  }
  _v.subVectors(bot.pos, threat.pos); _v.y = 0; _v.normalize();
  // bias toward centre so they don't flee into the goo
  const cx = -bot.pos.x * 0.06, cz = -bot.pos.z * 0.06;
  const side = Math.sin(G.time * 0.7 + bot.skill * 10) * 0.6;
  const fx = _v.x + cx - _v.z * side, fz = _v.z + cz + _v.x * side;
  return { x: bot.pos.x + fx * 5, z: bot.pos.z + fz * 5, arrive: 0.1, dive: td < 1.8 && Math.random() < 0.05 };
}

function logicGoal(bot, b, L, dt) {
  if (L.phase === 'show') {
    for (const t of L.tiles) if (!b.mem.has(t) || b.memCycle !== L.cycle) { if (Math.random() < 0.02 + 0.05 * bot.skill) b.mem.set(t, t.sym); }
    if (b.memCycle !== L.cycle) { b.mem = new Map(); b.memCycle = L.cycle; b.choice = null; b.delay = 0.3 + Math.random() * 1.3 * (1.3 - bot.skill); }
  }
  if (L.phase === 'target' || L.phase === 'drop') {
    b.delay -= dt;
    if (b.delay > 0) return { x: bot.pos.x, z: bot.pos.z, arrive: 5 };
    if (!b.choice) {
      const known = [...b.mem.entries()].filter(([t, s]) => s === L.target).map(([t]) => t);
      if (known.length) {
        known.sort((a, c) => Math.hypot(a.x - bot.pos.x, a.z - bot.pos.z) - Math.hypot(c.x - bot.pos.x, c.z - bot.pos.z));
        b.choice = known[0];
      } else if (Math.random() < 0.25 * bot.skill) {
        b.choice = L.tiles.filter((t) => t.sym === L.target)[0];
      } else b.choice = L.tiles[(Math.random() * L.tiles.length) | 0];
      b.off = new THREE.Vector3((Math.random() - 0.5) * 2.2, 0, (Math.random() - 0.5) * 2.2);
    }
    return { x: b.choice.x + b.off.x, z: b.choice.z + b.off.z, arrive: 0.5, mustGo: true, noDetour: true };
  }
  b.choice = null;
  if (!b.home || b.think <= 0) { b.think = 2 + Math.random() * 3; const t = L.tiles[(Math.random() * L.tiles.length) | 0]; b.home = new THREE.Vector3(t.x, 0, t.z); }
  return { x: b.home.x, z: b.home.z, arrive: 1.2, speed: 0.6, noDetour: true, mustGo: true };
}

function teamGoal(bot, b, L) {
  const ball = L.ball.pos;
  const attackX = bot.team === 0 ? L.W / 2 + 3 : -L.W / 2 - 3;
  const ownX = -attackX;
  const toGoal = new THREE.Vector3(attackX - ball.x, 0, -ball.z * 0.8).normalize();
  const ballNearOwn = Math.abs(ball.x - ownX) < 16;
  if (bot.role === 'defend' && !ballNearOwn) {
    const x = ownX * 0.72, z = clamp(ball.z * 0.6, -6, 6);
    return { x, z, arrive: 1, speed: 0.8 };
  }
  // get behind the ball
  const behind = new THREE.Vector3(ball.x - toGoal.x * (L.ball.r + 1.2), 0, ball.z - toGoal.z * (L.ball.r + 1.2));
  _v.subVectors(bot.pos, ball); _v.y = 0;
  const alignment = -_v.clone().normalize().dot(toGoal);
  const d = _v.length();
  if (alignment > 0.6 && d < L.ball.r + 3) {
    return { x: ball.x + toGoal.x * 2, z: ball.z + toGoal.z * 2, arrive: 0, mustGo: true, dive: d < L.ball.r + 2 && Math.random() < 0.04 * bot.skill, noDetour: true };
  }
  // circle around: offset sideways if in front of ball
  if (alignment < 0) {
    const side = new THREE.Vector3(-toGoal.z, 0, toGoal.x);
    if (side.dot(_v) < 0) side.negate();
    return { x: ball.x + side.x * (L.ball.r + 2.5) - toGoal.x * 2, z: ball.z + side.z * (L.ball.r + 2.5) - toGoal.z * 2, arrive: 0.3, noDetour: true };
  }
  return { x: behind.x, z: behind.z, arrive: 0.4 };
}

function finalGoal(bot, b, L, dt) {
  b.think -= dt;
  const layer = Math.round(-bot.pos.y / 9);
  const valid = (t) => t && t.state === 'idle' && t.layer === layer;
  if (!valid(b.target) || b.think <= 0 || Math.hypot(b.target.x - bot.pos.x, b.target.z - bot.pos.z) < 1) {
    b.think = 0.35 + Math.random() * 0.4;
    let best = null, bs = -1e9;
    for (const t of L.tiles) {
      if (!valid(t)) continue;
      const d = Math.hypot(t.x - bot.pos.x, t.z - bot.pos.z);
      if (d < 2.4 || d > 10) continue;
      let s = -Math.abs(d - 4.5) - Math.hypot(t.x, t.z) * 0.15 * (1 - bot.skill * 0.5) + Math.random() * 2;
      for (const o of L.chars) if (o !== bot && !o.out && Math.hypot(o.pos.x - t.x, o.pos.z - t.z) < 2.5) s -= 2;
      if (s > bs) { bs = s; best = t; }
    }
    b.target = best;
  }
  if (!b.target) return { x: -bot.pos.x * 0.2, z: -bot.pos.z * 0.2, arrive: 0.2, mustGo: true };
  return { x: b.target.x, z: b.target.z, arrive: 0.3, mustGo: false, noDetour: true };
}
