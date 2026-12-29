import { rayBands } from '../lib/rayBands';
import { preparedTest } from '../lib/preparedTest';
import { setImmediate } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { Box3, type BufferGeometry, Color, DoubleSide, Group, MathUtils, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Ray, Raycaster, SkinnedMesh, Texture, Triangle, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ARCHETYPES, BODIES, PIVOTS } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import { seatedY } from '../../src/people/seatBack';
import { LIE_AMP, PART, seatHeight, STATE } from '../../src/people/rig';
import { loadUltraBody } from '../../src/people/ultra/ultraAssets';
import type { UltraGear } from '../../src/people/ultra/ultraGearLook';
import { scalarGlsl } from '../lib/scalar-glsl';
import { skirtLegs, thighSide, thighTop, UltraFigure } from '../../src/people/ultra/UltraFigure';
import { COAT_REST, SKIRT_DRAPE, SKIRT_PANEL, SKIRT_SEAT, SKIRTS } from '../../src/people/ultra/ultraMaterials';
import { maskedGeometry } from '../../src/people/ultra/ultraAssets';
import { garmentMask } from '../../src/people/ultra/ultraLook';
import { cabinStyle, closeKnees, pedPose, SEAT_BACKS, SEAT_HIP } from '../../src/people/ultra/ultraPedPose';
import { extendSkeleton, ultraBone } from '../../src/people/ultra/ultraRig';
import * as scarves from '../../src/people/ultra/ultraScarf';
import { bagGeometry } from '../../src/people/ultra/ultraWear';
import { BONE, gaitParams, gaitPose, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

// Souborem prochází jediný worker. Mezi výpočty musí převzít odpovědi Vitestu.
afterEach(async () => { await setImmediate(); });

vi.mock('../../src/people/ultra/ultraAssets', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new Texture() }));
// konstruktor volá skutečnou funkci, test ji jen může sledovat
vi.mock('../../src/people/ultra/ultraScarf', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraScarf')>() }));
const { layScarf } = scarves;
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

/** někdo z generátoru v sukni a punčochách, v botách bez ponožek nad okrajem */
function inTights() {
  for (let seed = 1; seed < 4000; seed++) {
    const a = generatePerson(seed, { temp: 12, month: 4 });
    if (a.wear?.skirt && a.wear.shoes === 'leather' && a.palette[PART.SHIN] !== a.palette[PART.SKIN]) return a;
  }
  throw new Error('nikdo v punčochách');
}

preparedTest('hráč v punčochách nemá přes ně ponožky, stejně jako lidé na ulici', 4, async function* () {
  const a = inTights();
  yield;
  const dims = bodyDims(ARCHETYPES[a.arch].body);
  const socks = async (gear?: UltraGear, bare = false) => {
    const f = (await UltraFigure.create({ arch: a.arch, hair: undefined, palette: a.palette.map((c, i) => bare && i === PART.SHIN ? a.palette[PART.SKIN] : c), swim: false, wear: { ...a.wear!, bag: null, sock: 'crew' }, gear }, makeBones(dims), a.palette.map((c) => new Color(c)), dims, () => true))!;
    // s nohavicemi jsou boty v jedné síti
    const g = ((f.group.getObjectByName('ultra-shoes') ?? f.group.getObjectByName('ultra-jeans')) as SkinnedMesh).geometry, meta = g.getAttribute('aMeta');
    const n = Array.from(g.getIndex()!.array).filter((i) => Math.round(meta.getX(i)) === PART.DETAIL).length;
    f.dispose();
    return n;
  };
  const street = await socks();
  yield;
  const player = await socks({});
  yield;
  const crew = await socks({}, true);
  yield;
  expect(player).toBe(street); expect(crew).toBeGreaterThan(player * 5);
});

it.each([['woman', 'shirt', 'skirt'], ['woman', 'tee', 'jeans'], ['man', 'coat', 'jeans']])('taška přes tělo (%s, %s, %s) visí před oděvem a popruh z ní vychází', async (id, torso, bottom) => {
  const body = await loadUltraBody(id), dims = bodyDims(BODIES.findIndex((b) => b.id === id)), k = dims.height / 1.78, chest = new Vector3().fromArray(body.bones[BONE.CHEST]);
  const g = bagGeometry('crossbody', body, torso, dims, bottom), p = g.getAttribute('position'), az = 52 * Math.PI / 180, y = body.bones[BONE.PELVIS][1];
  const out = new Vector3(Math.sin(az), 0, Math.cos(az)), side = new Vector3(out.z, 0, -out.x), v = new Vector3();
  // nejvzdálenější místo oděvu ve směru tašky za její plochou
  let cloth = 0, back = Infinity, wide = 0;
  for (const part of [torso, bottom]) {
    const q = body.parts.get(part)!.geometry, at = q.getAttribute('position'), meta = q.getAttribute('aMeta');
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i);
      if (Math.abs(v.y - y) > 0.07 * k || Math.round(meta.getX(i)) === PART.SLEEVE) continue;
      v.sub(chest); if (Math.abs(v.dot(side)) < 0.08 * k) cloth = Math.max(cloth, v.dot(out));
    }
  }
  const low: Vector3[] = [], high: Vector3[] = [], top = y + 0.0925 * k;
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); if (Math.abs(v.y - y) < 0.07 * k) low.push(v.clone().sub(chest)); else if (v.y > top + 0.005 && v.y < top + 0.05 * k) high.push(v.clone().sub(chest)); }
  for (const q of low) { back = Math.min(back, q.dot(out)); wide = Math.max(wide, Math.abs(q.dot(side))); }
  expect(cloth).toBeGreaterThan(0.08); expect(back).toBeGreaterThan(cloth - 0.012); expect(wide * 2).toBeGreaterThan(0.2 * k);
  // popruh nad oběma rohy tašky, ne až u boku za ní
  for (const m of [-1, 1]) expect(high.some((q) => Math.abs(q.dot(side) - m * 0.103 * k) < 0.045 * k && q.dot(out) > back - 0.04)).toBe(true);
});

it.each(['crossbody', 'shoulder'] as const)('%s: taška jde při chůzi s pánví a popruh s trupem', async (kind) => {
  const a = inTights(), dims = bodyDims(ARCHETYPES[a.arch].body), bones = makeBones(dims), k = dims.height / 1.78;
  const f = (await UltraFigure.create({ arch: a.arch, hair: undefined, palette: a.palette, swim: false, wear: { ...a.wear!, bag: kind }, gear: {} }, bones, a.palette.map((c) => new Color(c)), dims, () => true))!;
  const bag = bones[BONE.CHEST].children.find((o) => o.name === `ultra-wear-${kind}`) as SkinnedMesh, weight = bag.geometry.getAttribute('skinWeight'), p = bag.geometry.getAttribute('position'), root = new Group();
  expect(bag.isSkinnedMesh).toBe(true); expect(bag.skeleton.bones[BONE.CHEST]).toBe(bones[BONE.CHEST]);
  for (let i = 0; i < p.count; i++) expect(weight.getX(i) + weight.getY(i) + weight.getZ(i)).toBeCloseTo(1, 4);
  root.add(bones[0], f.group);
  const hips = bones[0].position.y, o = newPose(), v = new Vector3(), at = new Vector3(), low = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) < hips);
  const rows = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) > hips + 0.25 * k);
  expect(low.length).toBeGreaterThan(100); expect(rows.length).toBeGreaterThan(50);
  for (const phase of [0, 0.25, 0.5, 0.75]) {
    gaitPose(dims, phase, gaitParams(1.4, dims.height), o);
    bones.forEach((b, i) => b.rotation.set(o.rot[i * 3], o.rot[i * 3 + 1], o.rot[i * 3 + 2]));
    bones[0].position.y = hips + o.pelvisY; root.updateMatrixWorld(true);
    // poloha vůči pánvi se nemění
    for (const i of low) {
      bag.applyBoneTransform(i, v.fromBufferAttribute(p, i)); v.applyMatrix4(bag.matrixWorld); bones[0].worldToLocal(v);
      expect(v.distanceTo(at.fromBufferAttribute(p, i).setY(p.getY(i) - hips))).toBeLessThan(0.004);
    }
  }
  f.dispose();
});

// dřív pevných 10 % výšky kyčlí: u širších těl vyčnívalo stehno bokem kabátu ven
it.each(BODIES)('látka se vsedě ohýbá až za bokem nohavice podle šířky těla ($id)', async ({ id }) => {
  const body = await loadUltraBody(id), [x, y] = body.bones[BONE.L_THIGH], p = body.parts.get('jeans')!.geometry.getAttribute('position');
  let wide = 0;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - y + 0.06) < 0.08) wide = Math.max(wide, Math.abs(p.getX(i)) - Math.abs(x));
  expect(thighSide(body) - wide, id).toBeGreaterThan(0.01); expect(thighSide(body) - wide, id).toBeLessThan(0.03);
});

it.each(['man', 'woman'])('předek kabátu a bundy leží vsedě nad stehny (%s)', async (id) => {
  const body = await loadUltraBody(id), index = BODIES.findIndex((b) => b.id === id), dims = bodyDims(index), bones = makeBones(dims), rig = extendSkeleton(bones, body.bones), out = newPose(), root = new Group();
  pedPose(dims, index, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 0, hold: 0, cycle: 1.4, time: 0, sit: 'back' }, out);
  bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
  bones[0].position.set(0, dims.hipY + out.pelvisY, out.pelvisZ); root.add(bones[0]); root.updateMatrixWorld(true); rig.skeleton.update();
  const posed = (name: string, keep: (v: Vector3) => boolean) => {
    const g = body.parts.get(name)!.geometry, mesh = new SkinnedMesh(g), p = g.getAttribute('position'), n = g.getAttribute('normal'), list: { at: Vector3; n: Vector3; low: boolean }[] = [];
    mesh.bind(rig.skeleton, new Matrix4());
    for (let i = 0; i < p.count; i++) {
      const rest = new Vector3().fromBufferAttribute(p, i), end = new Vector3().fromBufferAttribute(n, i).multiplyScalar(0.001).add(rest);
      if (!keep(rest)) continue;
      const low = rest.y < dims.hipY - 0.06, at = mesh.applyBoneTransform(i, rest);
      list.push({ at, n: mesh.applyBoneTransform(i, end).sub(at).normalize(), low });
    }
    return list;
  };
  const legs = posed('jeans', (v) => v.y < dims.hipY + 0.15);
  for (const name of ['coat', 'jacket']) {
    const front = posed(name, (v) => v.z > 0.05 && v.y < dims.hipY + 0.1), deep = front.filter((c) => {
      const near = legs.reduce((a, b) => (b.at.distanceToSquared(c.at) < a.at.distanceToSquared(c.at) ? b : a));
      return c.at.clone().sub(near.at).dot(near.n) < -0.004;
    });
    // v ohybu kyčle se látka mačká (dřív tam byla pod povrchem čtvrtina předku); na stehně smí být nejvýš jeden vrchol v záhybu mezi nohama
    expect(deep.length / front.length, name).toBeLessThan(0.12); expect(deep.filter((c) => c.low).length, `${name} na stehně`).toBeLessThan(2);
  }
  rig.dispose();
});

const drape = scalarGlsl(SKIRT_DRAPE) as (p: Vector3, side: number, hip: Vector3, along: Vector3, len: number, near: Vector3, far: Vector3, sits: number) => void;
/** bez plnějšího profilu a s látkou, která jen klesá: sukně spadlá mezi nohy */
const fallen = scalarGlsl(SKIRT_DRAPE.replace('sqrt(1.0 - f4 * f4)', '0.0')) as typeof drape;
const panel = scalarGlsl(SKIRT_PANEL) as (p: Vector3, hip: Vector3, along: Vector3, len: number, far: Vector3, hangs: number) => void;
const onSeat = scalarGlsl(SKIRT_SEAT) as (p: Vector3, hip: Vector3, along: Vector3, len: number, seat: number, sits: number) => void;
const rest = scalarGlsl(COAT_REST) as (p: Vector3, hip: Vector3, along: Vector3, aside: Vector3, side: number, top: number, rests: number) => void;

it('ležící na zemi má paže a ruce na zemi, ne ve vzduchu nad tělem, u každého těla', async () => {
  for (const [index, { id }] of BODIES.entries()) {
    const body = await loadUltraBody(id), dims = bodyDims(index), bones = makeBones(dims), rig = extendSkeleton(bones, body.bones), out = newPose(), root = new Group(), k = dims.height / 1.78, v = new Vector3();
    pedPose(dims, index, { state: STATE.LIE, prev: STATE.LIE, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.4, time: 0 }, out);
    bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
    bones[0].position.set(0, dims.hipY + out.pelvisY, out.pelvisZ); root.add(bones[0]); root.updateMatrixWorld(true); rig.skeleton.update();
    const g = body.parts.get('jeans')!.geometry, m = new SkinnedMesh(g), p = g.getAttribute('position');
    m.bind(rig.skeleton, new Matrix4());
    let ground = Infinity;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); if (v.y > dims.hipY - 0.1 * k) ground = Math.min(ground, m.applyBoneTransform(i, v).y); }
    for (const side of [0, 1]) {
      const wrist = rig.skeleton.bones[ultraBone(side ? 'R_HAND' : 'L_HAND')].getWorldPosition(v);
      // osa zápěstí: ruka má na tloušťku 5–6 cm; dřív byla 15–23 cm nad zemí
      expect(wrist.y - ground, `${id}/${side}`).toBeGreaterThan(0.035); expect(wrist.y - ground, `${id}/${side}`).toBeLessThan(0.1);
      expect(Math.abs(wrist.x), `${id}/${side} vedle boku`).toBeGreaterThan(thighSide(body));
    }
    rig.dispose();
  }
});

it.each(BODIES.map(({ id }, index) => ({ id, index })))('hlava ležícího leží na podložce: týl, čepice i drdol nejvýš 2 cm nad ní ($id)', async ({ id, index }) => {
  const v = new Vector3();
  for (const [hair, cap, scarf] of [['short', false, null], ['bun', false, null], ['short', true, null], ['short', true, 0x884422]] as const) {
    const a = generatePerson(1, { temp: 8 }), dims = bodyDims(index), bones = makeBones(dims), out = newPose(), root = new Group(), arch = ARCHETYPES.findIndex((q) => q.body === index), pad = seatHeight(PIVOTS, index);
    const f = (await UltraFigure.create({ arch, hair, palette: a.palette, swim: false, wear: { ...a.wear!, bag: null, scarf, costume: undefined, head: cap ? 'beanie' : null }, gear: {} }, bones, a.palette.map((c) => new Color(c)), dims, () => true))!;
    pedPose(dims, index, { state: STATE.LIE, prev: STATE.LIE, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.4, time: 0 }, out);
    bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
    bones[0].position.set(0, dims.hipY + out.pelvisY, out.pelvisZ); root.add(bones[0], f.group);
    f.move({ dt: 0, speed: 0, state: 'sit', phase: 0, root, body: true, arms: false, look: null, pillow: { y: pad, weight: 1 } });
    root.updateMatrixWorld(true);
    let low = Infinity, caps = 0;
    f.group.traverse((o) => {
      if (!/^ultra-(skin|cap|scarf|hair-bun)$/.test(o.name)) return;
      const m = o as SkinnedMesh, p = m.geometry.getAttribute('position');
      const meta = m.geometry.getAttribute('aMeta');
      m.skeleton.update();
      // čepice se šálou je jedna síť, čepice v ní má číslo dílu 1
      if (o.name === 'ultra-cap' || o.name === 'ultra-scarf' && Array.from({ length: p.count }, (_, i) => meta.getW(i)).includes(1)) caps++;
      for (const i of new Set(Array.from(m.geometry.getIndex()!.array))) if (p.getY(i) > dims.chinY && (o.name !== 'ultra-scarf' || meta.getW(i) === 1)) low = Math.min(low, m.applyBoneTransform(i, v.fromBufferAttribute(p, i)).y);
    });
    const at = `${id}, ${cap ? 'čepice' : hair}${scarf ? ' se šálou' : ''}`;
    if (scarf) expect(caps, at).toBeGreaterThan(0);
    expect(low - pad, at).toBeLessThan(0.02); expect(low - pad, at).toBeGreaterThan(-0.02);
    f.dispose();
  }
}, 30000);

it.each(BODIES)('cíp šály leží vleže na oděvu: ani nad ním netrčí, ani se do něj neboří ($id)', async ({ id }) => {
  for (const under of ['coat', 'jacket', 'shirt']) {
    const body = await loadUltraBody(id), part = body.parts.get('scarf'), cloth = body.parts.get(under)?.geometry;
    if (!part || !cloth) continue;
    const at = `${id}/${under}`, index = BODIES.findIndex((b) => b.id === id), k = bodyDims(index).height / 1.78, shoulder = body.bones[BONE.L_UPPER_ARM][1];
    const g = layScarf(part.geometry, cloth, shoulder, k), p = g.getAttribute('position'), gap = g.getAttribute('aGap');
    expect(layScarf(part.geometry, cloth, shoulder, k), at).toBe(g);
    const mesh = new Mesh(cloth, new MeshBasicMaterial({ side: DoubleSide })), ray = new Raycaster(), high: number[] = [];
    const clothHit = rayBands([mesh]);
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > shoulder) { expect(gap.getX(i), `${at} smyčka`).toBe(0); continue; }
      if (p.getY(i) > shoulder - 0.07 * k || p.getZ(i) < 0.05 * k || i % 3) continue;
      ray.set(new Vector3(p.getX(i), p.getY(i), 1), new Vector3(0, 0, -1));
      const hit = clothHit(ray);
      if (hit) high.push(p.getZ(i) - gap.getX(i) - hit.point.z);
    }
    expect(high.length, at).toBeGreaterThan(20);
    expect(Math.min(...high), `${at} v oděvu`).toBeGreaterThan(0.002 * k);
    expect(Math.max(...high), `${at} nad oděvem`).toBeLessThan(0.045 * k);
  }
});

/** první člověk se šálou pro každé tělo a střih */
const scarfed = (() => {
  const found = new Map<string, readonly [number, ReturnType<typeof generatePerson>]>();
  for (let seed = 1; seed < 400; seed++) {
    const a = generatePerson(seed, { temp: -1, month: 1 }), { body, cut } = ARCHETYPES[a.arch];
    if (a.wear?.scarf != null && !found.has(`${body}/${cut}`)) found.set(`${body}/${cut}`, [seed, a]);
  }
  return [...found.values()];
})();
preparedTest('šála se na oděv položí předem po kouskách, konstruktor postavy už nic nepočítá', scarfed.length, async function* () {
  const real = layScarf;
  let worst = 0, calls = 0;
  const lay = vi.spyOn(scarves, 'layScarf').mockImplementation((scarf, cloth, shoulder, k) => {
    const read = vi.spyOn(cloth, 'getIndex');
    const g = real(scarf, cloth, shoulder, k);
    worst = Math.max(worst, read.mock.calls.length); calls++;
    read.mockRestore();
    return g;
  });
  try {
    for (const [seed, a] of scarfed) {
      const dims = bodyDims(ARCHETYPES[a.arch].body), before = calls;
      const f = (await UltraFigure.create({ arch: a.arch, hair: undefined, palette: a.palette, swim: false, wear: { ...a.wear!, bag: null }, gear: {} }, makeBones(dims), a.palette.map((c) => new Color(c)), dims, () => true))!;
      expect(f.group.getObjectByName('ultra-scarf'), `${seed}`).toBeTruthy();
      expect(calls, `${seed}`).toBe(before + 1);
      f.dispose();
      yield;
    }
  } finally { lay.mockRestore(); }
  expect(scarfed.length).toBeGreaterThan(5);
  expect(worst).toBe(0);
}, 10_000);

it('předek kabátu vleže leží na stehnech a netrčí nad nimi, u každého těla', async () => {
  let stuck = -Infinity;
  for (const [index, { id }] of BODIES.entries()) {
    const body = await loadUltraBody(id), dims = bodyDims(index), bones = makeBones(dims), rig = extendSkeleton(bones, body.bones), out = newPose(), root = new Group(), k = dims.height / 1.78;
    pedPose(dims, index, { state: STATE.LIE, prev: STATE.LIE, blend: 1, phase: 0, amp: 1, hold: 0, cycle: 1.4, time: 0 }, out);
    bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
    bones[0].position.set(0, dims.hipY + out.pelvisY, out.pelvisZ); root.add(bones[0]); root.updateMatrixWorld(true); rig.skeleton.update();
    const side = thighSide(body), top = thighTop(body), world = (b: number) => bones[b].getWorldPosition(new Vector3());
    const posed = (name: string, front: number, coat: boolean) => {
      const g = body.parts.get(name)!.geometry, mesh = new SkinnedMesh(g), p = g.getAttribute('position'), list: { at: Vector3; up: number; raw: number; s: number }[] = [];
      mesh.bind(rig.skeleton, new Matrix4());
      for (let i = 0; i < p.count; i++) {
        const q = new Vector3().fromBufferAttribute(p, i);
        if (q.z < front || q.y > dims.hipY - 0.13 * k || Math.abs(q.x) > 0.2 * k) continue;
        const own = q.x > 0 ? 1 : -1, hip = world(own > 0 ? BONE.L_THIGH : BONE.R_THIGH), along = world(own > 0 ? BONE.L_SHIN : BONE.R_SHIN).sub(hip).normalize(), aside = new Vector3(along.z, 0, -along.x).normalize().multiplyScalar(own);
        mesh.applyBoneTransform(i, q);
        const from = q.clone().sub(hip), s = from.dot(along), past = coat ? Math.max(0, from.dot(aside) - side) : 0, axis = hip.y + along.y * s;
        q.addScaledVector(aside, -past); q.y -= past;
        const raw = q.y - axis;
        if (coat) rest(q, hip, along, aside, side, top, 1);
        list.push({ at: q, up: q.y - axis, raw, s });
      }
      return list;
    };
    const legs = posed('jeans', 0, false);
    // jen kabát: krátká bunda na stehna skoro nesahá a `coatRest` nemá
    const front = posed('coat', 0.03, true);
    expect(front.length, id).toBeGreaterThan(20);
    expect(Math.max(...front.map((c) => c.up)), `${id} trčí, dřív ${Math.max(...front.map((c) => c.raw))}`).toBeLessThan(top + 0.02 * k);
    stuck = Math.max(stuck, Math.max(...front.map((c) => c.raw)) - top - 0.02 * k);
    const deep = front.filter((c) => c.raw > 0 && legs.some((l) => Math.hypot(l.at.x - c.at.x, l.at.z - c.at.z) < 0.012 && l.at.y > c.at.y + 0.006));
    expect(deep.length / front.length, `${id} pod nohavicí`).toBeLessThan(0.05);
    rig.dispose();
  }
  // bez úpravy by předek trčel, test tedy opravdu něco měří
  expect(stuck).toBeGreaterThan(0.02);
});

describe('sed v sukni', () => {
  const women = BODIES.map((b, i) => ({ ...b, i })).filter((b) => b.female);
  const seatedRig = async (id: string, index: number, over: Partial<Parameters<typeof pedPose>[2]>) => {
    const body = await loadUltraBody(id), dims = bodyDims(index), bones = makeBones(dims), rig = extendSkeleton(bones, body.bones), out = newPose(), root = new Group();
    pedPose(dims, index, { state: STATE.SIT, prev: STATE.SIT, blend: 1, phase: 0, amp: 0, hold: 0, cycle: 1.4, time: 0, ...over }, out);
    bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
    bones[0].position.set(0, dims.hipY + out.pelvisY, out.pelvisZ);
    closeKnees(bones, dims, 1);
    root.add(bones[0]); root.updateMatrixWorld(true); rig.skeleton.update();
    return { body, dims, bones, rig };
  };
  const at = (b: { getWorldPosition(v: Vector3): Vector3 }) => b.getWorldPosition(new Vector3());
  /** 'voz' = nejmenší postava na sedadle metra: stehna klesají, aby chodidla stála na podlaze */
  const posture = (index: number, amp: number | null | 'voz'): Partial<Parameters<typeof pedPose>[2]> => {
    if (amp !== 'voz') return amp === null ? {} : { state: STATE.LIE, prev: STATE.LIE, amp };
    const k = Math.min(...BODIES[index].scale), { top, tilt } = SEAT_BACKS.metro;
    return { rest: { z: 0, tilt, drop: seatedY(top, seatHeight(PIVOTS, index, k)) / k } };
  };

  it('kolena i kotníky jsou u sebe ve všech způsobech sezení, i s nataženýma nohama', async () => {
    const styles = new Set([undefined, 'back' as const, 'apart' as const, ...Array.from({ length: 40 }, (_, k) => cabinStyle(k * 7919, true))]);
    for (const { id, i } of women) for (const over of [...[...styles].map((sit) => ({ sit })), { state: STATE.LIE, prev: STATE.LIE }]) {
      const { dims, bones, rig } = await seatedRig(id, i, over), H = dims.height, name = `${id} ${JSON.stringify(over)}`;
      for (const [l, r] of [[BONE.L_SHIN, BONE.R_SHIN], [BONE.L_FOOT, BONE.R_FOOT]]) {
        expect(Math.abs(at(bones[l]).x - at(bones[r]).x), name).toBeLessThan(0.075 * H); expect(at(bones[l]).x, name).toBeGreaterThan(0.015 * H);
        expect(at(bones[l]).distanceTo(at(bones[r])), name).toBeLessThan(0.075 * H);
      }
      rig.dispose();
    }
  });

  it('díl pod lemem je vestoje složený na nulu a body přidané do předku mají platné váhy i normály', async () => {
    for (const { id } of women) {
      const { geometry: g, index } = (await loadUltraBody(id)).parts.get('skirt')!, p = g.getAttribute('position'), n = g.getAttribute('normal'), w = g.getAttribute('skinWeight'), hang = g.getAttribute('aHang'), v = new Vector3();
      const at = (i: number) => new Vector3().fromBufferAttribute(p, index[i]);
      let low = 0;
      for (const a of Object.values(g.attributes)) expect(a.count, id).toBe(p.count);
      for (let i = 0; i < p.count; i++) {
        low += hang.getX(i);
        expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i), `${id} ${i}`).toBeCloseTo(1, 1);
        expect(v.fromBufferAttribute(n, i).length(), `${id} ${i}`).toBeGreaterThan(0.8);
      }
      expect(low, id).toBeGreaterThan(8); expect(low, id).toBeLessThan(16);
      for (let t = 0; t < index.length; t += 3) if (hang.getX(index[t]) + hang.getX(index[t + 1]) + hang.getX(index[t + 2]) > 0) expect(new Triangle(at(t), at(t + 1), at(t + 2)).getArea(), id).toBeLessThan(1e-7);
    }
  });

  for (const { id, style, index, amp } of women.flatMap(b => (['pencil', 'aline', 'midi'] as const).flatMap(style =>
    ([null, 'voz', LIE_AMP.rest, LIE_AMP.lie] as const).map(amp => ({ id: b.id, index: b.i, style, amp }))
  ))) preparedTest(`lem uzavírá prostor mezi stehny vsedě, s nataženýma nohama i vpololeže (${id}, ${style}, ${amp})`, 2, async function* () {
    const { body, dims, bones, rig } = await seatedRig(id, index, posture(index, amp)), legs = skirtLegs(body);
    const skirt = body.parts.get('skirt')!, tris: Triangle[] = [], v = new Vector3(), near = new Vector3(...legs.near), far = new Vector3(...legs.far);
    let top = 0;
    const cloth = skirt.geometry.getAttribute('position');
    for (let i = 0; i < cloth.count; i++) top = Math.max(top, cloth.getY(i));
    const [flare, long] = style === 'pencil' ? [0, 1] : SKIRTS[style], seat = at(bones[0]).y - SEAT_HIP * dims.height;
    const add = (g: BufferGeometry, wear: boolean) => {
      const mesh = new SkinnedMesh(g), p = g.getAttribute('position'), index = g.getIndex()!, pts: Vector3[] = [];
      mesh.bind(rig.skeleton, new Matrix4());
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const own = v.x < 0 ? -1 : 1;
        if (wear) { const down = Math.max(0, top - v.y), wide = Math.min(1, Math.max(0, (down - 0.06) / 0.36)); v.x *= 1 + flare * wide * 0.3; v.y -= Math.max(0, down - 0.12) * (long - 1); }
        const q = mesh.applyBoneTransform(i, v.clone());
        if (wear) {
          const T = bones[own > 0 ? BONE.L_THIGH : BONE.R_THIGH], hip = at(T), along = at(bones[own > 0 ? BONE.L_SHIN : BONE.R_SHIN]).sub(hip).normalize();
          drape(q, own, hip, along, legs.len, near, far, 1);
          panel(q, hip, along, legs.len, far, g.getAttribute('aHang').getX(i));
          onSeat(q, hip, along, legs.len, seat + 0.014, 1);
        }
        pts.push(q);
      }
      for (let i = 0; i < index.count; i += 3) tris.push(new Triangle(pts[index.getX(i)], pts[index.getX(i + 1)], pts[index.getX(i + 2)]));
      return pts;
    };
    const worn = add(skirt.geometry, true), cut = tris.length;
    add(maskedGeometry(id, 'skin', body.parts.get('skin')!, garmentMask(['shirt', 'skirt', 'shoes'])), false);
    expect(worn.every((q) => Number.isFinite(q.x + q.y + q.z))).toBe(true);
    yield;
    // pohled zepředu z výšky očí sedícího a z půl metru nad zemí: paprsek mezi koleny nesmí doletět hluboko pod sukni
    const knee = at(bones[BONE.L_SHIN]), k = dims.height / 1.67, ray = new Ray(), hit = new Vector3();
    // Sousední trojúhelníky sítě mají obvykle blízké souřadnice.
    // Obal skupiny dovolí přeskočit jen ty, které paprsek jistě mine.
    const groups: { faces: Triangle[]; box: Box3 }[] = [];
    for (let i = 0; i < tris.length; i += 32) {
      const faces = tris.slice(i, i + 32), box = new Box3();
      for (const t of faces) box.expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
      groups.push({ faces, box: box.expandByScalar(1e-9) });
    }
    const first = () => {
      let z = -Infinity;
      for (const { faces, box } of groups) {
        if (!ray.intersectsBox(box)) continue;
        for (const t of faces) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit)) z = Math.max(z, hit.z);
      }
      return z;
    };
    const map: string[] = [];
    let deep = 0, n = 0;
    for (const eye of [seat + 0.45 * dims.height, 0.5]) for (let y = 0.13; y >= -0.05; y -= 0.0075) {
      if (eye === 0.5 && y === 0.13) yield;
      let row = '';
      for (let x = -0.09; x <= 0.0901; x += 0.0075) {
        ray.origin.set(0, eye, knee.z + 2.5); ray.direction.set(x * k, knee.y + y * k, knee.z).sub(ray.origin).normalize();
        const z = first(); n++;
        let under = false;
        if (z > -Infinity && z < knee.z - 0.55 * legs.len) {
          // kousek za lemem je nad paprskem látka: vlétl pod sukni, ne přes klín na břicho
          ray.at((knee.z - 0.3 * legs.len - ray.origin.z) / ray.direction.z, ray.origin); ray.direction.set(0, 1, 0);
          under = tris.slice(0, cut).some((t) => ray.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.y > ray.origin.y);
        }
        // vodorovná stehna klouže paprsek i těsně nad kůží pod okrajem látky, to není mezera mezi nohama
        if (under && (amp === null || amp === 'voz' || Math.abs(x) < 0.04)) deep++;
        row += under ? 'X' : z === -Infinity ? '.' : z < knee.z - 0.55 * legs.len ? '-' : z < knee.z - 0.2 * legs.len ? '+' : 'o';
      }
      map.push(row);
    }
    expect(n).toBeGreaterThan(1000); expect(deep / n, `natažení ${amp}: ${deep}/${n}\n${map.join('\n')}`).toBeLessThan(0.004);
    rig.dispose();
  });

  it.each(women.flatMap((b) => (['pencil', 'aline', 'midi'] as const).map((style) => [b.id, style, b.i] as const)))('stehna sedícího, sedícího s nataženýma nohama, pololežícího ani ležícího sukní neprostupují (%s, %s)', async (id, style, index) => {
    for (const amp of [null, 'voz', LIE_AMP.rest, LIE_AMP.lie, LIE_AMP.flat] as const) {
    const { body, dims, bones, rig } = await seatedRig(id, index, posture(index, amp)), legs = skirtLegs(body), v = new Vector3(), near = new Vector3(...legs.near), far = new Vector3(...legs.far);
    const skirt = body.parts.get('skirt')!.geometry, cloth = skirt.getAttribute('position'), [flare, long] = style === 'pencil' ? [0, 1] : SKIRTS[style], seat = at(bones[0]).y - SEAT_HIP * dims.height;
    let top = 0;
    for (let i = 0; i < cloth.count; i++) top = Math.max(top, cloth.getY(i));
    // stejný přechod jako `upright` v shaderu
    const up = new Vector3(0, 1, 0).applyQuaternion(bones[BONE.CHEST].getWorldQuaternion(new Quaternion())).y, upright = MathUtils.smoothstep(up, 0.25, 0.55);
    const pose = (g: BufferGeometry, sits: number | null, laid = drape, seated = onSeat) => {
      const mesh = new SkinnedMesh(g), p = g.getAttribute('position'), pts: Vector3[] = [];
      mesh.bind(rig.skeleton, new Matrix4());
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const own = v.x < 0 ? -1 : 1;
        if (sits !== null) { const down = Math.max(0, top - v.y), wide = Math.min(1, Math.max(0, (down - 0.06) / 0.36)); v.x *= 1 + flare * wide * 0.3; v.y -= Math.max(0, down - 0.12) * (long - 1); }
        const q = mesh.applyBoneTransform(i, v.clone());
        if (sits !== null) {
          const T = bones[own > 0 ? BONE.L_THIGH : BONE.R_THIGH], hip = at(T), along = at(bones[own > 0 ? BONE.L_SHIN : BONE.R_SHIN]).sub(hip).normalize();
          laid(q, own, hip, along, legs.len, near, far, sits);
          panel(q, hip, along, legs.len, far, g.getAttribute('aHang').getX(i) * sits);
          seated(q, hip, along, legs.len, seat + 0.014, 1);
        }
        pts.push(q);
      }
      return pts;
    };
    const bare3 = maskedGeometry(id, 'skin', body.parts.get('skin')!, garmentMask(['shirt', 'skirt', 'shoes'])), used = new Set(bare3.getIndex()!.array), bone = bare3.getAttribute('skinIndex'), weight = bare3.getAttribute('skinWeight');
    // jen nohy: nad sukní je břicho pod svrškem
    const leg = (i: number) => { let w = 0; for (let c = 0; c < 4; c++) if ([BONE.L_THIGH, BONE.R_THIGH, BONE.L_SHIN, BONE.R_SHIN].includes(bone.getComponent(i, c) as never)) w += weight.getComponent(i, c); return used.has(i) && w > 0.6; };
    const T = [BONE.L_THIGH, BONE.R_THIGH].map((b) => at(bones[b])), S = [BONE.L_SHIN, BONE.R_SHIN].map((b) => at(bones[b]));
    /** lem klesá mezi kolena, těsně u něj smí být stehno o centimetr výš než spojnice bodů látky */
    const near1 = (q: Vector3) => { const i = q.x < 0 ? 1 : 0, along = S[i].clone().sub(T[i]).normalize(); return q.clone().sub(T[i]).dot(along) > 0.6 * legs.len ? 0.01 : 0.003; };
    const index3 = skirt.getIndex()!, skin = pose(bare3, null).filter((_, i) => leg(i)), ray = new Ray(new Vector3(), new Vector3(0, 1, 0)), hit = new Vector3();
    /** kolik bodů kůže leží nad látkou, která je má zakrývat */
    const bare = (sits: number, laid = drape): number => {
      const worn = pose(skirt, sits, laid), tris: Triangle[] = [];
      for (let i = 0; i < index3.count; i += 3) tris.push(new Triangle(worn[index3.getX(i)], worn[index3.getX(i + 1)], worn[index3.getX(i + 2)]));
      return skin.filter((q) => {
        if (q.z < at(bones[0]).z - 0.05) return false;
        let high = -Infinity;
        ray.origin.set(q.x, q.y - 0.5, q.z);
        for (const t of tris) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit)) high = Math.max(high, hit.y);
        return high > seat + 0.04 && q.y > high + near1(q);
      }).length;
    };
    expect(bare(upright), `natažení ${amp}`).toBe(0);
    // z boku, od úrovně sedáku nahoru: před lemem nesmí být první na paprsku kůže
    const beside = (seated: typeof onSeat): number => {
      const worn = pose(skirt, 1, drape, seated), legs3 = bare3.getIndex()!, cut = index3.count / 3, tris: Triangle[] = [], along = S[0].clone().sub(T[0]).normalize(), side = new Ray(new Vector3(), new Vector3(-1, 0, 0));
      for (const [g, pts] of [[index3, worn], [legs3, pose(bare3, null)]] as const) for (let i = 0; i < g.count; i += 3) tris.push(new Triangle(pts[g.getX(i)], pts[g.getX(i + 1)], pts[g.getX(i + 2)]));
      // vnější bok lemu, vpředu uprostřed je sukně delší
      const outer = worn.filter((q) => q.x > T[0].x).map((q) => q.clone().sub(T[0]).dot(along)).sort((a, b) => b - a), hem = outer[3] / legs.len - 0.08;
      let n = 0;
      for (let up = 0.06; up > -0.035; up -= 0.01) for (let ahead = 0.1; ahead < hem; ahead += 0.03) {
        side.origin.copy(T[0]).addScaledVector(along, ahead * legs.len).add(v.set(2, up, 0));
        let first = -1, far1 = -Infinity;
        tris.forEach((t, i) => { if (side.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.x > far1) { far1 = hit.x; first = i; } });
        if (first >= cut) n++;
      }
      return n;
    };
    // dětem ve voze nohy visí; delší sukně visí přes kolena, pod nimi je z boku vidět kousek lýtka
    if (id !== 'girl' && (amp === 'voz' || amp === null && style !== 'midi')) expect(beside(onSeat), `z boku ${amp}`).toBeLessThan(style === 'midi' ? 9 : 2);
    if (id !== 'girl' && amp === 'voz') expect(beside((q, h, a, len, y, sits) => onSeat(q, h, a.clone().setY(0), len, y, sits))).toBeGreaterThan(30);
    // sukně spadlá mezi nohy by stehna propustila, test tedy opravdu něco měří
    if (amp === LIE_AMP.lie) expect(bare(1, fallen)).toBeGreaterThan(2);
    rig.dispose();
    }
  });
});
