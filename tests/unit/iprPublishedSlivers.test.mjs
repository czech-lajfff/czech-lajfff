import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import {
  coverage, edgeSpans, measure, normalTrial, rays, roofFaces, samples,
} from '../../tools/ipr-3d/published-slivers.mjs';

const p = (x, z, y = 0) => new Vector3(x, y, z);
const up = p(0, 0, 1);
const face = (points, face = 0) => ({ face, points, indices: [0, 1, 2].map(i => 3 * face + i) });

describe('Průniky a překryvy v původním klínu', () => {
  const a = p(0, 0), b = p(0, 2), c = p(2, 0), mid = p(0, 1);
  const window = [a, b, c];

  it('samotný součet neodhalí stejně velkou díru a dvojí krytí', () => {
    const half = face([a, mid, c]);
    expect(coverage(window, [half, half])).toMatchObject({ area: 2, missing: 1, overlap: 1 });
    expect(coverage(window, [half, face([c, b, mid])])).toMatchObject({ missing: 0, overlap: 0 });
  });

  it('počítá pouze zásahy uvnitř úsečky a rozlišuje rub od otvoru', () => {
    const back = face([a, c, b], 4);
    const far = face(window.map(v => v.clone().add(up)), 8);
    const [center] = samples(window);
    expect(rays([far, back], center, up, 0.1)).toEqual([[], [4], [4], [4]]);
    expect(rays([far], center, up, 0.1)).toEqual([[], [], [], []]);
  });

  it('rozliší rozdělenou hranu, opačné směry a nulový líc', () => {
    const parts = [face([mid, a, c]), face([mid, b, c], 1), face([a, mid, b], 2)];
    expect(edgeSpans(parts, a, b)).toMatchObject([
      { face: 0, from: 0, to: 1, sign: -1 }, { face: 1, from: 1, to: 2, sign: 1 },
    ]);
    expect(edgeSpans(parts, a, a)).toEqual([]);
    expect(edgeSpans(parts, a, p(0, 2, 2e-8))).toEqual([]);
  });
});

// Čtyřstěn se samostatnými indexy. Ve výchozí variantě se x prostředního bodu
// zaokrouhlí na rovinu x = 1024, všechny tři hodnoty z se liší.
function fixture({ dx = 1e-5, y = 1e-5, z = -1, cx = 0, by = 0, cy = 0, depth = 4 } = {}) {
  const a = p(1024, 0, y), b = p(1024 + dx, -2, by), c = p(1024 + cx, z, cy), d = p(1024 + depth, 0, -1);
  const triangles = [[a, b, c], [b, a, d], [c, b, d], [a, c, d]];
  const near = triangles.map(t => t.map(v => v.toArray()));
  const g = {
    position: Float32Array.from(near.flat(2)),
    normal: Float32Array.from(triangles.flatMap(t => t.flatMap(() => measure(t).normal.toArray()))),
    index: Uint16Array.from({ length: 12 }, (_, i) => i),
  };
  const roof = { near, joins: [], risers: [], details: [] };
  const { before, after } = roofFaces(g, roof, 0);
  return { g, roof, after, run: () => normalTrial(g, before[0], after) };
}

describe('Offline pokus jen na doloženém svislém líci', () => {
  it('opraví tři normály v kopii, zachová indexy, polohy a ostatní normály', () => {
    const { run, g } = fixture(), original = g.normal.slice();
    const trial = run();
    expect(trial.position).toBe(g.position);
    expect(trial.index).toBe(g.index);
    expect(g.normal).toEqual(original);
    expect(trial.normal.slice(9)).toEqual(original.slice(9));
    expect(Array.from(trial.normal.slice(0, 9))).toEqual([-1, 0, 0, -1, 0, 0, -1, 0, 0]);
  });

  it('odmítne nulovou plochu, kladný zbytek průmětu i svislou hranu', () => {
    expect(fixture({ y: 0 }).run).toThrow();
    expect(fixture({ dx: 0.0001 }).run).toThrow();
    // Před převodem musí mít líc kladný průmět. Až Float32 srovná x bodů a a c.
    expect(fixture({ z: 0, cx: -1e-5 }).run).toThrow('Svislá hrana');
  });

  it('nezamaskuje obrat líce ani druhý zásah těsně za ním', () => {
    expect(fixture({ y: 1024.000062, by: 1024.00001, cy: 1024.00006 }).run).toThrow('Obrat líce');
    expect(fixture({ depth: 1 }).run).toThrow();
  });

  it('odmítne poškozený nebo nejednoznačný styk i stejně orientovanou hranu', () => {
    const gap = fixture();
    gap.after.pop();
    expect(gap.run).toThrow('protějšek');
    const duplicate = fixture();
    duplicate.after.push(duplicate.after[2]);
    expect(duplicate.run).toThrow('protějšek');
    const flipped = fixture();
    flipped.after[2].points.reverse();
    expect(flipped.run).toThrow('protějšek');
  });

  it('nepřijme druhý líc uvnitř klínu ani mimo místa čtyř paprsků', () => {
    const { after, run } = fixture();
    const [center] = samples(after[0].points);
    const inside = after[0].points.map(v => v.clone().lerp(center, 0.99).lerp(after[0].points[0], 0.8));
    after.push(face(inside, 4));
    expect(run).toThrow('Překryv');
  });

  it('odmítne cizí normály, sdílený index i záměnu poloh', () => {
    const foreign = fixture();
    foreign.g.normal[2] = 1;
    expect(foreign.run).toThrow('Cizí normála');
    const shared = fixture();
    shared.g.index[5] = 0;
    expect(shared.run).toThrow('Sdílený vrchol');
    const { g, roof } = fixture();
    g.position[0] += 1;
    expect(() => roofFaces(g, roof, 0)).toThrow();
  });
});
