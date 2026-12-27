// Čelní zdi Karlova mostu: kolmý paprsek mezi obloukem (nebo zemí) a římsou narazí do zdi i ve stycích pilířů,
// oblouků a plného zdiva, a to v běžném i podrobném modelu; volný otvor oblouku nezastaví nic.
import { inStages } from '../lib/inStages';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { bridge } from '../../src/world/ultra/landmarks/bridge';
import { readRiver } from '../../tools/lib/river-files.mjs';

const base = decodeBase(readFileSync('public/data/world/base.bin')), terrain = new Terrain(decodeTerrain(readFileSync('public/data/terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain), body = bridges.charlesBody!, { p, heights, hw, arches, piers, solids } = body, cum = [0];
for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
const L = cum[cum.length - 1];
const line = (s: number) => {
  let i = 0; while (i < cum.length - 2 && cum[i + 1] < s) i++;
  const l = cum[i + 1] - cum[i], t = (s - cum[i]) / l, ax = (p[i * 2 + 2] - p[i * 2]) / l, az = (p[i * 2 + 3] - p[i * 2 + 1]) / l;
  return { x: p[i * 2] + ax * l * t, z: p[i * 2 + 1] + az * l * t, ax, az, y: heights[i] + (heights[i + 1] - heights[i]) * t };
};

/** trojúhelníky u mostu po metrech osy x */
class Faces {
  private cells = new Map<number, number[]>(); private pos: number[] = [];
  add(position: ArrayLike<number>, index: ArrayLike<number>): void {
    for (let t = 0; t + 2 < index.length; t += 3) {
      const v = [0, 1, 2].map((k) => index[t + k] * 3), xs = v.map((i) => position[i]), lo = Math.min(...xs), hi = Math.max(...xs);
      if (hi < -1025 || lo > -480) continue;
      const at = this.pos.length; for (const i of v) this.pos.push(position[i], position[i + 1], position[i + 2]);
      for (let k = Math.floor(lo - 0.1); k <= Math.floor(hi + 0.1); k++) { if (!this.cells.has(k)) this.cells.set(k, []); this.cells.get(k)!.push(at); }
    }
  }
  /** vzdálenost první přivrácené plochy na dráze `reach` */
  hit(o: THREE.Vector3, d: THREE.Vector3, reach: number): number {
    const ray = new THREE.Ray(o, d), v = [0, 1, 2].map(() => new THREE.Vector3()), q = new THREE.Vector3(), x1 = o.x + d.x * reach, seen = new Set<number>(); let best = Infinity;
    for (let k = Math.floor(Math.min(o.x, x1)); k <= Math.floor(Math.max(o.x, x1)); k++) for (const t of this.cells.get(k) ?? []) {
      // Vodorovný paprsek může zasáhnout jen trojúhelník ve své výšce.
      const a = this.pos[t + 1], b = this.pos[t + 4], c = this.pos[t + 7];
      if (!d.y && (o.y < Math.min(a, b, c) - 1e-6 || o.y > Math.max(a, b, c) + 1e-6)) continue;
      if (seen.has(t)) continue;
      seen.add(t);
      v.forEach((w, i) => w.fromArray(this.pos, t + i * 3)); if (ray.intersectTriangle(v[0], v[1], v[2], true, q)) best = Math.min(best, q.distanceTo(o));
    }
    return best;
  }
}
const plain = new Faces(), ultra = new Faces();
bridges.group.updateMatrixWorld(true);
bridges.group.traverse((o) => {
  const g = (o as THREE.Mesh).geometry; if (!(o as THREE.Mesh).isMesh || !g.getAttribute('position')) return;
  const a = g.getAttribute('position').array; plain.add(a, g.getIndex()?.array ?? Uint32Array.from({ length: a.length / 3 }, (_, i) => i));
});
{ const m = new Mason(0); bridge(m, body); const g = m.pack().base!; ultra.add(g.position, g.index); }

const arch = (s: number) => { const a = arches.find((q) => s > q.s[0] && s < q.s[q.s.length - 1]); if (!a) return null; let i = 0; while (a.s[i + 1] < s) i++; return a.y[i] + (a.y[i + 1] - a.y[i]) * (s - a.s[i]) / (a.s[i + 1] - a.s[i]); };
const joints = [...arches.flatMap((a) => [a.s[0], a.s[a.s.length - 1]]), ...piers.flatMap((q) => [q.from, q.to, q.s - 3.2, q.s + 3.2]), ...solids.flatMap((w) => [w.s0, w.s1])];
const stations = [...joints.flatMap((s) => [-0.6, -0.3, -0.06, 0.06, 0.3, 0.6].map((d) => s + d)), ...Array.from({ length: Math.floor(L / 2) }, (_, i) => i * 2 + 0.7)].filter((s) => s > 0.3 && s < L - 0.3).sort((a, b) => a - b);

describe('čela Karlova mostu', () => {
  for (const [name, faces] of [['běžný', plain], ['podrobný', ultra]] as const) inStages(`${name} model nemá mezi římsou a obloukem díru`, 2, function* () {
    const holes: string[] = []; let rays = 0;
    for (const side of [1, -1]) {
      if (side === -1) yield;
      for (const [i, s] of stations.entries()) {
        if (i === Math.floor(stations.length / 2)) yield;
        const q = line(s), low = arch(s), nx = -q.az * side, nz = q.ax * side, x = q.x + nx * hw, z = q.z + nz * hw;
        const ground = terrain.isWater(x, z) ? terrain.waterLevelAt(x, z) : Math.max(terrain.heightAt(x, z), terrain.heightAt(q.x, q.z));
        for (let y = low === null ? ground + 0.1 : low + 0.12; y < q.y - 0.36; y += 0.25) {
          rays++; if (faces.hit(new THREE.Vector3(q.x + nx * (hw + 9), y, q.z + nz * (hw + 9)), new THREE.Vector3(-nx, 0, -nz), 9.4) > 9.4) holes.push(`strana ${side}, ${s.toFixed(2)} m, ${(y - q.y).toFixed(2)} m pod deskou`);
        }
      }
    }
    expect(rays).toBeGreaterThan(5000); expect(holes).toEqual([]);
  }, { halves: true });
  it('podrobný model nechává otvory oblouků volné jako běžný', () => {
    const blocked: string[] = [];
    for (const a of arches) for (const f of [0.15, 0.3, 0.5, 0.7, 0.85]) {
      const s = a.s[0] + (a.s[a.s.length - 1] - a.s[0]) * f, q = line(s), y = arch(s)! - 0.5;
      for (const side of [1, -1]) { const nx = -q.az * side, nz = q.ax * side, o = new THREE.Vector3(q.x + nx * (hw + 9), y, q.z + nz * (hw + 9)), d = new THREE.Vector3(-nx, 0, -nz), reach = 18 + hw * 2 - 9; if (ultra.hit(o, d, reach) < reach && plain.hit(o, d, reach) >= reach) blocked.push(`${s.toFixed(1)} m strana ${side}`); }
    }
    expect(blocked).toEqual([]);
  });
});
