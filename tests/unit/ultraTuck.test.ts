import { frontShift, shiftedFront, type Front } from '../lib/frontShift';
import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { BIB_HALF } from '../../src/people/bib';
import { PALETTE_SIZE, PART } from '../../src/people/rig';
import { bodyOf, maskedGeometry } from '../../src/people/ultra/ultraAssets';
import { collarMesh } from '../../src/people/ultra/ultraCollar';
import { clothMaterial, closedFront, frontEdge, frontGap, lapelTip } from '../../src/people/ultra/ultraMaterials';
import { extendSkeleton } from '../../src/people/ultra/ultraRig';
import { tuckUnderScarf } from '../../src/people/ultra/ultraTuck';
import { bagGeometry } from '../../src/people/ultra/ultraWear';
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

/** sestavený shader bundy nebo kabátu; `lapels` = Ultra bez šály */
function wearShader(closed: boolean, lapels: boolean, gap: number[], k: number, shoulder: number, buttons = true): { vertexShader: string; fragmentShader: string; uniforms: Record<string, { value: unknown }> } {
  const color = new THREE.Color(), tex = new THREE.Texture();
  const m = clothMaterial(Array.from({ length: PALETTE_SIZE }, () => color), tex, tex, { weave: 48, bump: 0.35, wear: { fabric: 'wool', pattern: 'plain', closed: closed ? { color, buttons, gap } : undefined, lapels, k, shoulder } });
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  m.onBeforeCompile(sh as never, null as never);
  return sh;
}
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }, step = (a: number, v: number) => (v < a ? 0 : 1);
/** výraz masky holého předku přímo ze sestaveného shaderu zapnutého kabátu; `at` = |x| po sevření okrajů */
function bareMask(lapels: boolean, buttons = true): (part: number, x: number, y: number, tone: number, at?: number) => number {
  const line = wearShader(true, lapels, Array(20).fill(0.04), 1, 1.4, buttons).fragmentShader.match(/float bare = ([^;]+);/)![1];
  expect([...line.matchAll(/smoothstep\(([\d.]+), ([\d.]+),/g)].every(([, a, b]) => +a < +b), 'meze smoothstep jdou vzestupně').toBe(true);
  const f = new Function('smoothstep', 'step', 'abs', 'vPart', 'vRest', 'uWearAt', 'y', 'dt', 'front', 'uLapels', 'vFrontX', `return ${line};`);
  return (part, x, y, tone, at = x) => f(smooth, step, Math.abs, part, { x }, { x: 1 }, y, { r: tone }, 1, lapels ? 1 : 0, at);
}
describe('klopy bundy a kabátu', () => {
  /** klid, ruce vpředu (řízení, telefon) a krok s protipohybem paží: naklopení levé a pravé paže, předloktí a stehen */
  const POSES = { klid: [0, 0, 0, 0, 0], 'ruce vpředu': [-1.2, -1.2, -0.6, 0, 0], krok: [-0.36, 0.28, -0.15, 0.4, -0.45] } as const;
  for (const [index, { id }] of BODIES.entries()) preparedTest(`${id}: leží na předku, zapnuté i rozepnuté, v klidu i v pohybu`, 7, async function* () {
    const body = await load(id), dims = bodyDims(index), k = dims.height / 1.78, sh = body.bones[BONE.L_UPPER_ARM][1];
    const bones = makeBones(dims), rig = extendSkeleton(bones, body.bones), root = new THREE.Group(); root.add(bones[BONE.PELVIS]);
    yield;
    for (const name of ['jacket', 'coat']) {
      const part = body.parts.get(name)!, g = part.geometry, p = g.getAttribute('position'), meta = g.getAttribute('aMeta'), used = [...new Set(Array.from(part.index))];
      const lapels = used.filter((i) => meta.getW(i) === 1);
      expect(lapels.length).toBeGreaterThan(200);
      // označený je jen límec s klopami, ne předek ani vnitřní díl sahající k pasu
      expect(lapels.every((i) => Math.round(meta.getX(i)) === PART.DETAIL && sh - p.getY(i) < 0.25 * k)).toBe(true);
      expect(used.some((i) => Math.round(meta.getX(i)) === PART.DETAIL && meta.getW(i) === 0 && sh - p.getY(i) > 0.4 * k)).toBe(true);
      const near = Array.from(part.index).filter((_, i, all) => { const c = i - i % 3; return [0, 1, 2].every((e) => p.getZ(all[c + e]) > 0 && Math.abs(p.getX(all[c + e])) < 0.16 * k && sh - p.getY(all[c + e]) < 0.3 * k); });
      for (const closed of [0, 1, 2] as const) {
        let calm = 0;
        const worn = shiftedFront(g, { closed, lapels: true, gap: frontGap(g, sh, k), k, shoulder: sh }).setIndex(near), x0 = worn.getAttribute('position');
        for (const [pose, [left, right, elbow, lead, trail]] of Object.entries(POSES)) {
          bones[BONE.L_UPPER_ARM].rotation.x = left; bones[BONE.R_UPPER_ARM].rotation.x = right; bones[BONE.L_FOREARM].rotation.x = bones[BONE.R_FOREARM].rotation.x = elbow; bones[BONE.L_THIGH].rotation.x = lead; bones[BONE.R_THIGH].rotation.x = trail;
          root.updateMatrixWorld(true); rig.skeleton.update();
          const m = new THREE.Mesh(posed(worn, rig.skeleton), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), top = rig.bones[BONE.L_UPPER_ARM].getWorldPosition(new THREE.Vector3()).y, slit = bareMask(true, closed === 2), ray = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3(0, 0, -1), at = new THREE.Vector3();
          let seen = 0, hidden = 0, dark = 0;
          for (let x = -0.081; x <= 0.082; x += 0.009) for (let y = 0.04; y < 0.2; y += 0.01) {
            const hits = (ray.set(o.set(x * k, top - y * k, 1), d), ray.intersectObject(m)), lapel = hits.findIndex((h) => meta.getW(h.face!.a) === 1), first = hits[0]?.face;
            if (lapel >= 0) { seen++; if (lapel > 0) hidden++; }
            if (!first || !closed || Math.round(meta.getX(first.a)) !== PART.TOP) continue;
            // předek ve výstřihu, který nekryje klopa ani nečistí maska
            const w = THREE.Triangle.getBarycoord(hits[0].point, ...[first.a, first.b, first.c].map((i) => new THREE.Vector3().fromBufferAttribute(m.geometry.getAttribute('position'), i)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3], at)!, blend = (a: { getX(i: number): number; getY(i: number): number }, up = false) => [first.a, first.b, first.c].reduce((n, i, c) => n + w.getComponent(c) * (up ? a.getY(i) : a.getX(i)), 0);
            const rx = blend(p) / k, ry = (sh - blend(p, true)) / k;
            if (Math.abs(rx) < 0.05 && ry > 0.08 && ry < 0.165 && slit(PART.TOP, Math.abs(rx), ry, 0, Math.abs(blend(x0)) / k) < 0.5) dark++;
          }
          const what = `${name} ${['rozepnutý', 'na zip', 'na knoflíky'][closed]}, ${pose}`;
          expect(seen, what).toBeGreaterThan(35);
          expect(hidden / seen, `${what}: předek nebo vnitřní díl před klopou ${hidden} z ${seen}`).toBeLessThanOrEqual(closed ? 0.06 : 0);
          // kolem klop zůstává stín předlohy; pohyb nesmí odkrýt další
          if (pose === 'klid') calm = dark;
          expect(Math.abs(dark - calm), `${what}: předek vedle klop ${calm} → ${dark} z ${seen}`).toBeLessThanOrEqual(3);
        }
        yield;
      }
    }
  });
  for (const [index, { id }] of BODIES.entries()) if (!id.startsWith('senior')) preparedTest(`${id}: popruh tašky leží na zapnutém předku a klopách`, 3, async function* () {
    const body = await load(id), dims = bodyDims(index), k = dims.height / 1.78, sh = body.bones[BONE.L_UPPER_ARM][1], g = body.parts.get('coat')!.geometry, front: Front = { closed: 2, lapels: true, gap: frontGap(g, sh, k), k, shoulder: sh };
    const bones = makeBones(dims), rig = extendSkeleton(bones, body.bones), root = new THREE.Group(); root.add(bones[BONE.PELVIS]); root.updateMatrixWorld(true); rig.skeleton.update();
    const top = rig.bones[BONE.L_UPPER_ARM].getWorldPosition(new THREE.Vector3()).y, ray = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3(0, 0, -1);
    /** jen předek hrudníku */
    const chest = (q: THREE.BufferGeometry) => { const p = q.getAttribute('position'); q.setIndex([...q.getIndex()!.array].filter((_, i, all) => { const c = i - i % 3; return [0, 1, 2].every((e) => p.getZ(all[c + e]) > 0 && Math.abs(top - p.getY(all[c + e])) < 0.4 * k); })); return new THREE.Mesh(q, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); };
    const cloth = chest(posed(shiftedFront(g, front), rig.skeleton));
    yield;
    const straps = [];
    for (const closed of [false, true]) { straps.push(chest(posed(bagGeometry('crossbody', body, 'coat', dims, 'jeans', closed), rig.skeleton))); yield; }
    const [open, shut] = straps.map((strap) => {
      const gaps: number[] = [];
      for (let y = 0.02; y < 0.34; y += 0.012) for (let x = -0.15; x < 0.151; x += 0.008) {
        const a = (ray.set(o.set(x * k, top - y * k, 1), d), ray.intersectObject(strap)[0]), b = a && ray.intersectObject(cloth)[0];
        if (b && Math.abs(b.distance - a.distance) < 0.06 * k) gaps.push((b.distance - a.distance) / k);
      }
      return gaps.sort((a, b) => a - b);
    });
    expect(shut.length).toBeGreaterThan(50);
    expect(shut[0], `látka před popruhem; bez sevření předku ${(open[0] * 1000).toFixed(1)} mm`).toBeGreaterThan(-0.002);
    // popruh má 2–3 mm a drží centimetr nad křivkou látky, víc by pod ním byla vidět mezera
    expect(shut[Math.floor(shut.length * 0.9)]).toBeLessThan(0.016);
  });
  for (const [index, { id }] of BODIES.entries()) preparedTest(`${id}: startovní číslo leží na předku a klopách souvisle`, 2, async function* () {
    const body = await load(id), k = bodyDims(index).height / 1.78, sh = body.bones[BONE.L_UPPER_ARM][1];
    for (const name of ['jacket', 'coat']) {
      yield;
      const [now, old] = [true, false].map((lapels) => {
        const g = body.parts.get(name)!.geometry, meta = g.getAttribute('aMeta'), q = shiftedFront(g, { closed: 1, lapels, gap: frontGap(g, sh, k), k, shoulder: sh }), p = q.getAttribute('position');
        q.setIndex([...g.getIndex()!.array].filter((_, i, all) => { const c = i - i % 3; return [0, 1, 2].every((e) => p.getZ(all[c + e]) > 0 && Math.abs(p.getX(all[c + e])) < 0.2 * k && sh - p.getY(all[c + e]) < 0.45 * k); }));
        const m = new THREE.Mesh(q, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3(0, 0, -1);
        let inner = 0, step = 0, all = 0;
        // číslo se kreslí podle posunuté vodorovné souřadnice, takže se protáhne jen o schod mezi klopou a předkem
        for (let y = -BIB_HALF[1]; y <= BIB_HALF[1]; y += 0.01) {
          let last = NaN;
          for (let x = -BIB_HALF[0]; x <= BIB_HALF[0]; x += 0.005) {
            const h = (ray.set(o.set(x, sh - 0.25 * k + y, 0.6), d), ray.intersectObject(m)[0]);
            all++;
            if (!h) { inner++; continue; }
            if (Math.round(meta.getX(h.face!.a)) === PART.DETAIL && meta.getW(h.face!.a) === 0) inner++;
            if (last > 0) step = Math.max(step, Math.abs(h.point.z - last));
            last = h.point.z;
          }
        }
        return { inner: inner / all, step: step / k };
      });
      const what = `${name}: ${JSON.stringify([now, old])}`;
      expect(now.inner, what).toBeLessThanOrEqual(Math.max(0.01, old.inner)); // na hraně klopy je schod o její tloušťku a sklon
      expect(now.step, what).toBeLessThan(0.03);
    }
  });
  it.each(BODIES.map((b, i) => [b.id, i] as const))('%s: první knoflík leží pod špičkou klop a zepředu není vidět jejich boční stěna', async (id, index) => {
    const body = await load(id), k = bodyDims(index).height / 1.78, sh = body.bones[BONE.L_UPPER_ARM][1], part = body.parts.get('coat');
    if (!part) return;
    const g = maskedGeometry(id, 'coat', part, 0), p = g.getAttribute('position'), n = g.getAttribute('normal'), meta = g.getAttribute('aMeta'), idx = Array.from(g.getIndex()!.array), tip = lapelTip(g, sh, k);
    expect(tip).toBeGreaterThan(0.13); expect(tip).toBeLessThan(0.21);
    // totéž co v shaderu: řádek knoflíků a díl, na který se kreslí
    const line = /float row = (uLapels[^,]+), sewn = ([^;]+);/.exec(wearShader(true, true, Array(20).fill(0.04), 1, 1.4).fragmentShader)!;
    const row = new Function('uLapels', 'y', 'vPart', 'step', 'abs', `const row = ${line[1]}; return [row, ${line[2]}];`) as (l: number, y: number, part: number, step: unknown, abs: unknown) => [number, number];
    const button = (y: number, on: number) => { const [r, sewn] = row(1 + tip, y, on, (a: number, b: number) => +(b >= a), Math.abs); return sewn > 0.5 && Math.abs((r / 0.115 - Math.floor(r / 0.115) - 0.5) * 0.115) < 0.0105; };
    const drawn = Array.from({ length: 575 }, (_, i) => i / 1000).filter((y) => button(y, PART.TOP));
    expect(drawn[0], 'vršek prvního knoflíku').toBeGreaterThan(tip); expect(drawn[0]).toBeLessThan(tip + 0.004); expect(drawn[drawn.length - 1], 'poslední je celý').toBeLessThan(0.574);
    expect(drawn.some((y) => button(y, PART.DETAIL)), 'na vnitřním dílu knoflík není').toBe(false);
    for (const closed of [0, 2] as const) {
      const at = shiftedFront(g, { closed, lapels: true, gap: frontGap(g, sh, k), k, shoulder: sh }).getAttribute('position'), W = 240, H = 160, top = new Float32Array(W * H).fill(-9), wall = new Uint8Array(W * H);
      for (let t = 0; t < idx.length; t += 3) {
        const v = [idx[t], idx[t + 1], idx[t + 2]];
        if (v.some((i) => p.getZ(i) < 0)) continue;
        const x = v.map((i) => at.getX(i) / k * 1000 + W / 2), y = v.map((i) => (sh - at.getY(i)) / k * 1000 - 50), d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
        if (Math.abs(d) < 1e-6) continue;
        const mean = (f: (i: number) => number) => v.reduce((s, i) => s + f(i), 0) / 3, side = v.every((i) => Math.round(meta.getX(i)) === PART.DETAIL && meta.getW(i) > 0.5) && mean((i) => n.getZ(i)) < 0.3 && mean((i) => n.getX(i) * Math.sign(p.getX(i))) < -0.4;
        for (let r = Math.max(0, Math.floor(Math.min(...y))); r <= Math.min(H - 1, Math.max(...y)); r++) for (let c = Math.max(0, Math.floor(Math.min(...x))); c <= Math.min(W - 1, Math.max(...x)); c++) {
          const px = c + 0.5 - x[0], py = r + 0.5 - y[0], u = (px * (y[2] - y[0]) - (x[2] - x[0]) * py) / d, w = ((x[1] - x[0]) * py - px * (y[1] - y[0])) / d;
          if (u < 0 || w < 0 || u + w > 1) continue;
          const z = at.getZ(v[0]) * (1 - u - w) + at.getZ(v[1]) * u + at.getZ(v[2]) * w;
          if (z > top[r * W + c]) { top[r * W + c] = z; wall[r * W + c] = +side; }
        }
      }
      expect(wall.reduce((s, v) => s + v, 0), `boční stěna klop zepředu (mm²), ${closed ? 'zapnutý' : 'rozepnutý'}`).toBeLessThan(40);
    }
  });
  it('výpočet pro popruh posouvá předek stejně jako shader', async () => {
    const body = await load('woman'), g = body.parts.get('coat')!.geometry, sh = body.bones[BONE.L_UPPER_ARM][1], k = bodyDims(BODIES.findIndex((b) => b.id === 'woman')).height / 1.78;
    const a = closedFront(g, sh, k).getAttribute('position'), b = shiftedFront(g, { closed: 2, lapels: true, gap: frontGap(g, sh, k), k, shoulder: sh }).getAttribute('position'), meta = g.getAttribute('aMeta'), p = g.getAttribute('position');
    let off = 0, moved = 0;
    for (let i = 0; i < a.count; i++) { if (Math.round(meta.getX(i)) !== PART.TOP && meta.getW(i) !== 1) continue; off = Math.max(off, Math.abs(a.getX(i) - b.getX(i))); if (Math.abs(a.getX(i) - p.getX(i)) > 0.005) moved++; }
    expect(off).toBeLessThan(1e-6); expect(moved).toBeGreaterThan(100);
  });
  it.each(BODIES.map((b, i) => [b.id, i] as const))('%s: normály zapnutého předku odpovídají stažené látce', async (id, index) => {
    const body = await load(id), k = bodyDims(index).height / 1.78, sh = body.bones[BONE.L_UPPER_ARM][1];
    for (const name of ['jacket', 'coat']) {
      const { geometry: g, index: tri } = body.parts.get(name)!, p = g.getAttribute('position'), meta = g.getAttribute('aMeta'), q = shiftedFront(g, { closed: 2, lapels: true, gap: frontGap(g, sh, k), k, shoulder: sh });
      const real = new THREE.BufferGeometry().setAttribute('position', q.getAttribute('position')).setIndex(Array.from(tri)); real.computeVertexNormals();
      const a = new THREE.Vector3(), b = new THREE.Vector3(), plain: number[] = [], fixed: number[] = [], lapel: number[] = [];
      for (const i of new Set(Array.from(tri))) {
        const down = (sh - p.getY(i)) / k, part = Math.round(meta.getX(i));
        if (p.getZ(i) <= 0 || Math.abs(p.getX(i)) > 0.14 * k) continue;
        b.fromBufferAttribute(real.getAttribute('normal'), i);
        const from = (n: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => a.fromBufferAttribute(n, i).normalize().angleTo(b) * 180 / Math.PI;
        if (part === PART.TOP && down > 0.2 && down < 0.7) { plain.push(from(g.getAttribute('normal'))); fixed.push(from(q.getAttribute('normal'))); }
        // boční stěna klopy se schová pod líc, její normála není vidět
        else if (meta.getW(i) === 1 && !(g.getAttribute('normal').getZ(i) < 0.35 && Math.sign(p.getX(i)) * g.getAttribute('normal').getX(i) < -0.3) && down > 0.06 && q.getAttribute('position').getX(i) !== 0) lapel.push(from(q.getAttribute('normal')));
      }
      const middle = (v: number[]) => v.sort((x, y) => x - y)[v.length >> 1];
      expect(middle(fixed), `${name}: ${middle(plain).toFixed(1)}° → ${middle(fixed).toFixed(1)}°`).toBeLessThan(Math.min(2.6, 0.6 * middle(plain)));
      expect(middle(lapel), `${name}: klopy`).toBeLessThan(5.5);
    }
  });
  it('se šálou a mimo Ultra platí původní postup beze změny', () => {
    const move = (closed: 0 | 2) => (p: number[], n: number[], part: number, mark: number) => { const s = frontShift({ closed, lapels: false, gap: Array(20).fill(0.03), k: 1, shoulder: 1.4 }, p, n, part, mark); expect(s.turned, 'normála').toEqual(n); return s.at; }, open = move(0), closed = move(2);
    for (const part of [PART.TOP, PART.DETAIL]) for (const mark of [0, 1]) expect(open([0.03, 1.25, 0.1], [0, 0, 1], part, mark)).toEqual([0.03, 1.25, 0.1]);
    // značka klop bez `lapels` nic nemění
    for (const y of [1.35, 1.25, 1.2]) expect(closed([0.03, y, 0.1], [0, 0, 1], PART.DETAIL, 1)).toEqual(closed([0.03, y, 0.1], [0, 0, 1], PART.DETAIL, 0));
    expect(closed([0.03, 1.2, 0.1], [0, 0, 1], PART.DETAIL, 0)[2]).toBeCloseTo(0.088, 6);
  });
});

describe('zapnutá bunda a kabát', () => {
  it.each(BODIES.map((b, i) => [b.id, i] as const))('%s: čistá látka místo černé předlohy je jen na předku, ne na límci a klopách', async (id, index) => {
    const body = await load(id), k = bodyDims(index).height / 1.78, sh = body.bones[BONE.L_UPPER_ARM][1], bare = bareMask(false), slit = bareMask(true);
    for (const name of ['jacket', 'coat']) {
      const g = body.parts.get(name)!.geometry, p = g.getAttribute('position'), meta = g.getAttribute('aMeta');
      let detail = 0, touched = 0, front = 0, drawn = 0;
      for (const i of new Set<number>(Array.from(body.parts.get(name)!.index))) {
        const part = Math.round(meta.getX(i)), y = (sh - p.getY(i)) / k, x = p.getX(i) / k;
        if (p.getZ(i) <= 0 || y < 0.05 || y > 0.26 || Math.abs(x) > 0.08) continue;
        // předloha tu je nejčernější možná: o límci nesmí rozhodovat jen textura
        if (part === PART.DETAIL) { detail++; if (bare(part, x, y, 0) > 0 || slit(part, x, y, 0, 0) > 0) touched++; }
        else if (part === PART.TOP && y > 0.08 && y < 0.225 && Math.abs(x) < 0.065) { front++; expect(bare(part, x, y, 0)).toBe(1); drawn = Math.max(drawn, bare(part, x, y, 0.7)); }
      }
      expect(detail, 'límec, klopy a vnitřní díl').toBeGreaterThan(20); expect(front, 'předek pod klopami').toBeGreaterThan(5);
      expect(touched, `${name}: zasažené vrcholy límce a klop`).toBe(0);
      expect(drawn, 'švy předlohy zůstanou').toBe(0);
    }
  });
  it('s klopami sevřenými do V čistá látka vyplní jen škvíru u středu, stín kolem klop zůstane', () => {
    const slit = bareMask(true);
    expect(slit(PART.TOP, 0.04, 0.15, 0, 0.003)).toBe(1); expect(slit(PART.TOP, 0.04, 0.15, 0, 0.012)).toBe(0); expect(slit(PART.TOP, 0.04, 0.195, 0, 0)).toBe(0);
  });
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
