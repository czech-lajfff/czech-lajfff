import { expect, it } from 'vitest';
import { margin, partition, pinSharedEdge, projectedOverlap, roofAt, upper } from '../../tools/ipr-3d/truhlarska-1114.mjs';

const mesh = x => ({
  position: Float32Array.of(x, 0, 0, x, 2, 2, x+2, 0, 0, x, 20, 0, x, 20, 2, x+2, 20, 0),
  index: Uint16Array.of(0, 1, 2, 3, 5, 4, 3, 4, 5),
  detail: { start: 6 },
});

it('čte sklon z indexu a nepočítá rub, římsu ani obálku', () => {
  const triangles = upper(mesh(1));
  expect(roofAt(triangles, 1.5, 1)).toBe(1);
  expect(roofAt(triangles, 1, 0)).toBe(0);
  expect(roofAt(triangles, 2.5, 1)).toBeNull();
  expect(roofAt([...triangles, [[1, 7, 0], [1, 7, 2], [3, 7, 0]]], 1.5, 1)).toBe(7);
});

it('odliší dotyk od překryvu průmětů, společnou plochu nesčítá dvakrát', () => {
  const a = mesh(0);
  a.detail.start = 9;
  expect(projectedOverlap(a, mesh(2))).toBe(0);
  expect(projectedOverlap(a, mesh(1))).toBeCloseTo(.5, 8);
  expect(projectedOverlap(mesh(1), a)).toBeCloseTo(.5, 8);
});

// Protisměr 2→3; oba vrcholy jsou na hrubé vrstvě pryč.
const full = [[0, 0], [3, 0], [3.1, 1], [3.1, 2], [3, 3], [0, 3]];
const coarse = [full[0], full[1], full[4], full[5]];
const other = [[3.1, 2], [3.1, 1], [4, 1], [4, 2]];

it('vrátí jen oba konce jediného doloženého styku, vstupy nemění', () => {
  const snapshot = structuredClone([full, coarse, other]);
  const trial = pinSharedEdge(full, coarse, other);
  expect(trial.edge).toBe(2);
  expect(trial.ring).toEqual(full);
  expect([full, coarse, other]).toEqual(snapshot);
  expect(pinSharedEdge(full, trial.ring, other)).toBeNull();
});

it('nepřichytí blízkou, rozdělenou ani stejně orientovanou hranu', () => {
  for (const right of [
    other.map(([x, z]) => [x + 1e-8, z]),
    [other[0], [3.1, 1.5], ...other.slice(1)],
    full, other.slice().reverse(), [...other, other[0]],
  ]) expect(pinSharedEdge(full, coarse, right)).toBeNull();
});

it('odmítne více společných hran, prohození, nedoloženou a další skrytou kotvu', () => {
  const split = r => [r[0], [3.1, 1.5], ...r.slice(1)];
  const divided = [...full.slice(0, 2), ...split(full.slice(2))];
  expect(pinSharedEdge(divided, coarse, split(other))).toBeNull();
  expect(pinSharedEdge(full, [full[0], full[5], full[1], full[4]], other)).toBeNull();
  expect(pinSharedEdge(full, [[0, 1], ...coarse.slice(1)], other)).toBeNull();
  expect(pinSharedEdge([full[0], full[1], [3, .5], ...full.slice(2)], coarse, other)).toBeNull();
});

it('vykáže úbytek i přírůstek stejné velikosti, nikoli nulovou změnu', () => {
  const box = x => [[x, 0], [x+2, 0], [x+2, 1], [x, 1]];
  const p = partition(box(0), box(1), box(.5));
  expect([p.before, p.after, p.kept, p.gain[0].area, p.loss[0].area]).toEqual([1.5, 1.5, 1, .5, .5]);
});

it('bod řezu není dotyk ani po zaokrouhlení Float32', () => {
  for (const f of [v => v, Math.fround]) {
    const p = [607.35, -308.5].map(f);
    const d = (a, b) => margin(a.map(f), b.map(f), p);
    expect(d([603.7,-313.7], [618.1,-292.3])).toBeLessThan(0);
    expect(d([603.7,-313.7], [609.2,-306])).toBeGreaterThan(0);
    expect(d([609.2,-306], [605.1,-311.8])).toBeLessThan(0);
    expect(d([609.1,-305.8], [605.1,-311.8])).toBeGreaterThan(0);
  }
});

it('odliší prázdný výběr od střechy v nule a odmítne neúplný index', () => {
  const a = mesh(0);
  expect(() => upper({ ...a, detail: { start: 0 } })).toThrow(/Chybí/);
  expect(() => upper({ ...a, index: Uint16Array.of(0,1,77) })).toThrow(/index/);
  expect(() => upper({ ...a, detail: { start: 5 } })).toThrow(/index/);
});

it('rozloží přírůstek na dva klíny a bez protější kotvy nevrátí hranu', () => {
  // Hodnoty z dekódované dlaždice 1/−1, jen okolí styku, ostatní
  // hrany uzavřené mimo řez. © přispěvatelé OpenStreetMap (ODbL).
  const a = [[587.4,-299.6], [603.7,-313.7], [609.2,-306], [609.1,-305.8], [618.1,-292.3], [598.3,-281]];
  const b = [[609.1,-305.8], [609.2,-306], [605.1,-311.8], [621.4,-322.7], [629.6,-307.8], [614.6,-297.4]];
  const f32 = ring => ring.map(p => p.map(Math.fround));
  const c = f32([a[0], a[1], a[4], a[5]]);
  const d = f32(b.filter((_, i) => i !== 1));
  expect(pinSharedEdge(f32(a), c, d)).toBeNull();
  const pin = pinSharedEdge(f32(a), c, f32(b));
  const near = partition(c, pin.ring, f32(b)), far = partition(c, pin.ring, d);
  expect(near.gain).toHaveLength(1);
  expect(far.gain).toHaveLength(2);
  expect(far.before).toBeCloseTo(.12728114, 7);
  expect(far.kept).toBeCloseTo(near.kept, 10);
  expect(far.loss).toHaveLength(0);
  expect(far.after - near.after).toBeCloseTo(.59523884, 7);
  expect(near.after - near.before).toBeCloseTo(.29033084, 7);
});
