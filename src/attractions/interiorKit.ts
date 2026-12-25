import * as THREE from 'three';
import { InteriorCollision, type BuiltInterior, type InteriorSpot } from '../interiors/Interiors';
import { part, mergeParts, vcMaterial } from './common';
import { t, type TKey } from '../i18n';

interface Box { x0: number; z0: number; x1: number; z1: number }

type V3 = [number, number, number];

/** stavebnice interiéru: díly se slučují do jednoho meshe, kolizní boxy a interakční body */
export class Kit {
  readonly scene = new THREE.Scene();
  readonly parts: THREE.BufferGeometry[] = [];
  readonly glow: THREE.BufferGeometry[] = [];
  readonly boxes: Box[] = [];
  readonly spots: InteriorSpot[] = [];
  constructor(readonly room: Box, bg = '#14110e') { this.scene.background = new THREE.Color(bg); }
  box(w: number, h: number, d: number, pos: V3, color: string, solid = false, rotY = 0): void {
    this.parts.push(part(new THREE.BoxGeometry(w, h, d), { color, pos, rot: [0, rotY, 0] }));
    if (solid) {
      const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
      const hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2;
      this.boxes.push({ x0: pos[0] - hw, z0: pos[2] - hd, x1: pos[0] + hw, z1: pos[2] + hd });
    }
  }
  geo(g: THREE.BufferGeometry, pos: V3, color: string, rot: V3 = [0, 0, 0], scale?: V3, glow = false): void {
    (glow ? this.glow : this.parts).push(part(g, { color, pos, rot, scale }));
  }
  solid(x0: number, z0: number, x1: number, z1: number): void { this.boxes.push({ x0, z0, x1, z1 }); }
  /** label je klíč slovníku; překládá se až při zobrazení (i po přepnutí jazyka) */
  spot(x: number, z: number, label: TKey | (() => string), action: () => void): void { this.spots.push({ x, z, label: typeof label === 'function' ? label : () => t(label), action }); }
  /** podlaha, strop a stěny místnosti */
  shell(h: number, floor: string, wall: string, ceil: string): void {
    const r = this.room, w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    this.box(w, 0.1, d, [cx, -0.05, cz], floor);
    this.box(w, 0.1, d, [cx, h + 0.05, cz], ceil);
    this.box(w, h, 0.2, [cx, h / 2, r.z0 - 0.1], wall);
    this.box(w, h, 0.2, [cx, h / 2, r.z1 + 0.1], wall);
    this.box(0.2, h, d, [r.x0 - 0.1, h / 2, cz], wall);
    this.box(0.2, h, d, [r.x1 + 0.1, h / 2, cz], wall);
  }
  finish(spawn: { x: number; z: number }, rough = 0.85): BuiltInterior {
    if (this.parts.length) { const m = new THREE.Mesh(mergeParts(this.parts), vcMaterial(rough, { side: THREE.DoubleSide })); m.receiveShadow = true; this.scene.add(m); }
    if (this.glow.length) this.scene.add(new THREE.Mesh(mergeParts(this.glow), new THREE.MeshBasicMaterial({ vertexColors: true })));
    return { scene: this.scene, collision: new InteriorCollision(this.room, this.boxes), spots: this.spots, spawn };
  }
}
