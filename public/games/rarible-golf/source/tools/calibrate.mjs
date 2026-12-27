// Fits the drag and lift numbers in physics.js to PGA Tour launch-monitor averages (ball speed, launch, spin -> carry, height, landing angle).
import { AERO, flatShot, MPH } from '../js/physics.js';
const T = [ // mph, launch, rpm, carry yd, max height yd, land angle
  ['DR', 171, 10.4, 2545, 282, 35, 39], ['3W', 162, 9.3, 3663, 249, 32, 44], ['5W', 156, 9.7, 4322, 236, 33, 48], ['HY', 149, 10.2, 4587, 231, 31, 49],
  ['5I', 135, 11.9, 5280, 199, 33, 50], ['6I', 130, 14.0, 6204, 188, 32, 50], ['7I', 123, 16.1, 7124, 176, 34, 51], ['8I', 118, 17.8, 8078, 164, 33, 51], ['9I', 112, 20.0, 8793, 152, 32, 52], ['PW', 104, 23.7, 9316, 142, 32, 52]];
const cost = () => T.reduce((s, r) => { const f = flatShot(r[1] * MPH, r[2], r[3]); return s + ((f.carry / .9144 - r[4]) / 4) ** 2 + ((f.apex / .9144 - r[5]) / 3) ** 2 + ((f.land - r[6]) / 4) ** 2; }, 0);
const keys = ['cd0', 'cd1', 'cl1', 'clp', 'clMax']; let step = Object.fromEntries(keys.map((k) => [k, AERO[k] * .2])), best = cost();
for (let it = 0; it < 60; it++) { let any = false; for (const k of keys) for (const s of [1, -1]) { const was = AERO[k]; AERO[k] = was + s * step[k]; const c = cost(); if (c < best) { best = c; any = true; } else AERO[k] = was; } if (!any) for (const k of keys) step[k] *= .5; }
console.log(best.toFixed(2), JSON.stringify(AERO));
for (const r of T) { const f = flatShot(r[1] * MPH, r[2], r[3]); console.log(r[0], 'carry', (f.carry / .9144).toFixed(0), r[4], 'apex', (f.apex / .9144).toFixed(0), r[5], 'land', f.land.toFixed(0), r[6], 't', f.time.toFixed(1)); }
