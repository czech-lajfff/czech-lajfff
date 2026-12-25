// Pádlo kajaku a raftu ve scéně: model, místo vodáka a pěna s kapkami tam, kde je list právě ve vodě. Pohyb počítá paddleStroke.ts.
import * as THREE from 'three';
import type { PaddleRig } from '../player/paddlePose';
import { applyLampLight } from '../world/lampLight';
import { along, bladeDepth, PaddleStroke, type PaddleKind, type Vec } from './paddleStroke';

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4();

export class Paddling {
  readonly stroke: PaddleStroke;
  constructor(kind: PaddleKind, private readonly seat: Vec) { this.stroke = new PaddleStroke(kind); }

  /** postaví pádlo; list míří plochou proti směru tahu */
  apply(paddle: THREE.Object3D | undefined): void {
    if (!paddle) return;
    const { at, axis } = this.stroke.pose();
    // plocha listu míří dopředu; čím víc míří dopředu sama žerď (přesedání na raftu), tím víc leží list naplocho
    const along = axis[2] ** 4;
    X.fromArray(axis); Z.set(0, -along, 1 - axis[2] ** 2);
    Z.addScaledVector(X, -Z.dot(X)).normalize();
    Y.crossVectors(Z, X);
    paddle.position.fromArray(at);
    paddle.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
  }

  /** kde v lodi vodák sedí */
  get place(): Vec {
    const { kind, seat } = this.stroke;
    return kind === 'raft' ? [0.6 * (seat * (1.5 - 0.5 * seat * seat)), 0.5, this.seat[2]] : this.seat;
  }

  rig(): PaddleRig {
    const pose = this.stroke.pose(), at = this.place;
    const [l, r] = this.stroke.grips().map((d) => along(pose, d).map((v, i) => v - at[i]) as Vec);
    return { grips: [l, r], bench: this.stroke.kind === 'raft' ? this.stroke.seat : undefined };
  }
}

const COUNT = 96, FOAM = 0, DROP = 1;

/** Pěna na hladině a kapky z listu v jednom draw callu. Vzniká až s prvním záběrem. */
export class PaddleSplash {
  private readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  /** poloha a velikost; krytí, druh a semínko */
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly info = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly bits = Array.from({ length: COUNT }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0, size: 0, kind: FOAM, seed: 0 }));
  private next = 0;
  private readonly due = [0, 0];
  private readonly wet = [0, 0];
  private readonly p = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
    this.geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    this.geometry.setIndex([0, 2, 1, 0, 3, 2]);
    this.geometry.setAttribute('iAt', this.at); this.geometry.setAttribute('iInfo', this.info);
    const m = new THREE.MeshLambertMaterial({ color: '#eef4f4', transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iAt; attribute vec3 iInfo; varying vec3 vBit; varying vec2 vBitP;')
        // kapka se otáčí ke kameře, pěna leží na hladině
        .replace('#include <begin_vertex>', `vBit = iInfo; vBitP = position.xz;
vec3 transformed = iInfo.y > 0.5 ? iAt.xyz + (vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * position.x + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * position.z) * iAt.w : iAt.xyz + position * iAt.w;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBit; varying vec2 vBitP;')
        .replace('#include <color_fragment>', `#include <color_fragment>
float bitR = length(vBitP), bitA = atan(vBitP.y, vBitP.x);
float bitN = sin(bitA * 3.0 + vBit.z * 6.3) * 0.5 + sin(bitA * 7.0 - vBit.z * 11.0) * 0.3 + sin(vBitP.x * 13.0 + vBit.z * 9.0) * sin(vBitP.y * 11.0 - vBit.z * 5.0) * 0.6;
diffuseColor.a *= vBit.x * (vBit.y > 0.5 ? 1.0 - smoothstep(0.55, 1.0, bitR) : (1.0 - smoothstep(0.35, 0.95, bitR + bitN * 0.22)) * (0.55 + 0.45 * smoothstep(-0.3, 0.5, bitN)));`);
    };
    m.customProgramCacheKey = () => 'paddle-splash';
    applyLampLight(m, 'ground');
    this.mesh = new THREE.Mesh(this.geometry, m);
    this.mesh.name = 'paddle-splash'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** `root` = loď ve scéně, `water` = výška hladiny; proud `flow` odnáší pěnu s vodou */
  update(dt: number, stroke: PaddleStroke, root: THREE.Object3D, water: number, flow: { x: number; z: number }): void {
    if (dt <= 0) return;
    const pose = stroke.pose();
    root.updateMatrixWorld();
    stroke.blades(pose).forEach((blade, i) => {
      const depth = bladeDepth(blade, pose.axis), wet = depth > 0, p = this.p.fromArray(blade).applyMatrix4(root.matrixWorld);
      this.due[i] -= dt;
      if (wet && stroke.weight > 0.3) {
        if (!this.wet[i]) this.drops(p, water, 5, 1.1);
        if (this.due[i] <= 0) { this.due[i] = 0.06; this.add(FOAM, p.x, water + 0.012, p.z, 0.1 + 0.35 * Math.min(0.4, depth), 0.9); }
      } else if (this.wet[i]) this.drops(p, water, 4, 0.7);
      this.wet[i] = wet ? 1 : 0;
    });
    const a = this.at.array as Float32Array, k = this.info.array as Float32Array;
    let n = 0;
    for (const b of this.bits) {
      if ((b.age += dt) >= b.life) continue;
      const u = b.age / b.life;
      if (b.kind === DROP) { b.vy -= 9.81 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.y < water) { b.age = b.life; continue; } }
      else { b.x += flow.x * dt; b.z += flow.z * dt; b.y = water + 0.012; }
      a.set([b.x, b.y, b.z, b.kind === DROP ? b.size : b.size * (0.8 + 1.1 * u)], n * 4);
      k.set([b.kind === DROP ? 0.75 : 0.6 * (1 - u) * Math.min(1, u * 8), b.kind, b.seed], n * 3);
      n++;
    }
    this.geometry.instanceCount = n; this.mesh.visible = n > 0;
    if (n) for (const attr of [this.at, this.info]) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * attr.itemSize); attr.needsUpdate = true; }
  }

  private add(kind: number, x: number, y: number, z: number, size: number, life: number, vx = 0, vy = 0, vz = 0): void {
    Object.assign(this.bits[this.next++ % COUNT], { x, y, z, vx, vy, vz, size, life, kind, age: 0, seed: Math.random() });
  }
  private drops(p: THREE.Vector3, water: number, n: number, up: number): void {
    for (let i = 0; i < n; i++) this.add(DROP, p.x + (Math.random() - 0.5) * 0.16, water + 0.02, p.z + (Math.random() - 0.5) * 0.16, 0.008 + 0.01 * Math.random(), 0.5,
      (Math.random() - 0.5) * 0.9, up * (0.6 + 0.7 * Math.random()), (Math.random() - 0.5) * 0.9);
  }

  clear(): void { for (const b of this.bits) b.age = b.life; this.wet.fill(0); this.mesh.visible = false; }
}
