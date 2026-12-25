import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as THREE from 'three';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ARCHETYPES, BODIES } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import { trunkGap, type Trunk } from '../../src/people/ultra/ultraReach';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { ultraBone } from '../../src/people/ultra/ultraRig';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';
import { acquireAvatarGeometry, bodyDims, releaseAvatarGeometry } from '../../src/player/avatarRig';
import { snackNod, type SnackItem } from '../../src/player/snackPose';

vi.mock('../../src/people/ultra/ultraAssets', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new THREE.Texture() }));
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

const ITEMS: SnackItem[] = ['mug', 'cup', 'trdelnik', 'tray'];
/** okraj věci u úst vůči středu úchopu, v metrech */
const RIM: Record<string, [number, number, number]> = { mug: [0, 0.045, -0.04], cup: [0, 0.07, -0.0475], trdelnik: [0, 0.108, -0.02] };
/** poloměr a výšky nádoby od úchopu (m) */
const HULL = { mug: [0.034, -0.05, 0.045], cup: [0.04, -0.07, 0.07], trdelnik: [0.035, -0.022, 0.108] } as const;
const at = new THREE.Vector3(), turn = new THREE.Quaternion(), p = new THREE.Vector3(), up = new THREE.Vector3();
const adults = BODIES.map((b, i) => ({ id: b.id, i, kind: b.kind })).filter((b) => b.kind !== 'child');

/** hráč s danou postavou; `ultra` = podrobná na téže kostře */
async function player(body: number, ultra: boolean): Promise<{ a: Avatar; trunk: Trunk | null }> {
  let look = generatePerson(1, { temp: 2, month: 12 });
  for (let seed = 2; ARCHETYPES[look.arch].body !== body; seed++) look = generatePerson(seed, { temp: 2, month: 12 });
  const a = new Avatar({ arch: look.arch, scale: look.scale });
  if (!ultra) return { a, trunk: null };
  const f = (await UltraFigure.create({ arch: look.arch, hair: undefined, palette: look.palette, swim: false, wear: look.wear, gear: {} }, a.bones, look.palette.map((c) => new THREE.Color(c)), a.dims, () => true))!;
  (a as unknown as { ultra: UltraFigure }).ultra = f;
  a.root.add(f.group);
  return { a, trunk: f.trunk };
}
/** ústa na povrchu tváře */
const lips = (a: Avatar) => { a.root.updateMatrixWorld(true); return a.bones[BONE.HEAD].localToWorld(a.detailed ? a.detailed.lips.clone() : new THREE.Vector3(0, a.dims.chinY - a.dims.neckY + 0.024 * a.dims.height, a.dims.lipZ)); };
/** postava v současné póze jako nehybná síť */
function frozen(a: Avatar): THREE.Mesh {
  let mesh: THREE.SkinnedMesh = a.mesh;
  a.detailed?.group.traverse((o) => { if (o.name === 'ultra-skin') mesh = o as THREE.SkinnedMesh; });
  const from = mesh.geometry.getAttribute('position'), g = new THREE.BufferGeometry(), v = new THREE.Vector3(), pos = new Float32Array(from.count * 3);
  for (let i = 0; i < from.count; i++) mesh.applyBoneTransform(i, v.fromBufferAttribute(from, i)).applyMatrix4(mesh.matrixWorld).toArray(pos, i * 3);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(mesh.geometry.getIndex());
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
}
/** jaký díl bodů `spots` vidí člověk stojící 1,5 m naproti */
function seen(body: THREE.Mesh, eyeY: number, spots: THREE.Vector3[]): number {
  const eye = new THREE.Vector3(0, eyeY, 1.6), ray = new THREE.Raycaster();
  return spots.filter((p) => { ray.set(eye, p.clone().sub(eye).normalize()); ray.far = eye.distanceTo(p) - 0.001; return !ray.intersectObject(body).length; }).length / spots.length;
}
const run = (a: Avatar, speed: number, n = 40) => { for (let i = 0; i < n; i++) a.animate(1 / 30, speed); };

for (const ultra of [false, true]) it.each(adults)(`${ultra ? 'podrobná' : 'jednoduchá'} postava donese jídlo a pití k ústům a v klidu ho drží před tělem, ve stoje i za chůze: $id`, async ({ i }) => {
  const { a, trunk } = await player(i, ultra), k = 1 / a.scale;
  a.root.position.set(12, 3, -7); a.root.rotation.y = 0.8;
  for (const item of ITEMS) for (const speed of [0, 1.4]) for (const bite of [0, 0.5, 1]) {
    a.setSnack({ item, bite }); run(a, speed);
    const name = `${item} ${speed} m/s sousto ${bite}`, mouth = lips(a);
    expect(a.snackAt(at, turn), name).toBe(true);
    if (item === 'tray') {
      // tácek je vodorovně, sousto u úst drží pravá ruka
      expect(up.set(0, 1, 0).applyQuaternion(turn).y, name).toBeGreaterThan(0.999);
      if (bite === 1) expect(a.pinchAt(1, p).distanceTo(mouth), name).toBeLessThan(0.03);
    } else {
      const rim = p.set(...RIM[item]).applyQuaternion(turn).add(at).distanceTo(mouth);
      if (bite === 1) expect(rim, name).toBeLessThan(0.02); else if (bite === 0) expect(rim, name).toBeGreaterThan(0.2);
      if (bite === 0) expect(up.set(0, 1, 0).applyQuaternion(turn).y, name).toBeGreaterThan(0.999);
    }
    // věc drží ruka
    a.palmAt(item === 'tray' ? 0 : 1, p).sub(at).applyQuaternion(turn.clone().invert());
    expect(Math.hypot(p.x, p.z), name).toBeLessThan(ultra ? 0.045 : 0.065);
    // podrobná ruka drží nádobu níž, ale pořád za její stěnu
    if (item !== 'tray') { expect(p.y, name).toBeLessThan(0.02); expect(p.y, name).toBeGreaterThan(HULL[item][1] - 0.025); }
    if (trunk) for (const side of item === 'tray' ? [0, 1] : [1]) {
      // předloktí ani dlaň neprocházejí oděvem
      const pelvis = a.bones[BONE.PELVIS], bones = a.detailed!.bones, from = bones[side ? BONE.R_FOREARM : BONE.L_FOREARM].getWorldPosition(new THREE.Vector3()), to = bones[ultraBone(side ? 'R_HAND' : 'L_HAND')].getWorldPosition(new THREE.Vector3());
      for (let t = 0.3; t <= 1; t += 0.1) expect(trunkGap(trunk, pelvis.worldToLocal(p.copy(from).lerp(to, t))), `${name}, ruka ${side}, ${t.toFixed(1)}`).toBeGreaterThan(0.02 * k);
    }
  }
  a.dispose();
}, 30_000);

for (const ultra of [false, true]) it.each(adults)(`${ultra ? 'podrobná' : 'jednoduchá'} ruka nezakryje zepředu sousto, hrnek ani trdelník a kousek u úst drží mezi palcem a prsty: $id`, async ({ i }) => {
  const { a } = await player(i, ultra);
  const hold = (item: SnackItem, bite: number) => { a.setSnack({ item, bite }); run(a, 0, 60); const mouth = lips(a); a.snackAt(at, turn); a.root.updateMatrixWorld(true); return mouth; };
  const mouth = hold('tray', 1), body = frozen(a), spots: THREE.Vector3[] = [], bit = a.pinchAt(1, new THREE.Vector3());
  // kousek je válec o poloměru 1,45 cm a výšce 2,2 cm
  for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) spots.push(new THREE.Vector3(x * 0.006, y * 0.005, Math.sqrt(0.0145 ** 2 - (x * 0.006) ** 2)).add(bit));
  expect(seen(body, mouth.y, spots)).toBeGreaterThan(0.5);
  // ruka se kousku dotýká: vzdálenost středu kousku od povrchu ruky (tváře se test netýká, ta je za ústy)
  const pos = body.geometry.getAttribute('position'), ix = body.geometry.getIndex()!, tri = new THREE.Triangle();
  let near = Infinity;
  for (let k = 0; k < ix.count; k += 3) { tri.setFromAttributeAndIndices(pos, ix.getX(k), ix.getX(k + 1), ix.getX(k + 2)); if (Math.max(tri.a.z, tri.b.z, tri.c.z) > mouth.z + 0.012) near = Math.min(near, tri.closestPointToPoint(bit, p).distanceTo(bit)); }
  expect(near).toBeLessThan(0.02);
  // a není na prst napíchnutý
  expect(near).toBeGreaterThan(0.006);
  for (const item of ['mug', 'cup', 'trdelnik'] as const) for (const bite of [0, 1]) {
    const face = hold(item, bite), [r, low, top] = HULL[item], wall: THREE.Vector3[] = [];
    for (let x = -3; x <= 3; x++) for (let y = 0; y <= 6; y++) wall.push(new THREE.Vector3(x * r * 0.28, low + (top - low) * (0.05 + 0.15 * y), Math.sqrt(r * r - (x * r * 0.28) ** 2) + 0.004).applyQuaternion(turn).add(at));
    expect(seen(frozen(a), face.y, wall), `${item} ${bite}`).toBeGreaterThan(ultra ? 0.5 : 0.3);
  }
  a.dispose();
}, 30_000);

it('trdelník se zkracuje shora, ruka zvedne zbytek výš; po dojedení se ruka spustí a věc zmizí', async () => {
  const { a } = await player(adults[0].i, false), hand = () => a.palmAt(1, new THREE.Vector3());
  a.setSnack({ item: 'trdelnik', bite: 1 }); run(a, 0); const full = hand();
  a.setSnack({ item: 'trdelnik', bite: 1, left: 0 }); run(a, 0); const stub = hand();
  expect(stub.distanceTo(lips(a))).toBeLessThan(full.distanceTo(lips(a)) - 0.03);
  a.setSnack({ item: 'trdelnik', bite: 0 }); run(a, 0);
  // přechod z klidu: ruka ani věc neskočí
  a.setSnack(null);
  let last = hand();
  for (let i = 0; i < 30; i++) { a.animate(1 / 60, 0); const now = hand(); expect(now.distanceTo(last)).toBeLessThan(0.05); last = now; }
  expect(a.snackAt(at, turn)).toBe(false);
  const free = new Avatar({ arch: a.arch, scale: a.scale }); run(free, 0); a.animate(0, 0);
  free.root.updateMatrixWorld(true);
  expect(Math.abs(free.palmAt(1, new THREE.Vector3()).y - hand().y)).toBeLessThan(0.02);
  // jinde než na nohou se nedrží
  a.setSnack({ item: 'mug', bite: 0 }); for (let i = 0; i < 40; i++) a.animate(1 / 30, 0, 'swim');
  expect(a.snackAt(at, turn)).toBe(false);
  a.dispose(); free.dispose();
});

it.each(adults)('bod úst jednoduché postavy leží na její tváři: $id', ({ i }) => {
  const arch = ARCHETYPES.findIndex((q) => q.body === i), d = bodyDims(i), face = new THREE.Mesh(acquireAvatarGeometry(arch), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const hit = new THREE.Raycaster(new THREE.Vector3(0, d.chinY + 0.024 * d.height, 1), new THREE.Vector3(0, 0, -1)).intersectObject(face)[0];
  expect(Math.abs(hit.point.z - d.lipZ)).toBeLessThan(0.004);
  releaseAvatarGeometry(arch);
});

it('při pití se hlava mírně zakloní, z vysokého kelímku a u dna víc; k jídlu se skloní', () => {
  const nod = (item: SnackItem, left = 1, bite = 1) => snackNod({ item, bite, left });
  expect(nod('mug')).toBeLessThan(-0.1);
  expect(nod('cup')).toBeLessThan(nod('mug'));
  expect(nod('cup', 0)).toBeLessThan(nod('cup'));
  expect(nod('cup', 0)).toBeGreaterThan(-0.4);
  expect(nod('trdelnik')).toBeGreaterThan(0);
  expect(Math.abs(nod('cup', 1, 0))).toBe(0);
});

it('jinou věc vezme ruka, až se s dosavadní spustí', async () => {
  const { a } = await player(0, false), low = () => { a.snackAt(at, turn); return a.root.worldToLocal(at.clone()).y; };
  a.setSnack({ item: 'mug', bite: 0 }); run(a, 0);
  const held = low();
  let gone = false, last = held;
  for (let k = 0; k < 60; k++) {
    a.setSnack({ item: 'trdelnik', bite: 0 }); a.animate(1 / 30, 0);
    if (!a.snackAt(at, turn)) { gone = true; continue; }
    const y = low();
    // spojitě dolů a zase nahoru, změna jen v okamžiku, kdy ruka nic nedrží
    if (!gone) { expect(Math.abs(y - last)).toBeLessThan(0.08); last = y; }
  }
  expect(gone).toBe(true);
  expect(a.snackAt(at, turn)).toBe(true);
  a.dispose();
});
