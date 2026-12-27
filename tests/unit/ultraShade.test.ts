import { frontShift, shiftedFront, type Front } from '../lib/frontShift';
import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ARCHETYPES } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import { PART } from '../../src/people/rig';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { atOnce } from '../../src/people/ultra/ultraPace';
import { joinShade, shadeMemory, ShadeMesh, simplify } from '../../src/people/ultra/ultraShade';
import { BONE } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

vi.mock('../../src/people/ultra/ultraAssets', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new THREE.Texture() }));
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

const person = async (seed: number, temp: number) => {
  const a = generatePerson(seed, { temp, month: temp < 8 ? 12 : 7 }), dims = bodyDims(ARCHETYPES[a.arch].body), bones = makeBones(dims), root = new THREE.Group();
  const f = (await UltraFigure.create({ arch: a.arch, hair: undefined, palette: a.palette, swim: false, wear: a.wear }, bones, a.palette.map((c) => new THREE.Color(c)), dims, () => true))!;
  root.add(bones[BONE.PELVIS], f.group);
  return { f, root, bones };
};
const casters = (root: THREE.Object3D) => { const list: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.castShadow) list.push(o as THREE.Mesh); }); return list; };
/** obrys z pohledu světla v mřížce po 2 cm (bod podrobné stínové mapy) */
function outline(meshes: THREE.Mesh[], light: THREE.Vector3): Set<number> {
  const v = [0, 1, 2].map(() => new THREE.Vector3()), on = new Set<number>(), look = new THREE.Matrix4().lookAt(light, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).invert(), cell = 0.02;
  for (const m of meshes) {
    const g = m.geometry, index = g.getIndex()!, all: THREE.Vector3[] = [];
    for (let i = 0; i < g.getAttribute('position').count; i++) all.push(m.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(m.matrixWorld).applyMatrix4(look));
    for (let i = 0; i < index.count; i += 3) {
      for (let c = 0; c < 3; c++) v[c].copy(all[index.getX(i + c)]).divideScalar(cell);
      const [a, b, c] = v, area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (Math.abs(area) < 1e-9) continue;
      for (let y = Math.ceil(Math.min(a.y, b.y, c.y) - 0.5); y + 0.5 <= Math.max(a.y, b.y, c.y); y++) for (let x = Math.ceil(Math.min(a.x, b.x, c.x) - 0.5); x + 0.5 <= Math.max(a.x, b.x, c.x); x++) {
        const px = x + 0.5, py = y + 0.5, s = ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x)) / area, t = ((c.x - b.x) * (py - b.y) - (c.y - b.y) * (px - b.x)) / area;
        if (s >= 0 && t >= 0 && s + t <= 1) on.add((y + 500) * 1000 + x + 500);
      }
    }
  }
  return on;
}

describe('stín podrobné postavy jednou sítí', () => {
  for (const [seed, temp] of [[11, -2], [29, -2], [47, 4], [83, 27]]) preparedTest(`osoba ${seed} při ${temp} °C: méně dílů, týž obrys ve stoji, v kroku i vsedě`, 5, async function* () {
    const { f, root, bones } = await person(seed, temp), light = new THREE.Vector3(3, 1.6, 2);
    yield;
    const poses = { stoj: [0, 0], krok: [-0.5, 0.4], sed: [-1.5, -1.5] } as Record<string, number[]>;
    const at = (p: number[]) => { bones[BONE.L_THIGH].rotation.x = p[0]; bones[BONE.R_THIGH].rotation.x = p[1]; f.move({ look: null, dt: 0, speed: 0, state: p[0] < -1 ? 'sit' : 'air', phase: 0, root, ground: null, body: false, arms: false, plant: false, attention: false } as never); root.updateMatrixWorld(true); for (const b of f.bones) b.updateMatrixWorld(true); };
    const before: Record<string, { parts: number; triangles: number; shape: Set<number> }> = {};
    for (const [name, p] of Object.entries(poses)) { at(p); const list = casters(root); before[name] = { parts: list.length, triangles: list.reduce((n, m) => n + m.geometry.getIndex()!.count / 3, 0), shape: outline(list, light) }; yield; }
    atOnce(f.shadeSteps());
    yield;
    for (const [name, p] of Object.entries(poses)) {
      at(p);
      const list = casters(root), shape = outline(list, light), old = before[name];
      let off = 0;
      for (const c of new Set([...shape, ...old.shape])) if (shape.has(c) !== old.shape.has(c)) off++;
      expect(list.length).toBeLessThan(old.parts);
      expect(list.length).toBeLessThanOrEqual(name === 'sed' ? 4 : 3);
      expect(off / old.shape.size).toBeLessThan(0.01);
    }
    f.dispose();
    expect(shadeMemory()).toMatchObject({ meshes: 0, gpu: 0 });
  });

  it('zapnutý kabát má ve společném stínu sevřený předek jako v obraze', async () => {
    let seed = 1;
    while (((l) => !l.wear?.closed || l.wear.scarf != null || !/coat/.test(ARCHETYPES[l.arch].id))(generatePerson(seed, { temp: 7, month: 12 }))) seed++;
    const { f } = await person(seed, 7), coat = f.group.getObjectByName('ultra-coat') as THREE.SkinnedMesh, sh = { uniforms: {} as Record<string, { value: never }>, vertexShader: '', fragmentShader: '' };
    coat.customDepthMaterial!.onBeforeCompile(sh as never, null as never);
    const at = sh.uniforms.uWearAt.value as THREE.Vector2, front: Front = { closed: 2, lapels: true, gap: sh.uniforms.uGap.value, k: at.x, shoulder: at.y };
    expect(sh.uniforms.uClosed.value).toBe(2); expect(sh.uniforms.uLapels.value, '1 + špička klop').toBeGreaterThan(1.15);
    const g = joinShade([{ geometry: coat.geometry, back: false, seat: true, front: true }]), p = g.getAttribute('position'), cut = g.getAttribute('aFront'), moved = g.clone(), q = moved.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) if (cut.getW(i)) q.setXYZ(i, ...frontShift(front, [p.getX(i), p.getY(i), p.getZ(i)], [0, 1, 2].map((c) => cut.getComponent(i, c) / 127), cut.getW(i) === 1 ? PART.TOP : PART.DETAIL, +(cut.getW(i) === 3)).at as [number, number, number]);
    const shape = (x: THREE.BufferGeometry, light: THREE.Vector3) => outline([new THREE.Mesh(x)], light), full = shiftedFront(coat.geometry, front), above = new THREE.Vector3(0.4, 3, 1), differ = (a: Set<number>, b: Set<number>) => [...new Set([...a, ...b])].filter((c) => a.has(c) !== b.has(c)).length / a.size;
    for (const light of [new THREE.Vector3(0, 0.2, 3), above]) expect(differ(shape(full, light), shape(moved, light))).toBeLessThan(0.012);
    // zepředu je mezi okraji rozevření, sevřený předek ho zakryje
    const rays = (x: THREE.BufferGeometry) => { const m = new THREE.Mesh(x, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(); let n = 0; for (let y = 0.3; y < 0.7; y += 0.04) n += +((ray.set(new THREE.Vector3(0.004, at.y - y * at.x, 1), new THREE.Vector3(0, 0, -1)), ray.intersectObject(m).some((h) => h.point.z > 0 && [h.face!.a, h.face!.b, h.face!.c].every((i) => cut.getW(i) === 1)))); return n; };
    expect(rays(moved)).toBeGreaterThan(rays(g)); expect(rays(moved)).toBeGreaterThanOrEqual(9);
    f.dispose();
  });

  it('cíp šály vrhá vestoje stín ve společné síti a vleže sám, protože klesne na hruď', async () => {
    let seed = 1;
    while (generatePerson(seed, { temp: -2, month: 12 }).wear?.scarf == null) seed++;
    const { f, root, bones } = await person(seed, -2), scarf = f.group.getObjectByName('ultra-scarf')!;
    const at = (back: number) => { bones[BONE.PELVIS].rotation.x = back; f.move({ look: null, dt: 0, speed: 0, state: 'air', phase: 0, root, ground: null, body: false, arms: false, plant: false, attention: false } as never); };
    at(0); atOnce(f.shadeSteps());
    expect(scarf.castShadow).toBe(false);
    at(-1.4); expect(scarf.castShadow).toBe(true); expect((f.group.getObjectByName('ultra-shade') as ShadeMesh).seated).toBe(true);
    at(0); expect(scarf.castShadow).toBe(false);
    f.dispose();
  });

  it('vypnutý stín vypne všechny díly a zapnutý vrátí jen společnou síť, i když se připraví až potom', async () => {
    const { f, root } = await person(11, -2), all = casters(root).length;
    f.cast(false); expect(casters(root)).toHaveLength(0);
    f.cast(true); expect(casters(root)).toHaveLength(all);
    const cup = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()); cup.castShadow = true;
    f.cast(false); f.hold(cup); atOnce(f.shadeSteps()); expect(casters(root)).toHaveLength(0);
    f.cast(true);
    expect(casters(root)).toContain(cup); expect(casters(root).map((m) => m.name)).toContain('ultra-shade'); expect(casters(root).length).toBeLessThan(all);
    f.dispose();
  });

  it('v obraze se síť nekreslí, jen ve stínu, a stejně oblečení ji sdílejí', () => {
    const g = new THREE.BoxGeometry(), n = g.getAttribute('position').count;
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(n * 4), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(n * 4).map((_, i) => i % 4 ? 0 : 255), 4, true));
    const bone = new THREE.Bone(), skeleton = new THREE.Skeleton([bone]), make = () => new ShadeMesh([{ geometry: g, back: true }], skeleton, new THREE.Sphere(new THREE.Vector3(), 1), { value: false });
    const a = make(), b = make(), frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.OrthographicCamera(-2, 2, 2, -2, -2, 2).projectionMatrix);
    expect(a.geometry).toBe(b.geometry); expect(shadeMemory().meshes).toBe(1);
    expect(a.intersectsFrustum(frustum)).toBe(false);
    expect(a.castShadow && a.intersectsFrustum(frustum)).toBe(true);
    expect(a.intersectsFrustum(frustum)).toBe(false);
    a.castShadow = false; expect(a.castShadow).toBe(false); expect(a.intersectsFrustum(frustum)).toBe(false);
    a.dispose(); expect(shadeMemory().meshes).toBe(1); b.dispose(); expect(shadeMemory().meshes).toBe(0);
  });

  it('zjednodušení nespojí vrcholy různých kostí a svršek pro sed je na konci', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.001, 0, 0, 0.1, 0, 0, 0, 0.1, 0, 0.002, 0.001, 0]), 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array([1, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(20).map((_, i) => i % 4 ? 0 : 255), 4, true));
    g.setIndex([0, 2, 3, 1, 2, 3, 0, 4, 2]);
    const s = simplify(g);
    expect(s.position.length / 3).toBe(4); expect([...s.index]).toEqual([0, 2, 3, 1, 2, 3]);
    const box = new THREE.BoxGeometry(), out = joinShade([{ geometry: g, back: false, seat: true }, { geometry: box, back: true, bone: 5, matrix: new THREE.Matrix4().makeTranslation(1, 0, 0) }]);
    expect(out.userData.free).toBe(36); expect(out.getIndex()!.count).toBe(42);
    expect(out.getAttribute('skinIndex').getX(0)).toBe(5); expect(out.getAttribute('position').getX(0)).toBeCloseTo(1.5); expect(out.getAttribute('aBack').getX(0)).toBe(1);
  });
});
