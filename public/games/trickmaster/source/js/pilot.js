// Rides by itself: behind the menu and in the film. Picks a line, jumps on the crests, throws tricks it can land.
export class Pilot {
  constructor(r, c, skill = 0.9) { this.r = r; this.c = c; this.k = skill; this.p = null; this.i = { x: 0, y: 0, spin: 0, turbo: false, gas: true }; this.t = 0; }
  think(dt) {
    const r = this.r, i = this.i, R = Math.random; i.x = i.y = i.spin = 0; i.turbo = !r.air && r.turbo > 40 || r.boost && r.turbo > 10; this.t += dt; if (r.down) { this.p = null; return i; } if (r.sp >= 1) r.special();
    if (!r.air) { this.p = null; const g = this.c.things.filter((o) => ['ramp', 'ring', 'can'].includes(o.kind) && !o.got).map((o) => { const a = Math.atan2(o.x - r.x, o.z - r.z) - r.yaw; return { d: Math.hypot(o.x - r.x, o.z - r.z), a: Math.atan2(Math.sin(a), Math.cos(a)) }; }).filter((q) => Math.abs(q.a) < 0.7 && q.d > 6).sort((a, b) => a.d - b.d)[0]; if (g) i.x = Math.max(-1, Math.min(1, -g.a * 4)); else i.x = Math.sin(this.t * 0.5) * 0.35; if (!r.held && R() < 0.12) r.jump(true); if (r.held && r.charge > 0.75 && (r.vh < 2.5 && r.vh > -2 || R() < 0.01)) r.jump(false); return i; }
    if (!this.p) { const tl = r.vy * 2 / 12.2, m = R(), left = tl - 0.55, p = this.p = { f: 0, r: 0, s: 0, b: null }; if (left > 0.75) { if (m < 0.42) p.f = Math.min(2, Math.floor(left / 1.02)) * (R() < 0.65 ? 1 : -1); else if (m < 0.75) p.r = Math.min(3, Math.floor(left / 0.85)); else p.s = Math.floor(left / 0.5); } if (tl > 1.1 && R() < 0.85) { p.b = [R() < 0.5 ? 'g' : 's', 'nudlr'[Math.floor(R() * 5)]]; if (r.set === 3 && tl < 2) p.b = null; } }
    const p = this.p, w = (k, a, f) => k && Math.abs(a) < Math.abs(k) * f - f * 0.33; if (r.airT > 0.05) { if (w(p.f, r.fa, 360)) i.y = p.f > 0 ? -1 : 1; if (w(p.r, r.ra, 360)) i.x = 1; if (w(p.s, r.sa, 180)) i.spin = 1; } if (p.b && !p.bd && r.airT > 0.12) { r.press(...p.b); p.bd = 1; } if (p.bd && r.trick && !r.trick.t && (r.left ?? 9) < r.trick.d * 0.62 + 0.22) r.release(p.b[0]); return i;
  }
}
