import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import { bodyOf, looseHair, maskedGeometry } from '../../src/people/ultra/ultraAssets';
import { endsOnCollar, layHair, prepareHair, type HairBed, type HairFall } from '../../src/people/ultra/ultraHairLay';
import { endShift } from '../../src/people/ultra/ultraHairStrands';
import { ultraBone } from '../../src/people/ultra/ultraRig';
import { BONE } from '../../src/player/avatarPose';
import { preparedTest } from '../lib/preparedTest';

/** těla a účesy, které generátor losuje, s kabátem (dívka s bundou) a šálou */
const CASES = [['woman', 'long', 'coat'], ['woman', 'ponytail', 'coat'], ['woman', 'bob', 'coat'], ['woman-bob', 'bob', 'coat'], ['senior-woman', 'long', 'coat'], ['girl', 'long', 'jacket'], ['girl', 'ponytail', 'jacket'], ['girl', 'bob', 'jacket']] as const;

for (const [id, style, torso] of CASES) preparedTest(`vlasy se šálou: ${id}, ${style}`, 2, async function* () {
  const file = new Uint8Array(readFileSync(`public/people-ultra/${id}.glb`)).buffer;
  await setImmediate();
  const body = bodyOf(await new GLTFLoader().parseAsync(file, '')), part = body.parts.get(`hair-${style}`)!;
  yield;
  const hair = part.geometry.clone().setIndex(Array.from(part.index)), shoulder = body.bones[BONE.L_UPPER_ARM][1], scarf = body.parts.get('scarf')!.geometry, k = body.bones[BONE.HEAD][1] / 1.4;
  const bed: HairBed[] = [{ geometry: body.parts.get('skin')!.geometry, below: shoulder + 0.02 * k }, { geometry: body.parts.get(torso)!.geometry }, { geometry: scarf, scarf: true }];
  const fall: HairFall | undefined = style === 'long' ? { from: shoulder, keep: 0.5 } : undefined;
  await prepareHair(hair, bed, k, fall);
  yield;
  const laid = layHair(hair, bed, k, fall), was = hair.getAttribute('position'), p = laid.getAttribute('position'), bone = laid.getAttribute('skinIndex'), weight = laid.getAttribute('skinWeight');
  const used = [...new Set(Array.from(hair.getIndex()!.array))], loop = scarf.getAttribute('position');
  let top = -Infinity;
  for (let i = 0; i < loop.count; i++) top = Math.max(top, loop.getY(i));
  // vlasy na zátylku pod culíkem zůstanou u hlavy, za šálu se vysune jen culík
  if (style === 'ponytail') {
    let nape = 0, count = 0;
    for (const i of used) {
      let head = 0;
      for (let c = 0; c < 4; c++) if (hair.getAttribute('skinIndex').getComponent(i, c) === BONE.HEAD) head += hair.getAttribute('skinWeight').getComponent(i, c);
      // culík sám je užší
      if (head < 0.99 || was.getZ(i) > -0.02 * k || Math.abs(was.getX(i)) < 0.042 * k || was.getY(i) > top + 0.1 * k) continue;
      count++; nape = Math.max(nape, Math.hypot(p.getX(i) - was.getX(i), p.getZ(i) - was.getZ(i)));
    }
    expect(count, 'vlasy na zátylku').toBeGreaterThan(5);
    expect(nape / k, 'zátylek neodstává').toBeLessThan(0.005);
  }
  let flare = 0, low = Infinity, ends = 0;
  for (const i of used) {
    // prameny u tváře a celé mikádo končí na šále: neodstávají od ní do stran ani dopředu a nezanoří se do ní
    if (style === 'bob' || was.getZ(i) > 0.03 * k) {
      flare = Math.max(flare, Math.hypot(p.getX(i) - was.getX(i), p.getZ(i) - was.getZ(i)));
      low = Math.min(low, p.getY(i)); ends++;
    }
    let sum = 0;
    for (let c = 0; c < 4; c++) sum += weight.getComponent(i, c);
    expect(Math.abs(sum - 1), 'váhy kostí').toBeLessThan(0.02);
  }
  expect(ends).toBeGreaterThan(50);
  expect(flare / k, 'prameny neodstávají').toBeLessThan(0.005);
  expect((top - low) / k, 'konce nejsou pod šálou').toBeLessThan(0.04);
  if (style !== 'long') return;
  // otočení hlavy se rozloží po délce, žádná hrana sítě ho neudělá celé najednou
  const head = (i: number) => { let h = 0; for (let c = 0; c < 4; c++) if (bone.getComponent(i, c) === BONE.HEAD) h += weight.getComponent(i, c); return h; }, index = laid.getIndex()!;
  let steep = 0;
  for (let t = 0; t < index.count; t += 3) for (let c = 0; c < 3; c++) {
    const a = index.getX(t + c), b = index.getX(t + (c + 1) % 3), dy = Math.abs(p.getY(a) - p.getY(b));
    if (Math.max(p.getZ(a), p.getZ(b)) < -0.08 * k && dy > 0.01 * k) steep = Math.max(steep, Math.abs(head(a) - head(b)) / (dy / k));
  }
  expect(steep, 'podíl hlavy na metr délky').toBeLessThan(11);
});

it('na límci končí jen mikádo, dlouhé vlasy a culík se kladou jako dřív', () => {
  for (const torso of ['coat', 'jacket', 'shirt', 'hoodie', 'tee']) for (const style of ['long', 'ponytail', 'bob']) expect(endsOnCollar(style, torso), `${style}, ${torso}`).toBe(style === 'bob' && torso !== 'hoodie' && torso !== 'tee');
});

for (const [id, torso] of [['woman', 'coat'], ['woman', 'shirt'], ['woman-bob', 'jacket'], ['senior-woman', 'coat'], ['girl', 'jacket']] as const) preparedTest(`mikádo na límci: ${id}, ${torso}`, 3, async function* () {
  const file = new Uint8Array(readFileSync(`public/people-ultra/${id}.glb`)).buffer;
  await setImmediate();
  const body = bodyOf(await new GLTFLoader().parseAsync(file, '')), part = body.parts.get('hair-bob')!, cloth = body.parts.get(torso)!.geometry;
  yield;
  const hair = part.geometry.clone().setIndex(Array.from(part.index)), shoulder = body.bones[BONE.L_UPPER_ARM][1], k = body.bones[BONE.HEAD][1] / 1.4;
  const skin: HairBed = { geometry: body.parts.get('skin')!.geometry, below: shoulder + 0.02 * k }, bed: HairBed[] = [skin, { geometry: cloth, collar: endsOnCollar('bob', torso) }], plain: HairBed[] = [skin, { geometry: cloth }];
  await prepareHair(hair, bed, k);
  yield;
  await prepareHair(hair, plain, k);
  yield;
  const was = hair.getAttribute('position'), used = [...new Set(Array.from(hair.getIndex()!.array))], collar = cloth.getAttribute('position');
  let top = -Infinity;
  for (let i = 0; i < collar.count; i++) top = Math.max(top, collar.getY(i));
  const measure = (g: ReturnType<typeof layHair>) => {
    const p = g.getAttribute('position');
    let flare = 0, low = Infinity;
    for (const i of used) { flare = Math.max(flare, Math.hypot(p.getX(i) - was.getX(i), p.getZ(i) - was.getZ(i))); low = Math.min(low, p.getY(i)); }
    return { flare: flare / k, under: (top - low) / k };
  };
  const lying = layHair(hair, bed, k), before = measure(layHair(hair, plain, k)), now = measure(lying);
  expect(before.flare, 'bez příznaku límce konce trčí').toBeGreaterThan(0.015);
  expect(now.flare, 'konce netrčí dopředu, dozadu ani do stran').toBeLessThan(0.005);
  expect(now.under, 'konce zůstanou u límce').toBeLessThan(0.06);
  for (const name of ['skinIndex', 'skinWeight']) expect(Array.from(lying.getAttribute(name).array), `${name}: celé mikádo drží hlava`).toEqual(Array.from(hair.getAttribute(name).array));
  expect(lying.getIndex()!.count).toBe(hair.getIndex()!.count);
});

/** začátek SHA-1 polohy, normál, vah, UV a indexu z bcb43a418: úprava okraje mikáda na límci vlasy na šále nemění ani o bajt. Rozpuštěné vlasy a mikáda
 * mají nový otisk jen kvůli vynechaným vláskům nad temenem, samotný účes je na bajt stejný. */
const SCARVED: Record<string, string> = {
  'woman-long': 'e0d73ad794ca1f2c', 'woman-ponytail': 'e1d1a834272e5a16', 'woman-bob': 'f64b1a5237ab7d77', 'woman-bob-bob': 'ad4f22d318e08448',
  'senior-woman-long': 'b85ecf30ea6cd3bd', 'girl-long': '8e969b25d71f337b', 'girl-ponytail': 'b806b98938bc937d', 'girl-bob': 'ff769a539a1cdab5',
};
for (const [id, style, torso] of CASES) preparedTest(`se šálou na bajt stejné: ${id}, ${style}`, 2, async function* () {
  const file = new Uint8Array(readFileSync(`public/people-ultra/${id}.glb`)).buffer;
  await setImmediate();
  const body = bodyOf(await new GLTFLoader().parseAsync(file, '')), part = body.parts.get(`hair-${style}`)!, eye = body.bones[ultraBone('L_EYE')], shoulder = body.bones[BONE.L_UPPER_ARM][1], k = body.bones[BONE.HEAD][1] / 1.4;
  yield;
  // culík nemá volné prameny
  const hair = style === 'ponytail' ? maskedGeometry(id, 'hair-ponytail', part, 0) : looseHair(id, `hair-${style}`, part, 0, body.parts.get('skin')!, eye, eye[1] - 0.11 * k);
  const bed: HairBed[] = [{ geometry: body.parts.get('skin')!.geometry, below: shoulder + 0.02 * k }, { geometry: body.parts.get(torso)!.geometry }, { geometry: body.parts.get('scarf')!.geometry, scarf: true }];
  const fall: HairFall | undefined = style === 'long' ? { from: shoulder, keep: 0.5 } : undefined;
  await prepareHair(hair, bed, k, fall);
  yield;
  const laid = layHair(hair, bed, k, fall), hash = createHash('sha1');
  for (const a of ['position', 'normal', 'skinIndex', 'skinWeight', 'uv'].map((name) => laid.getAttribute(name)).concat(laid.getIndex()!)) {
    // hodnoty po složkách: prokládaný zásobník by do otisku přidal i cizí data
    const flat = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) flat[i * a.itemSize + c] = a.getComponent(i, c);
    hash.update(new Uint8Array(flat.buffer));
  }
  expect(hash.digest('hex').slice(0, 16)).toBe(SCARVED[`${id}-${style}`]);
});

/** Otisk polohy, normál a vah z mainu 59f085933: bez šály se účesy nemění. */
const PLAIN: Record<string, readonly number[]> = {
  'long-1': [2131.9981, -515.8305, 4953.2279, 1657.869, 10026], 'long-0.5': [2212.235, -547.4932, 5198.8672, 1656.5888, 10620],
  'ponytail-1': [2914.3285, -1288.4981, 6918.4926, 2018.8769, 16056], 'bob-1': [1435.8827, 183.5713, 2788.5342, 918.4343, 8574],
};
for (const [style, keep] of [['long', 1], ['long', 0.5], ['ponytail', 1], ['bob', 1]] as const) preparedTest(`bez šály beze změny: ${style}, délka ${keep}`, 2, async function* () {
  const file = new Uint8Array(readFileSync('public/people-ultra/woman.glb')).buffer;
  await setImmediate();
  const body = bodyOf(await new GLTFLoader().parseAsync(file, '')), part = body.parts.get(`hair-${style}`)!;
  yield;
  const hair = part.geometry.clone().setIndex(Array.from(part.index)), shoulder = body.bones[BONE.L_UPPER_ARM][1];
  const bed: HairBed[] = [{ geometry: body.parts.get('skin')!.geometry, below: shoulder + 0.02 }, { geometry: body.parts.get('coat')!.geometry }], fall: HairFall | undefined = style === 'long' ? { from: shoulder, keep } : undefined;
  await prepareHair(hair, bed, 1, fall);
  yield;
  const laid = layHair(hair, bed, 1, fall);
  // každá hodnota má v součtu jinou váhu, aby se změny nevyrušily
  const print = ['position', 'normal', 'skinIndex', 'skinWeight'].map((name) => {
    const a = laid.getAttribute(name);
    let sum = 0;
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) sum += a.getComponent(i, c) * ((i * 7919 + c * 104729) % 1009) / 1009;
    return sum;
  });
  print.push(laid.getIndex()!.count);
  print.forEach((v, i) => expect(Math.abs(v - PLAIN[`${style}-${keep}`][i]), `otisk ${i}`).toBeLessThan(0.01));
});

for (const id of ['woman', 'woman-bob', 'senior-woman', 'girl'] as const) preparedTest(`spodní okraj mikáda na límci: ${id}`, 2, async function* () {
  const file = new Uint8Array(readFileSync(`public/people-ultra/${id}.glb`)).buffer;
  await setImmediate();
  const body = bodyOf(await new GLTFLoader().parseAsync(file, '')), k = body.bones[BONE.HEAD][1] / 1.4, name = id === 'girl' ? 'jacket' : 'coat';
  yield;
  const hair = looseHair(id, 'hair-bob', body.parts.get('hair-bob')!, 0, body.parts.get('skin')!, body.bones[ultraBone('L_EYE')], body.bones[ultraBone('L_EYE')][1] - 0.11 * k);
  yield;
  const cloth = body.parts.get(name)!.geometry, was = hair.getAttribute('position'), index = hair.getIndex()!.array, edge = hair.getAttribute('aEdge');
  // zvlnění se odečítá jen na okraji účesu, jinde je posun nulový
  const ends = [...new Set(Array.from(index))].filter((i) => endShift(hair, i) !== 0);
  expect(ends.length).toBeGreaterThan(30); expect(ends.every((i) => edge.getX(i) === 0)).toBe(true);
  // tentýž účes bez zvlnění: výška okraje proti sousedům v síti se smí lišit jen o zbytek vlny, celá vlna rohy u tváře ohnula naruby
  const plain = maskedGeometry(id, 'hair-bob', body.parts.get('hair-bob')!, 0), bed: HairBed[] = [{ geometry: cloth, collar: true }], edges = new Set(ends);
  type Heights = { getY(i: number): number };
  const teeth = (p: Heights, q: Heights) => {
    let most = 0;
    for (let t = 0; t < index.length; t++) { const a = index[t], b = index[t - t % 3 + (t + 1) % 3]; if (edges.has(a) !== edges.has(b)) most = Math.max(most, Math.abs(p.getY(a) - p.getY(b) - q.getY(a) + q.getY(b))); }
    return most;
  };
  // `whole` = totéž s celou vlnou, jak se mikádo na límec kladlo dřív
  const whole = new THREE.BufferGeometry(), flat = plain.getAttribute('position');
  for (const [n, a] of Object.entries(hair.attributes)) whole.setAttribute(n, a);
  whole.setIndex(hair.getIndex());
  const before = teeth(layHair(whole, bed, k).getAttribute('position'), flat), after = teeth(layHair(hair, bed, k).getAttribute('position'), flat);
  expect(teeth(was, flat)).toBeGreaterThan(0.01); expect(after, `${(before * 1000).toFixed(1)} → ${(after * 1000).toFixed(1)} mm`).toBeLessThan(Math.min(0.0085, 0.7 * before));
});
