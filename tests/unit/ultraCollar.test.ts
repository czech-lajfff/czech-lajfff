import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { bodyOf } from '../../src/people/ultra/ultraAssets';
import { collarGeometry } from '../../src/people/ultra/ultraCollar';
import { Surface } from '../../src/people/ultra/ultraGuard';
import { extendSkeleton } from '../../src/people/ultra/ultraRig';
import { BONE } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

const load = async (id: string) => { const f = readFileSync(`public/people-ultra/${id}.glb`); return bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(f).buffer, '')); };
/** díl v póze: vrcholy po kostech */
function posed(g: THREE.BufferGeometry, skeleton: THREE.Skeleton): THREE.BufferGeometry {
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial()), p = g.getAttribute('position'), out = new Float32Array(p.count * 3), v = new THREE.Vector3();
  mesh.bind(skeleton, new THREE.Matrix4());
  for (let i = 0; i < p.count; i++) mesh.applyBoneTransform(i, v.fromBufferAttribute(p, i)).toArray(out, i * 3);
  const q = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(out, 3)).setIndex(g.getIndex());
  q.computeVertexNormals();
  return q;
}

describe('límec roláku', () => {
  it.each(BODIES.map((b, i) => [b.id, i] as const))('%s: kůže jím neprojde ani při otočené a skloněné hlavě', async (id, index) => {
    const body = await load(id), dims = bodyDims(index), k = dims.height / 1.78, g = collarGeometry(body, dims), skin = body.parts.get('skin')!;
    expect(g.getAttribute('position').array.every(Number.isFinite)).toBe(true);
    const w = g.getAttribute('skinWeight');
    for (let i = 0; i < w.count; i++) expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 4);
    g.computeBoundingBox();
    // sahá od výstřihu pod bradu, ale ne přes ni
    expect(g.boundingBox!.max.y - dims.neckY).toBeGreaterThan(0.05 * k); expect(g.boundingBox!.max.y).toBeLessThan(dims.chinY + 0.065 * k);
    expect(g.boundingBox!.max.x).toBeLessThan(0.11 * k);
    const bones = makeBones(dims), rig = extendSkeleton(bones, body.bones), root = new THREE.Group(); root.add(bones[BONE.PELVIS]);
    const mine = new Set<number>(); // kde už začínají ramena, kryje je oděv
    for (const [x, y] of [[0, 0], [0, 0.9], [0, -0.9], [0.4, 0], [-0.3, 0.4]]) {
      bones[BONE.HEAD].rotation.set(x, y, 0); root.updateMatrixWorld(true); rig.skeleton.update();
      const c = posed(g, rig.skeleton), s = posed(skin.geometry, rig.skeleton), hull = new Surface().add({ geometry: c, index: c.getIndex()!.array }, 0), flesh = new Surface().add({ geometry: s, index: skin.index }, 0);
      c.computeBoundingBox();
      const mid = dims.neckY + 0.022 * k;
      let through = 0, all = 0;
      const where: number[][] = [];
      for (let a = 0; a < 24; a++) for (const dy of [-0.006, 0, 0.008]) {
        const az = a / 24 * Math.PI * 2, z = (c.boundingBox!.max.z + c.boundingBox!.min.z) / 2, dir = [Math.sin(az), 0, Math.cos(az)] as const;
        const cloth = hull.far(0, mid + dy * k, z, ...dir, 0.14 * k), under = flesh.far(0, mid + dy * k, z, ...dir, 0.1 * k);
        const key = a * 100 + Math.round(dy * 1000);
        if (x === 0 && y === 0 && cloth > 0 && under < 0.075 * k) mine.add(key);
        if (cloth < 0 || !mine.has(key)) continue;
        all++; if (under > cloth + 0.003 * k) { through++; where.push([a, dy, +(under - cloth).toFixed(4)]); }
      }
      expect(all).toBeGreaterThan(30);
      // o méně než 3 mm se kůže v ohybu smí dotknout spodní vrstvy, překrývá ji přehnutá část
      expect(through, `${id} ${x} ${y} ${JSON.stringify(where)}`).toBeLessThanOrEqual(all * 0.03);
    }
  });
});
