// The planet seen from orbit during the pod drop: ocean globe with continents and clouds, plus an
// atmosphere rim. It sits just under sea level on the same sphere the curvature shader bends the
// island and the ocean onto, so the local world and the globe line up.
import * as THREE from "three";
import { PLANET_R } from "./curve";
import { SUN_DIR } from "./environment";
import { shared } from "./materials";

const NOISE = /* glsl */ `
  float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float n3(vec3 p){ vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm3(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * n3(p); p *= 2.03; a *= 0.5; } return s; }
`;

export class Planet {
  readonly group = new THREE.Group();
  private globe: THREE.Mesh;
  private atmo: THREE.Mesh;
  private gmat: THREE.ShaderMaterial;
  private amat: THREE.ShaderMaterial;

  constructor() {
    this.gmat = new THREE.ShaderMaterial({
      uniforms: { uSun: { value: SUN_DIR }, uTime: shared.time, uFade: { value: 0 }, uOff: { value: new THREE.Vector2() } },
      transparent: true,
      depthWrite: true,
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vW;
        void main(){
          vN = normalize(position);
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun; uniform float uTime; uniform float uFade; uniform vec2 uOff;
        varying vec3 vN; varying vec3 vW;
        ${NOISE}
        void main(){
          // world-anchored direction (the sphere is re-centred under the camera every frame)
          float ax = uOff.x / ${PLANET_R.toFixed(1)}, az = uOff.y / ${PLANET_R.toFixed(1)};
          vec3 n = normalize(vN);
          vec3 d = n;
          d.xy = mat2(cos(ax), -sin(ax), sin(ax), cos(ax)) * d.xy;
          d.zy = mat2(cos(az), -sin(az), sin(az), cos(az)) * d.zy;
          // continents (kept away from the north pole, where Rarible Isle is)
          float c = fbm3(d * 3.2 + 7.0);
          float polar = smoothstep(0.86, 0.97, d.y);
          float land = smoothstep(0.56, 0.6, c) * (1.0 - polar);
          float hgt = fbm3(d * 14.0);
          vec3 ocean = mix(vec3(0.02, 0.10, 0.22), vec3(0.04, 0.28, 0.42), smoothstep(0.35, 0.56, c));
          vec3 ground = mix(vec3(0.20, 0.36, 0.14), vec3(0.55, 0.47, 0.30), smoothstep(0.45, 0.7, hgt));
          ground = mix(ground, vec3(0.85, 0.86, 0.88), smoothstep(0.7, 0.85, abs(d.y)) * 0.0 + smoothstep(0.72, 0.8, hgt) * 0.4);
          vec3 col = mix(ocean, ground, land);
          // clouds drift slowly
          vec3 cd = d * 5.0 + vec3(uTime * 0.004, 0.0, uTime * 0.002);
          float cl = smoothstep(0.52, 0.78, fbm3(cd) * 0.75 + fbm3(cd * 3.0) * 0.35);
          vec3 v = normalize(cameraPosition - vW);
          float lit = clamp(dot(n, uSun) * 0.9 + 0.25, 0.08, 1.0);
          vec3 h = normalize(uSun + v);
          float spec = pow(max(dot(n, h), 0.0), 120.0) * (1.0 - land) * (1.0 - cl);
          col = col * lit + vec3(1.0, 0.85, 0.6) * spec * 1.4;
          col = mix(col, vec3(0.96, 0.97, 1.0) * (0.35 + 0.75 * lit), cl * 0.92);
          // atmospheric haze toward the limb
          float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
          col = mix(col, vec3(0.45, 0.68, 0.95) * (0.3 + lit), fr * 0.75);
          gl_FragColor = vec4(col, uFade);
        }`,
    });
    this.globe = new THREE.Mesh(new THREE.SphereGeometry(PLANET_R - 45, 128, 64), this.gmat);
    this.globe.frustumCulled = false;
    this.globe.renderOrder = 1;

    this.amat = new THREE.ShaderMaterial({
      uniforms: { uSun: { value: SUN_DIR }, uFade: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vW;
        void main(){ vN = normalize(position); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun; uniform float uFade; varying vec3 vN; varying vec3 vW;
        void main(){
          vec3 v = normalize(vW - cameraPosition);
          float rim = pow(clamp(1.0 + dot(v, normalize(vN)) * 1.0, 0.0, 1.0), 6.0);
          float lit = clamp(dot(normalize(vN), uSun) + 0.35, 0.0, 1.0);
          vec3 c = mix(vec3(0.25, 0.55, 1.0), vec3(1.0, 0.75, 0.5), pow(lit, 6.0) * 0.4);
          gl_FragColor = vec4(c * rim * lit * 1.6 * uFade, 1.0);
        }`,
    });
    this.atmo = new THREE.Mesh(new THREE.SphereGeometry(PLANET_R * 1.035, 96, 48), this.amat);
    this.atmo.frustumCulled = false;
    this.atmo.renderOrder = 0;
    this.group.add(this.globe, this.atmo);
  }

  /** fade in above ~1.2 km, re-centre under the camera */
  update(cam: THREE.Vector3) {
    const f = THREE.MathUtils.smoothstep(cam.y, 1200, 3500);
    this.group.visible = f > 0.001;
    this.gmat.uniforms.uFade.value = f;
    this.amat.uniforms.uFade.value = THREE.MathUtils.smoothstep(cam.y, 4000, 16000);
    this.group.position.set(cam.x, -PLANET_R, cam.z);
    this.gmat.uniforms.uOff.value.set(cam.x, cam.z);
  }
}
