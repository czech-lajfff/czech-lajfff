import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import { bodyOf, maskedGeometry } from '../../src/people/ultra/ultraAssets';
import { collarMesh } from '../../src/people/ultra/ultraCollar';
import { frontEdge, frontGap } from '../../src/people/ultra/ultraMaterials';
import { extendSkeleton } from '../../src/people/ultra/ultraRig';
import { tuckUnderScarf } from '../../src/people/ultra/ultraTuck';
import { BONE } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

const load = async (id: string) => { const f = readFileSync(`public/people-ultra/${id}.glb`); return bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(f).buffer, '')); };
/** trojúhelníky dílu v póze */
function posed(g: THREE.BufferGeometry, skeleton: THREE.Skeleton): THREE.BufferGeometry {
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial()), p = g.getAttribute('position'), out = new Float32Array(p.count * 3), v = new THREE.Vector3();
  mesh.bind(skeleton, new THREE.Matrix4());
  for (let i = 0; i < p.count; i++) mesh.applyBoneTransform(i, v.fromBufferAttribute(p, i)).toArray(out, i * 3);
  const q = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(out, 3)).setIndex(g.getIndex());
  q.computeVertexNormals();
  return q;
}

describe('oděv pod šálou', () => {
  for (const [index, { id }] of BODIES.entries()) preparedTest(`${id}: límec ani klopy šálou neprorážejí`, 4, async function* () {
    const body = await load(id), dims = bodyDims(index), k = dims.height / 1.78, sh = body.bones[BONE.L_UPPER_ARM][1], scarf = body.parts.get('scarf')!;
    const bones = makeBones(dims), rig = extendSkeleton(bones, body.bones), root = new THREE.Group(); root.add(bones[BONE.PELVIS]);
    const rest = scarf.geometry.getAttribute('position'), used = [...new Set<number>(Array.from(scarf.index))].filter((_, i) => i % 3 === 0);
    const s = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(scarf.geometry.attributes)) s.setAttribute(n, a); s.setIndex(Array.from(scarf.index));
    for (const name of ['jacket', 'shirt']) {
      const g = maskedGeometry(id, name, body.parts.get(name)!, 0), t = tuckUnderScarf(g, scarf, sh, k);
      expect(tuckUnderScarf(g, scarf, sh, k)).toBe(t);
      let moved = 0, inner = 0;
      const a = g.getAttribute('position'), b = t.getAttribute('position'), meta = g.getAttribute('aMeta');
      for (let i = 0; i < a.count; i++) {
        const d = Math.hypot(a.getX(i) - b.getX(i), a.getY(i) - b.getY(i), a.getZ(i) - b.getZ(i));
        if (Math.round(meta.getX(i)) === PART.DETAIL) inner = Math.max(inner, d); else moved = Math.max(moved, d);
      }
      // vnitřní díl svršku leží o 2 cm hlouběji než předek, aby jím neprorážel
      expect(moved).toBeGreaterThan(0.005); expect(moved).toBeLessThan(0.045); expect(inner).toBeLessThan(0.065);
      for (const [x, y] of [[0, 0], [0.2, 0.6]]) {
        yield;
        bones[BONE.HEAD].rotation.set(x, y, 0); root.updateMatrixWorld(true); rig.skeleton.update();
        const cloth = posed(s, rig.skeleton), cp = cloth.getAttribute('position'), cn = cloth.getAttribute('normal');
        const through = (q: THREE.BufferGeometry) => {
          const m = new THREE.Mesh(posed(q, rig.skeleton), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3();
          m.geometry.setIndex([...q.getIndex()!.array].filter((_, i, all) => { const c = i - i % 3; return [0, 1, 2].some((e) => a.getY(all[c + e]) > sh - 0.15 * k); }));
          let n = 0;
          for (const i of used) {
            if (rest.getY(i) < sh - 0.09 * k) continue;
            d.fromBufferAttribute(cn, i).normalize(); o.fromBufferAttribute(cp, i);
            if (d.x * o.x + d.y * (rest.getY(i) - sh + 0.06 * k) + d.z * (o.z - 0.02 * k) < 0.35 * Math.hypot(o.x, rest.getY(i) - sh + 0.06 * k, o.z - 0.02 * k)) continue;
            ray.set(o.addScaledVector(d, 5e-4), d); ray.far = 0.012 * k;
            if (ray.intersectObject(m).length) n++;
          }
          return n;
        };
        const before = through(g), after = through(t);
        expect(after, `${name} ${x}/${y}: ${before} → ${after}`).toBeLessThanOrEqual(Math.max(5, before * 0.35));
      }
    }
  });
});

describe('šála', () => {
  it.each(BODIES.map((b) => b.id))('%s: smyčka i cípy mají zavřené konce', async (id) => {
    const scarf = (await load(id)).parts.get('scarf')!, p = scarf.geometry.getAttribute('position'), key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 2e4)).join();
    const edges = new Set<string>(); let open = 0;
    for (let t = 0; t < scarf.index.length; t += 3) for (let c = 0; c < 3; c++) edges.add(`${key(scarf.index[t + c])}|${key(scarf.index[t + (c + 1) % 3])}`);
    for (const e of edges) { const [a, b] = e.split('|'); if (a !== b && !edges.has(`${b}|${a}`)) open++; }
    expect(open).toBe(0);
  });
});

describe('klopy pod šálou', () => {
  it.each(['man', 'woman', 'senior-man', 'senior-woman'])('%s: ve výstřihu nad šálou nechybí předek kabátu', async (id) => {
    const body = await load(id), sh = body.bones[BONE.L_UPPER_ARM][1], k = sh / 1.459, g = maskedGeometry(id, 'coat', body.parts.get('coat')!, 0), t = tuckUnderScarf(g, body.parts.get('scarf')!, sh, k), p = g.getAttribute('position');
    const high = (q: THREE.BufferGeometry) => { const x = q.getIndex()!.array; let n = 0; for (let i = 0; i < x.length; i += 3) if ([0, 1, 2].some((c) => p.getY(x[i + c]) > sh + 0.035 * k)) n++; return n; };
    expect(high(g)).toBeGreaterThan(20); expect(high(t)).toBe(high(g));
  });
  it('límec roláku bez údajů o dílech projde také', async () => {
    const body = await load('man'), dims = bodyDims(0), g = collarMesh('man', body, dims, 0xffffff).geometry;
    expect(g.getAttribute('aMeta')).toBeUndefined();
    expect(tuckUnderScarf(g, body.parts.get('scarf')!, body.bones[BONE.L_UPPER_ARM][1], dims.height / 1.78).getAttribute('position').count).toBe(g.getAttribute('position').count);
  });
  for (const [index, { id }] of BODIES.entries()) preparedTest(`${id}: pod smyčkou nic nečouhá před předek`, 5, async function* () {
    const body = await load(id), k = bodyDims(index).height / 1.78, sh = body.bones[BONE.L_UPPER_ARM][1];
    // kolikrát zepředu leží klopa před předkem; okraj rozevření u středu stahuje k sobě shader
    const lapels = (g: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial()), meta = g.getAttribute('aMeta'), ray = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3(0, 0, -1);
      let n = 0;
      for (let x = -0.12; x <= 0.121; x += 0.01) for (let y = 0.05; y < 0.15; y += 0.01) {
        if (Math.abs(x) < 0.035) continue;
        ray.set(o.set(x * k, sh - y * k, 0.6), d);
        const [a, b] = ray.intersectObject(m).map((h) => meta.getX(h.face!.a));
        if (a === PART.DETAIL && b === PART.TOP) n++;
      }
      return n;
    };
    yield;
    for (const name of ['jacket', 'coat']) {
      const g = maskedGeometry(id, name, body.parts.get(name)!, 0), before = lapels(g);
      yield;
      const after = lapels(tuckUnderScarf(g, body.parts.get('scarf')!, sh, k));
      expect(before).toBeGreaterThan(5); expect(after, `${name}: ${before} → ${after}`).toBeLessThanOrEqual(before * 0.35);
      yield;
    }
  });
});

describe('zapnutá bunda a kabát', () => {
  it.each(BODIES.map((b, i) => [b.id, i] as const))('%s: okraje se vpředu překryjí po celé délce', async (id, index) => {
    const body = await load(id), k = bodyDims(index).height / 1.78, sh = body.bones[BONE.L_UPPER_ARM][1], reach = 0.15 * k;
    for (const name of ['jacket', 'coat']) {
      const g = maskedGeometry(id, name, body.parts.get(name)!, 0), rows = frontGap(g, sh, k), open: string[] = [];
      expect(rows.every(Number.isFinite)).toBe(true);
      // spodní rohy lemu bundy jsou zaoblené, tam se okraje rozcházejí schválně
      for (let down = 0.21; down < (name === 'jacket' ? 0.56 : 0.9); down += 0.01) for (const edge of frontEdge(g, sh, k, down)) {
        if (edge > 0.11 * k) continue; // pod lemem
        // stejný výpočet jako ve vertex shaderu (`wear` v clothMaterial)
        const at = Math.min(down / 0.05, rows.length - 1.001), i = Math.floor(at), gap = rows[i] + (rows[i + 1] - rows[i]) * (at - i), x = reach - (reach - edge) * (reach + 0.006) / (reach - gap);
        if (x > 0) open.push(`${name} ${down.toFixed(2)}: ${(x * 1000).toFixed(1)} mm`);
      }
      expect(open, open.join('\n')).toEqual([]);
    }
  });
});
