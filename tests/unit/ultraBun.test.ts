import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { bodyOf, edgedHair, hairySkin } from '../../src/people/ultra/ultraAssets';
import { hairPieces, pulledCap, type PulledCap } from '../../src/people/ultra/ultraBun';
import { BODIES } from '../../src/people/archetypes';
import type { UltraPart } from '../../src/people/ultra/ultraAssets';
import type { Points } from '../../src/people/ultra/ultraScalp';
import { BONE } from '../../src/player/avatarPose';
import { ultraBone } from '../../src/people/ultra/ultraRig';

const load = async (file: string) => bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(`public/${file}.glb`)).buffer, ''));
const FILES = ['people-ultra/woman', 'people-ultra/girl', 'people-ultra/senior-woman', 'people-light/woman'];

describe('drdol', () => {
  preparedTest('je uzavřený, plný, normály míří ven a sedí na temeni bez stopky', FILES.length, async function* () {
    let seen = 0;
    for (const file of FILES) {
      yield;
      const body = await load(file), eye = body.bones[ultraBone('L_EYE')], u = eye[0], part = body.parts.get('hair-bun');
      if (!part) continue;
      seen++;
      const p = part.geometry.getAttribute('position'), n = part.geometry.getAttribute('normal'), index = part.index, at = (i: number) => new Vector3().fromBufferAttribute(p as never, i);
      const bun = hairPieces(p, index).filter((l) => l.every((i) => p.getZ(i) < eye[2] - 4.3 * u)).sort((a, b) => b.length - a.length)[0], own = new Set(bun), mid = new Vector3();
      bun.forEach((i) => mid.add(at(i))); mid.divideScalar(bun.length);
      const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join(), edges = new Map<string, number>();
      for (let i = 0; i < index.length; i += 3) {
        if (!own.has(index[i])) continue;
        const [a, b, c] = [at(index[i]), at(index[i + 1]), at(index[i + 2])], face = b.clone().sub(a).cross(c.clone().sub(a));
        expect(face.dot(a.clone().add(b).add(c).divideScalar(3).sub(mid))).toBeGreaterThan(0); // plocha se dívá ven
        for (let k = 0; k < 3; k++) { const e = [key(index[i + k]), key(index[i + (k + 1) % 3])].sort().join('|'); edges.set(e, (edges.get(e) ?? 0) + 1); }
      }
      expect([...edges.values()].every((v) => v === 2)).toBe(true); // žádný otevřený okraj
      let out = 0; for (const i of bun) if (new Vector3().fromBufferAttribute(n as never, i).dot(at(i).sub(mid)) > 0) out++;
      expect(out / bun.length).toBeGreaterThan(0.97);
      // přední stranou je zapuštěný do hlavy a konec stažených vlasů má v sobě
      expect(Math.max(...bun.map((i) => p.getZ(i)))).toBeGreaterThan(eye[2] - 5.1 * u);
      const root = pulledCap(part, eye), back = root.far.reduce((b, _, i) => (root.kind[i] === 1 && p.getZ(i) < p.getZ(b) ? i : b), index[0]);
      expect(at(back).sub(mid).length()).toBeLessThan(1.4 * u);
      expect(Array.from({ length: p.count }, (_, i) => p.getX(i) + p.getY(i) + p.getZ(i)).every(Number.isFinite)).toBe(true);
    }
    expect(seen).toBeGreaterThan(2);
  });
  it('vlasová hranice stažených vlasů leží na čele, okraj řídne směrem k obličeji a barva kůže končí s ním', async () => {
    for (const file of ['people-ultra/woman', 'people-ultra/girl']) for (const hair of ['hair-bun', 'hair-ponytail']) {
      const body = await load(file), eye = body.bones[ultraBone('L_EYE')], u = eye[0], part = body.parts.get(hair)!, skin = body.parts.get('skin')!, { rim } = pulledCap(part, eye);
      let brow = -Infinity, low = Infinity;
      for (let k = 0; k < rim.length; k += 3) if (Math.abs(rim[k]) < 0.3 * u) { brow = Math.max(brow, (rim[k + 1] - eye[1]) / u); low = Math.min(low, (rim[k + 1] - eye[1]) / u); }
      expect(brow).toBeLessThan(3.2); expect(low).toBeGreaterThan(1.9);
      const g = edgedHair(`${file}:${hair}`, hair, part, 0, eye, skin, eye[1] - 0.115), edge = g.getAttribute('aEdge'), cap = g.getAttribute('aCap');
      const line = Array.from({ length: cap.count }, (_, i) => i).filter((i) => cap.getX(i) === 1);
      expect(line.some((i) => edge.getX(i) === 0)).toBe(true); expect(line.some((i) => edge.getX(i) > 0.75)).toBe(true);
      const s = hairySkin(`${file}:${hair}`, body, hair, 0, eye), at = s.getAttribute('position'), cover = s.getAttribute('aHair');
      for (let i = 0; i < at.count; i++) if (Math.abs(at.getX(i)) < 0.5 * u && at.getZ(i) > eye[2] - u && at.getY(i) < eye[1] + 1.8 * u) expect(cover.getX(i)).toBe(0); // čelo je holé
    }
  });
  it('vlasy na zátylku drží na kůži krku, prameny přes temeno se nekreslí a špička culíku řídne', async () => {
    const body = await load('people-ultra/woman'), eye = body.bones[ultraBone('L_EYE')], u = eye[0], part = body.parts.get('hair-ponytail')!, skin = body.parts.get('skin')!, { kind, soft } = pulledCap(part, eye), p = part.geometry.getAttribute('position'), weight = part.geometry.getAttribute('skinWeight'), bone = part.geometry.getAttribute('skinIndex');
    const nape = Array.from(kind.keys()).filter((i) => kind[i] === 1 && p.getY(i) < eye[1] - 2.5 * u && p.getZ(i) < eye[2] - 3 * u), head = (i: number) => [0, 1, 2, 3].reduce((s, c) => s + (bone.getComponent(i, c) === BONE.HEAD ? weight.getComponent(i, c) : 0), 0);
    expect(nape.length).toBeGreaterThan(5); expect(Math.min(...nape.map(head))).toBeLessThan(0.9);
    const g = edgedHair('zatylek', 'hair-ponytail', part, 0, eye, skin, eye[1] - 0.115), drawn = new Set(g.getIndex()!.array);
    for (let i = 0; i < kind.length; i++) if (kind[i] < 0) expect(drawn.has(i)).toBe(false);
    const tail = Array.from(kind.keys()).filter((i) => kind[i] === 0), tip = tail.reduce((a, b) => (p.getY(b) < p.getY(a) ? b : a));
    expect(soft[tip]).toBeLessThan(0.001); expect(Math.max(...tail.map((i) => soft[i]))).toBeGreaterThan(0.03);
  });
});

// Původní pomalý výpočet s textovými klíči: zrychlený v ultraBun.ts musí dát přesně tytéž hodnoty.
function piecesByText(p: Points, index: ArrayLike<number>): number[][] {
  const root = Array.from({ length: p.count }, (_, i) => i), of = new Map<string, number>();
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 6e3)},${Math.round(p.getY(i) * 6e3)},${Math.round(p.getZ(i) * 6e3)}`, same = of.get(k);
    if (same === undefined) of.set(k, i); else root[find(i)] = find(same);
  }
  for (let i = 0; i < index.length; i += 3) { root[find(index[i])] = find(index[i + 1]); root[find(index[i + 1])] = find(index[i + 2]); }
  const pieces = new Map<number, number[]>();
  for (let i = 0; i < p.count; i++) { const r = find(i), l = pieces.get(r); if (l) l.push(i); else pieces.set(r, [i]); }
  return [...pieces.values()];
}

function capByText({ geometry, index }: UltraPart, eye: readonly number[]): PulledCap {
  const p = geometry.getAttribute('position'), pieces = piecesByText(p, index), u = eye[0], main = pieces.reduce((a, b) => (Math.max(...b.map((i) => p.getZ(i))) > eye[2] - u && b.length > a.length ? b : a), []), on = new Set(main);
  const key = (i: number) => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`, uses = new Map<string, [number, number, number]>();
  for (let i = 0; i < index.length; i++) {
    const a = index[i], b = index[i - (i % 3) + ((i + 1) % 3)];
    if (!on.has(a)) continue;
    const k = [key(a), key(b)].sort().join('|'), e = uses.get(k);
    if (e) e[2]++; else uses.set(k, [a, b, 1]);
  }
  const rim: number[] = [], nape: number[] = [], face = (i: number) => p.getZ(i) > eye[2] - 0.08 && p.getY(i) > eye[1] - 0.03, low = (i: number) => p.getZ(i) < eye[2] - 2.6 * u && p.getY(i) < eye[1] - 0.6 * u;
  for (const [a, b, n] of uses.values()) {
    const line = n > 1 ? null : face(a) && face(b) ? rim : low(a) && low(b) ? nape : null;
    if (!line) continue;
    const steps = Math.max(1, Math.ceil(Math.hypot(p.getX(a) - p.getX(b), p.getY(a) - p.getY(b), p.getZ(a) - p.getZ(b)) / 0.002));
    for (let s = 0; s <= steps; s++) for (const c of [0, 1, 2]) line.push(p.getComponent(a, c) + (p.getComponent(b, c) - p.getComponent(a, c)) * (s / steps));
  }
  const far = new Float32Array(p.count).fill(1), soft = new Float32Array(p.count).fill(1), kind = new Float32Array(p.count), away = (i: number, line: number[]) => {
    let d = 1;
    for (let k = 0; k < line.length; k += 3) d = Math.min(d, (line[k] - p.getX(i)) ** 2 + (line[k + 1] - p.getY(i)) ** 2 + (line[k + 2] - p.getZ(i)) ** 2);
    return Math.sqrt(d);
  };
  for (const l of pieces) {
    const reach = (l.reduce((m, i) => Math.max(m, p.getZ(i)), -Infinity) - eye[2]) / u, end = l.reduce((m, i) => Math.min(m, p.getY(i)), Infinity), tall = l.reduce((m, i) => Math.max(m, p.getY(i)), -Infinity) - end;
    // prameny z dat přes temeno jsou jen tenké pásky těsně nad účesem: na vlasech z nich zbyly tmavé tečky a škrábance
    const front = l === main ? 1 : reach > -2.5 ? -1 : reach > -3.4 ? 0.7 : l.length >= 60 && tall < 3.2 * u ? 0.2 : 0;
    for (const i of l) {
      kind[i] = front;
      if (front > 0.5) { far[i] = away(i, rim); soft[i] = Math.min(far[i], away(i, nape)); } else if (front === 0 && tall > 4 * u) soft[i] = (p.getY(i) - end) / 7;
    }
  }
  return { rim, far, soft, kind };
}

describe('zrychlený výpočet okraje stažených vlasů', () => {
  it.each(BODIES.map(({ id }) => id))('dá bajt po bajtu totéž co původní: %s', async (id) => {
    const body = await load(`people-ultra/${id}`), eye = body.bones[ultraBone('L_EYE')], parts = ['hair-bun', 'hair-ponytail'].flatMap((name) => body.parts.get(name) ?? []);
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) {
      expect(hairPieces(part.geometry.getAttribute('position'), part.index)).toEqual(piecesByText(part.geometry.getAttribute('position'), part.index));
      const now = pulledCap(part, eye), was = capByText(part, eye), bytes = (a: ArrayLike<number>) => Buffer.from(Float64Array.from(a).buffer);
      for (const key of ['rim', 'far', 'soft', 'kind'] as const) expect(bytes(now[key]).equals(bytes(was[key])), key).toBe(true);
    }
  });
});
