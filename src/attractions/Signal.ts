// Říjnový festival světla (calendar.ts): večerní světelné projekce na fasády v centru. Plocha projekce se
// přichytí k nejbližší vysoké stěně budovy z OSM, vzor je procedurální shader (aditivní světlo), bez cizích děl.
import * as THREE from 'three';
import type { Attractions } from './Attractions';
import { LazySite, at, nearestWall } from './common';
import { signalActive } from './calendar';

/** body před fasádou (odkud se promítá): Národní muzeum, kostel sv. Ludmily, Rudolfinum, Obecní dům */
const SPOTS = [
  { name: 'Národní muzeum', ...at(50.07950, 14.43010), style: 0 },
  { name: 'Kostel sv. Ludmily', ...at(50.07560, 14.43690), style: 1 },
  { name: 'Rudolfinum', ...at(50.08995, 14.41620), style: 2 },
  { name: 'Obecní dům', ...at(50.08745, 14.42870), style: 3 },
];

export class Signal {
  private sites: LazySite[];
  private uTime = { value: 0 };
  /** počet postavených projekcí (testy) */
  get active(): number { return this.sites.filter((s) => s.obj).length; }

  constructor(private a: Attractions) {
    this.sites = SPOTS.map((s) => new LazySite(s.x, s.z, a.ctx.scene, () => this.build(s), 900, 1100));
  }

  get on(): boolean { return signalActive(this.a.day, this.a.hour) && this.a.night > 0.4; }

  private build(s: (typeof SPOTS)[number]): THREE.Object3D {
    const rings = this.a.deps.buildings.infosNear(s.x, s.z, 120).filter((b) => b.rec.h > 10).map((b) => b.rec.p);
    const w = nearestWall(s.x, s.z, rings, 60);
    const g = new THREE.Group();
    g.name = 'signal:' + s.name;
    if (!w) return g;
    const width = Math.min(w.len * 0.9, 34), height = 14;
    const y = this.a.ctx.collision.groundAt(w.x, w.z).y;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uStyle: { value: s.style } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec2 vUv; uniform float uTime; uniform float uStyle;
        vec3 hsv(float h, float s, float v) { vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }
        void main() {
          vec2 p = vUv * vec2(2.4, 1.0);
          float t = uTime;
          float v;
          if (uStyle < 0.5) v = 0.5 + 0.5 * sin(p.x * 18.0 - t * 2.0 + sin(p.y * 6.0 + t));
          else if (uStyle < 1.5) v = 0.5 + 0.5 * sin(length(p - vec2(1.2, 0.5)) * 30.0 - t * 3.0);
          else if (uStyle < 2.5) { vec2 q = floor(p * 10.0); v = step(0.6, fract(sin(dot(q, vec2(12.9898, 78.233)) + floor(t * 2.0)) * 43758.5453)); }
          else v = 0.5 + 0.5 * sin(atan(p.y - 0.5, p.x - 1.2) * 8.0 + t * 1.5) * cos(length(p) * 8.0 - t);
          float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x) * smoothstep(0.0, 0.1, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
          vec3 c = hsv(fract(p.x * 0.15 + t * 0.05 + uStyle * 0.25), 0.75, v);
          gl_FragColor = vec4(c * edge * 0.9, 1.0);
          #include <display_color>
        }`,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
    plane.position.set(w.x + w.nx * 0.35, y + 1.5 + height / 2, w.z + w.nz * 0.35);
    plane.rotation.y = Math.atan2(w.nx, w.nz);
    g.add(plane);
    return g;
  }

  update(dt: number): void {
    const a = this.a, p = a.ctx.player.pos, on = this.on;
    for (const s of this.sites) s.update(p.x, p.z, a.ready, on);
    if (on) this.uTime.value += dt;
  }
}
