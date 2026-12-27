import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Box3, Color, Matrix4, Plane, Ray, Triangle, Vector3, type BufferAttribute, type Mesh } from 'three';
import { BONE, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { BODIES } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import { PART, STATE } from '../../src/people/rig';
import { pedPose } from '../../src/people/ultra/ultraPedPose';
import { extendSkeleton, ultraBone } from '../../src/people/ultra/ultraRig';
import { loadUltraBody, maskedGeometry, skinAboveShoe, trimmedGeometry } from '../../src/people/ultra/ultraAssets';
import { garmentMask } from '../../src/people/ultra/ultraLook';
import { bagGeometry, prepareBag, wearMeshes } from '../../src/people/ultra/ultraWear';

beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    const f = readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`);
    return this.parseAsync(new Uint8Array(f).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

preparedTest('taška se připraví po krocích s pauzami a postava pak dostane hotovou síť', 3, async function* () {
  const body = await loadUltraBody('man'), dims = bodyDims(BODIES.findIndex((b) => b.id === 'man'));
  yield;
  const pauses = vi.spyOn(globalThis, 'setTimeout');
  await Promise.all([prepareBag('backpack', 'man', body, 'jacket', dims), prepareBag('backpack', 'man', body, 'jacket', dims)]);
  expect(pauses.mock.calls.length).toBeGreaterThan(1);
  yield;
  pauses.mockClear();
  await prepareBag('backpack', 'man', body, 'jacket', dims);
  expect(pauses).not.toHaveBeenCalled();
  yield;
  const wear = { ...generatePerson(1, { temp: 5 }).wear!, head: null, bag: 'backpack' as const };
  const geometry = () => (wearMeshes(wear, 'man', body, dims, 'jacket', { top: new Color(), bag: true })[0].mesh as Mesh).geometry;
  const g = geometry(), whole = bagGeometry('backpack', body, 'jacket', dims);
  expect(geometry()).toBe(g);
  expect(g.getAttribute('position').array).toEqual(whole.getAttribute('position').array);
});

it('ořez ponožky nechá botu a tílko přijde o rukávy, ne o trup', async () => {
  const body = await loadUltraBody('man'), shoes = body.parts.get('shoes')!, tee = body.parts.get('tee')!, meta = shoes.geometry.getAttribute('aMeta');
  const count = (g: { getIndex(): { array: ArrayLike<number> } | null }, part: number) => Array.from(g.getIndex()!.array).filter((i) => Math.round(meta.getX(i)) === part).length;
  const whole = maskedGeometry('man', 'shoes', shoes, 0), cut = trimmedGeometry('man', 'shoes', shoes, 0, 0.02);
  for (const p of [PART.SHOES, PART.SOLE]) { expect(count(whole, p)).toBeGreaterThan(0); expect(count(cut, p)).toBe(count(whole, p)); }
  expect(count(cut, PART.DETAIL)).toBeLessThan(count(whole, PART.DETAIL));
  const t = maskedGeometry('man', 'tee', tee, 0).getIndex()!.count, u = trimmedGeometry('man', 'tee', tee, 0, Infinity, { shoulder: body.bones[BONE.L_UPPER_ARM] as [number, number, number], k: 1, strap: 0.066 }).getIndex()!.count;
  expect(u).toBeLessThan(t); expect(u).toBeGreaterThan(t * 0.5);
});

it.each(['man', 'woman', 'senior-woman', 'boy'])('každý tvar čepice a kapuce sedí na hlavě a kožešina je vlastní díl (%s)', async id => {
  const body = await loadUltraBody(id), dims = bodyDims(BODIES.findIndex((b) => b.id === id)), base = generatePerson(1, { temp: 5 }).wear!;
  for (const head of ['pom', 'cap', 'hood', 'slouch', 'parka', 'beret', 'flatcap', 'trapper', 'headband'] as const) {
    const list = wearMeshes({ ...base, head, bag: null, headColor: 0x3b3d42 }, id, body, dims, 'jacket', { top: new Color(), bag: false });
    expect(list.map((l) => l.mesh.name)).toEqual(head === 'parka' || head === 'trapper' ? [`ultra-wear-${head}`, 'ultra-wear-fur'] : [`ultra-wear-${head}`]);
    for (const { mesh } of list) {
      const box = new Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position') as BufferAttribute), size = box.max.clone().sub(box.min);
      expect(Array.from(mesh.geometry.getAttribute('position').array).every(Number.isFinite)).toBe(true);
      expect(size.x).toBeLessThan(0.36); expect(size.y).toBeLessThan(0.45); expect(size.z).toBeLessThan(0.4); expect(Math.abs(box.max.x + box.min.x)).toBeLessThan(0.05);
      expect(mesh.geometry.getIndex()!.count / 3).toBeLessThan(16_000);
    }
  }
});

for (const [index, { id }] of BODIES.entries()) preparedTest(`popruhy batohu přiléhají i s hranami ve stoji a při chůzi a končí uvnitř batohu (${id})`, 4, async function* () {
  const strap = new Color('#b8b8b8'), v = new Vector3(), near = new Vector3(), up = new Vector3(), plane = new Plane(), m = new Matrix4(), ray = new Ray();
  const body = await loadUltraBody(id), dims = bodyDims(index), k = dims.height / 1.78, chest = body.bones[BONE.CHEST], top = body.bones[BONE.L_UPPER_ARM][1] - chest[1];
  const { bones } = extendSkeleton(makeBones(dims), body.bones), pose = newPose();
  // −1 stoj, 0–3 fáze chůze; oděv v souřadnicích hrudníku, na kterém batoh visí
  const phases = [-1, 0, 1, 2, 3].map((n) => {
    if (n >= 0) {
      pedPose(dims, index, { state: STATE.WALK, prev: STATE.WALK, blend: 1, phase: n * Math.PI / 2, amp: 1, hold: 0, cycle: 1.5, time: 0 }, pose);
      bones.slice(0, pose.rot.length / 3).forEach((b, i) => b.rotation.set(pose.rot[i * 3], pose.rot[i * 3 + 1], pose.rot[i * 3 + 2]));
    }
    bones[0].updateMatrixWorld(true);
    const inv = m.copy(bones[BONE.CHEST].matrixWorld).invert().clone();
    return bones.map((b, i) => { const r = body.bones[i] ?? body.bones[ultraBone(i === bones.length - 1 ? 'R_FINGERTIPS' : 'L_FINGERTIPS')]; return new Matrix4().multiplyMatrices(inv, b.matrixWorld).multiply(new Matrix4().makeTranslation(-r[0], -r[1], -r[2])); });
  });
  for (const torso of ['tee', 'shirt', 'jacket', 'coat']) {
    yield;
    if (!body.parts.has(torso)) continue;
    const g = body.parts.get(torso)!.geometry, p = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), order = g.getIndex()!, bag = bagGeometry('backpack', body, torso, dims), q = bag.getAttribute('position'), c = bag.getAttribute('color'), belt: number[] = [], shell: Triangle[] = [];
    for (let i = 0; i < q.count; i++) if (Math.abs(c.getX(i) - strap.r) < 0.01) belt.push(i);
    expect(belt.length % 5, 'pět sloupců: tři na povrchu a dva ohnuté k látce').toBe(0);
    const at = (i: number) => new Vector3().fromBufferAttribute(q, i), face = bag.getIndex()!;
    for (let i = 0; i < face.count; i += 3) if (c.getX(face.getX(i)) > 0.99) { const t = new Triangle(at(face.getX(i)), at(face.getX(i + 1)), at(face.getX(i + 2))); if (t.getArea() > 1e-9) shell.push(t); }
    // oba konce obou popruhů: střed řady je aspoň centimetr pod stěnou (kvádr batohu je vypuklý)
    for (const j of [2, belt.length / 2 - 3, belt.length / 2 + 2, belt.length - 3]) {
      v.copy(at(belt[j]));
      expect(Math.min(...shell.map((t) => -t.getPlane(plane).distanceToPoint(v))), `${id} ${torso} konec ${j}`).toBeGreaterThan(0.01);
    }
    for (const [n, mats] of phases.entries()) {
      const skinned = Array.from({ length: p.count }, (_, i) => { const o = new Vector3(); for (let a = 0; a < 4; a++) if (sw.getComponent(i, a)) o.addScaledVector(near.fromBufferAttribute(p, i).applyMatrix4(mats[si.getComponent(i, a)]), sw.getComponent(i, a)); return o; }), cloth: { t: Triangle; box: Box3 }[] = [];
      for (let i = 0; i < order.count; i += 3) { const t = new Triangle(skinned[order.getX(i)], skinned[order.getX(i + 1)], skinned[order.getX(i + 2)]); if (Math.max(t.a.y, t.b.y, t.c.y) > top - 0.16 * k) cloth.push({ t, box: new Box3().setFromPoints([t.a, t.b, t.c]) }); }
      let far = 0, deep = 0;
      for (const [j, i] of belt.entries()) {
        if (j % 5 === 0 || j % 5 === 4 || at(i).y < top - 0.12 * k) continue;
        v.copy(at(i));
        if (shell.every((t) => t.getPlane(plane).distanceToPoint(v) < 0.025)) continue; // u batohu už popruh od zad odchází
        let best = Infinity, cover = 0;
        ray.set(v, up.set(v.x * 0.4, v.y - top + 0.1, v.z).normalize());
        for (const { t, box } of cloth) { if (box.distanceToPoint(v) > Math.max(best, 0.03)) continue; /* dál, než co by výsledek změnilo */ best = Math.min(best, t.closestPointToPoint(v, near).distanceTo(v)); if (ray.intersectTriangle(t.a, t.b, t.c, false, near)) { const d = near.distanceTo(v); if (d < 0.03) cover = Math.max(cover, d); } }
        far = Math.max(far, best); deep = Math.max(deep, cover);
      }
      expect(far, `${id} ${torso} fáze ${n} odstává`).toBeLessThan(n ? 0.025 : 0.015);
      expect(deep, `${id} ${torso} fáze ${n} pod látkou`).toBeLessThan(0.001);
    }
  }
});

it('popruh brašny a tašky přes rameno leží na oděvu ve stoji i při chůzi a tašku drží', async () => {
  const v = new Vector3(), near = new Vector3(), n = new Vector3(), pose = newPose();
  for (const id of ['man', 'man-broad', 'senior-man', 'woman', 'woman-bob', 'senior-woman']) {
    const index = BODIES.findIndex((b) => b.id === id), body = await loadUltraBody(id), dims = bodyDims(index), { bones } = extendSkeleton(makeBones(dims), body.bones);
    const phases = [-1, 1, 3].map((phase) => {
      if (phase >= 0) {
        pedPose(dims, index, { state: STATE.WALK, prev: STATE.WALK, blend: 1, phase: phase * Math.PI / 2, amp: 1, hold: 0, cycle: 1.5, time: 0 }, pose);
        bones.slice(0, pose.rot.length / 3).forEach((b, i) => b.rotation.set(pose.rot[i * 3], pose.rot[i * 3 + 1], pose.rot[i * 3 + 2]));
      }
      bones[0].updateMatrixWorld(true);
      return bones.map((b, i) => { const r = body.bones[i] ?? body.bones[ultraBone(i === bones.length - 1 ? 'R_FINGERTIPS' : 'L_FINGERTIPS')]; return b.matrixWorld.clone().multiply(new Matrix4().makeTranslation(-r[0], -r[1], -r[2])); });
    });
    const skinned = (g: { getAttribute(name: string): unknown }, mats: Matrix4[]) => {
      const p = g.getAttribute('position') as BufferAttribute, si = g.getAttribute('skinIndex') as BufferAttribute, sw = g.getAttribute('skinWeight') as BufferAttribute;
      return Array.from({ length: p.count }, (_, i) => { const o = new Vector3(); for (let a = 0; a < 4; a++) if (sw.getComponent(i, a)) o.addScaledVector(near.fromBufferAttribute(p, i).applyMatrix4(mats[si.getComponent(i, a)]), sw.getComponent(i, a)); return o; });
    };
    for (const torso of ['tee', 'shirt', 'jacket', 'coat'].filter((t) => body.parts.has(t))) for (const [kind, tone, rows, to] of [['crossbody', '#c4c4c4', 67, 0.88], ['shoulder', '#c8c8c8', 45, 0.74]] as const) {
      const g = body.parts.get(torso)!.geometry, order = g.getIndex()!, bag = bagGeometry(kind, body, torso, dims, 'jeans'), c = bag.getAttribute('color'), belt: number[] = [];
      for (let i = 0; i < c.count; i++) if (Math.abs(c.getX(i) - new Color(tone).r) < 0.002) belt.push(i);
      expect(belt.length, `${id} ${kind}`).toBe(rows * 5);
      for (const [f, mats] of phases.entries()) {
        const cloth = skinned(g, mats), strap = skinned(bag, mats), tri: Triangle[] = [];
        for (let i = 0; i < order.count; i += 3) tri.push(new Triangle(cloth[order.getX(i)], cloth[order.getX(i + 1)], cloth[order.getX(i + 2)]));
        let far = 0, deep = 0;
        // u tašky popruh od těla odchází, krajní sloupce jsou ohnuté k látce
        for (let r = Math.ceil(rows * 0.1); r < rows * to; r++) for (const q of [1, 2, 3]) {
          v.copy(strap[belt[r * 5 + q]]);
          let best = Infinity, over = true;
          for (const t of tri) { if (Math.min(t.a.y, t.b.y, t.c.y) > v.y + 0.05 || Math.max(t.a.y, t.b.y, t.c.y) < v.y - 0.05) continue; const d = t.closestPointToPoint(v, near).distanceTo(v); if (d < best) { best = d; over = t.getNormal(n).dot(near.sub(v)) <= 0; } }
          far = Math.max(far, over ? best : 0); deep = Math.max(deep, over ? 0 : best);
        }
        expect(far, `${id} ${torso} ${kind} fáze ${f} odstává`).toBeLessThan(kind === 'shoulder' && torso === 'tee' ? 0.025 : f ? 0.022 : 0.016); // tričko je krátké, popruh k tašce visí pod jeho lemem
        // klopy a kapsy bundy mají víc vrstev, tam strana nejbližšího trojúhelníku nic neříká
        if (kind === 'crossbody' && (torso === 'tee' || torso === 'shirt')) expect(deep, `${id} ${torso} fáze ${f} pod látkou`).toBeLessThan(0.001);
      }
    }
  }
}, 40_000);

it('bosá noha v botě neproráží podrážkou a nad okrajem boty zůstává vidět', async () => {
  for (const { id } of BODIES) {
    const body = await loadUltraBody(id), k = body.bones[BONE.L_THIGH][1] / 0.93, from = skinAboveShoe(0.02 * k, k), shoes = body.parts.get('shoes')!, p = shoes.geometry.getAttribute('position'), meta = shoes.geometry.getAttribute('aMeta');
    // volné hrany boty bez ponožky tvoří dvě smyčky: dole otvor nad podpatkem, nahoře okraj kolem kotníku
    const at = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(4)).join(), edges = new Map<string, [string, string][]>();
    for (let i = 0; i < shoes.index.length; i += 3) for (let c = 0; c < 3; c++) {
      const a = at(shoes.index[i + c]), b = at(shoes.index[i + (c + 1) % 3]), key = [a, b].sort().join('|');
      if ([0, 1, 2].every((j) => Math.round(meta.getX(shoes.index[i + j])) !== PART.DETAIL)) edges.set(key, [...(edges.get(key) ?? []), [a, b]]);
    }
    const free = [...edges.values()].filter((e) => e.length === 1).map((e) => e[0]), height = (v: string) => +v.split(',')[1];
    const loop = new Set([free.flat().reduce((m, v) => (height(v) > height(m) ? v : m))]);
    for (let n = 0; n < loop.size;) { n = loop.size; for (const [a, b] of free) if (loop.has(a) || loop.has(b)) loop.add(a).add(b); }
    const rim = Math.min(...[...loop].map(height));
    expect(loop.size, id).toBeGreaterThan(20);
    expect(from, id).toBeLessThan(rim);
    const skin = body.parts.get('skin')!, y = skin.geometry.getAttribute('position'), g = maskedGeometry(id, 'skin', skin, garmentMask(['shoes']), { shoes: from }), idx = g.getIndex()!.array;
    let low = 0, high = 0;
    for (let i = 0; i < idx.length; i += 3) { const top = Math.max(y.getY(idx[i]), y.getY(idx[i + 1]), y.getY(idx[i + 2])); if (top <= from) low++; else if (top < 0.12 * k) high++; }
    expect(low, id).toBe(0); expect(high, id).toBeGreaterThan(20);
  }
}, 60_000);
