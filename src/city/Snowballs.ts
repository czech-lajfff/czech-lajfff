// Jediná dávka pro koule a jejich krátký rozpad, bez dalšího průchodu nebo stínu.
import * as THREE from 'three';
import type { PlacedPerson } from '../people/PlacePeople';
import type { Collision } from '../world/Collision';

const MAX_FLAKES = 48;
export const SNOWBALL_GRAVITY = 13;
export type Thrower = PlacedPerson | 'player' | null;
export interface Snowball { pos: THREE.Vector3; vel: THREE.Vector3; ttl: number; from: Thrower; size: number }
const G = SNOWBALL_GRAVITY;

export class Snowballs {
  active = 0;
  private readonly flakes: Snowball[] = [];
  private readonly points: THREE.Points;
  private readonly pos = new THREE.BufferAttribute(new Float32Array(3 * MAX_FLAKES), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly size = new THREE.BufferAttribute(new Float32Array(MAX_FLAKES), 1).setUsage(THREE.DynamicDrawUsage);
  private readonly old = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();

  constructor(game: { scene: THREE.Scene; collision: Collision }) {
    this.collision = game.collision;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.pos);
    g.setAttribute('aSize', this.size);
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 380 }, uColor: { value: new THREE.Color(0xe4f0ff) } }]),
      fog: true,
      vertexShader: `
        #include <fog_pars_vertex>
        attribute float aSize;
        uniform float uScale;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = clamp(aSize * uScale / max(0.1, -mvPosition.z), 1.0, 30.0);
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <fog_pars_fragment>
        uniform vec3 uColor;
        void main() {
          vec2 uv = gl_PointCoord * 2.0 - 1.0;
          float d = dot(uv, uv);
          if (d > 1.0) discard;
          gl_FragColor = vec4(uColor * (0.66 + 0.34 * sqrt(1.0 - d) - 0.14 * uv.y), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.name = 'winter-snowballs';
    this.points.frustumCulled = false;
    this.points.visible = false;
    game.scene.add(this.points);
  }

  private readonly collision: Collision;

  clear(): void {
    this.flakes.length = this.active = 0;
    this.points.visible = false;
  }

  add(pos: THREE.Vector3, vel: THREE.Vector3, ttl: number, from: Thrower, size = 0.17): void {
    if (this.flakes.length < MAX_FLAKES) this.flakes.push({ pos: pos.clone(), vel: vel.clone(), ttl, from, size });
  }

  update(dt: number, hitPerson: (f: Snowball, old: THREE.Vector3) => boolean): void {
    if (!this.flakes.length) { this.points.visible = false; this.active = 0; return; }
    const collision = this.collision;
    let n = 0;
    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i], p = f.pos;
      this.old.copy(p);
      p.addScaledVector(f.vel, dt);
      p.y -= 0.5 * G * dt * dt;
      f.vel.y -= G * dt;
      f.ttl -= dt;
      const d = Math.hypot(p.x - this.old.x, p.z - this.old.z);
      const wall = f.from && collision.rayDistance(this.old.x, this.old.z, p.x, p.z, p.y) < d - 0.001;
      const hit = f.from && !wall ? hitPerson(f, this.old) : null;
      const ground = collision.groundAt(p.x, p.z, Math.max(p.y, this.old.y));
      if (hit || wall || p.y < ground.level || f.ttl <= 0) {
        this.flakes.splice(i, 1);
        if (f.from && (wall || hit || p.y < ground.level)) {
          p.y = Math.max(p.y, ground.level + 0.09);
          this.burst(p);
        }
        continue;
      }
    }
    for (const f of this.flakes) {
      this.pos.setXYZ(n, f.pos.x, f.pos.y, f.pos.z);
      this.size.setX(n++, f.size);
    }
    this.pos.clearUpdateRanges(); this.pos.addUpdateRange(0, n * 3); this.pos.needsUpdate = true;
    this.size.clearUpdateRanges(); this.size.addUpdateRange(0, n); this.size.needsUpdate = true;
    this.points.geometry.setDrawRange(0, n);
    this.points.visible = n > 0;
    this.active = n;
  }

  private burst(p: THREE.Vector3): void {
    for (let i = 0; i < 6; i++) {
      const a = i * 2.39996 + p.x + p.z, v = 0.8 + (i % 3) * 0.65;
      this.add(p, this.velocity.set(Math.sin(a) * v, 1.1 + (i % 4) * 0.6, Math.cos(a) * v),
        0.24 + i * 0.027, null, 0.04);
    }
  }
}
