// Planet curvature. The 6 km playing field is flat for gameplay and collision, but everything is
// drawn wrapped onto a sphere of radius PLANET_R centred under the camera: near the player the bend is
// invisible, from altitude the island sits on a round planet with a real horizon.
import * as THREE from "three";

export const PLANET_R = 30000;

/** GLSL: bend a world-space position onto the planet (exact sphere, centred under the camera) */
export const CURVE_GLSL = /* glsl */ `
  vec4 rrCurve(vec4 wp) {
    const float R = ${PLANET_R.toFixed(1)};
    vec2 d = wp.xz - cameraPosition.xz;
    float dist = length(d);
    float th = dist / R;
    float rr = R + wp.y;
    float s = dist > 0.001 ? sin(th) / th : 1.0;
    wp.xz = cameraPosition.xz + d * (rr / R) * s;
    wp.y = rr * cos(th) - R;
    return wp;
  }
`;

let installed = false;
let saved: { common: string; project: string } | null = null;

/** patch every built-in material: project_vertex goes through rrCurve (shadow depth passes stay flat) */
export function installCurvature() {
  if (installed) return;
  installed = true;
  saved = { common: THREE.ShaderChunk.common, project: THREE.ShaderChunk.project_vertex };
  THREE.ShaderChunk.common = THREE.ShaderChunk.common + "\n" + CURVE_GLSL + "\n";
  THREE.ShaderChunk.project_vertex = /* glsl */ `
    vec4 mvPosition = vec4( transformed, 1.0 );
    #ifdef USE_BATCHING
      mvPosition = batchingMatrix * mvPosition;
    #endif
    #ifdef USE_INSTANCING
      mvPosition = instanceMatrix * mvPosition;
    #endif
    #if defined( DEPTH_PACKING ) || defined( RR_FLAT )
      mvPosition = modelViewMatrix * mvPosition;
    #else
      mvPosition = viewMatrix * rrCurve( modelMatrix * mvPosition );
    #endif
    gl_Position = projectionMatrix * mvPosition;
  `;
}

/** restore the stock chunks (the walk-around planet is a real sphere and must not be bent) */
export function uninstallCurvature() {
  if (!installed || !saved) return;
  THREE.ShaderChunk.common = saved.common;
  THREE.ShaderChunk.project_vertex = saved.project;
  installed = false;
}

/** world -> bent position on the CPU (for placing screen-space things over curved geometry) */
export function curvePoint(p: THREE.Vector3, cam: THREE.Vector3, out = new THREE.Vector3()) {
  const dx = p.x - cam.x, dz = p.z - cam.z;
  const dist = Math.hypot(dx, dz);
  const th = dist / PLANET_R;
  const rr = PLANET_R + p.y;
  const s = dist > 0.001 ? Math.sin(th) / th : 1;
  return out.set(cam.x + dx * (rr / PLANET_R) * s, rr * Math.cos(th) - PLANET_R, cam.z + dz * (rr / PLANET_R) * s);
}
