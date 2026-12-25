import { createHash } from 'node:crypto';
import pc from 'polygon-clipping';
import { describe, expect, it } from 'vitest';
import { joinIprTiles, validateIprFiles } from '../../src/data/iprTileFiles.mjs';
import { clipRegion, cross, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { checkPartFiles, objectParts, partRegions } from '../../tools/ipr-3d/object-parts.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const square = (x0, z0, x1, z1) => [[[[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]]];
// Sedlová střecha 20 × 10 m přes dva obrysy OSM, hřeben ve směru x. Jedna deska je jeden trojúhelník.
const roof = [
  [[1000, 10, 1000], [1020, 15, 1005], [1020, 10, 1000]], [[1000, 10, 1000], [1000, 15, 1005], [1020, 15, 1005]],
  [[1000, 15, 1005], [1020, 10, 1010], [1020, 15, 1005]], [[1000, 15, 1005], [1000, 10, 1010], [1020, 10, 1010]],
].map(([a, b, c]) => ({ kind: 1, points: [a, c, b] }));
const roofArea = faces => multiArea(pc.union(...faces.filter(f => f.kind === 1).map(f => [[...f.points.map(([x, , z]) => [x, z]), [f.points[0][0], f.points[0][2]]]])));
const member = (slot, x0, x1) => ({ slot, outline: square(x0, 1000, x1, 1010), rect: [x0 - .5, 999.5, x1 + .5, 1010.5] });

describe('díly jednoho objektu IPR (D183)', () => {
  it('oblasti dílů jsou disjunktní a nezávisí na pořadí vstupu', () => {
    const members = [member(60007, 1000, 1012), member(60005, 1012, 1020)];
    const a = partRegions(members), b = partRegions([...members].reverse());
    expect([...a.keys()]).toEqual([60005, 60007]);
    expect(JSON.stringify([...b])).toBe(JSON.stringify([...a]));
    expect(multiArea(pc.intersection(a.get(60005), a.get(60007)))).toBe(0);
    // Každá oblast obsahuje celý svůj obrys a nic z obrysu druhého dílu.
    expect(multiArea(pc.difference(members[0].outline, a.get(60007)))).toBe(0);
    expect(multiArea(pc.intersection(members[0].outline, a.get(60005)))).toBe(0);
  });

  it('ořez zachová rovinu i směr normály a součet dílů dá celou střechu', () => {
    const regions = partRegions([member(60005, 1000, 1012), member(60007, 1012, 1020)]);
    const parts = [...regions.values()].map(r => clipRegion(roof, r));
    for (const faces of parts) for (const { points } of faces) {
      expect(cross(points)[1]).toBeLessThan(0);
    }
    expect(roofArea(parts[0]) + roofArea(parts[1])).toBeCloseTo(roofArea(roof), 8);
    const plane = ([, , z]) => z <= 1005 ? 10 + (z - 1000) : 10 + (1010 - z);
    for (const faces of parts) for (const { points } of faces) for (const p of points) expect(p[1]).toBeCloseTo(plane(p), 8);
  });

  it('ostatní plochy dostane jen díl s těžištěm, svislé desky se nedělí', () => {
    const wall = { kind: 1, points: [[1011, 10, 1000], [1013, 10, 1000], [1013, 15, 1000.001]] };
    const detail = { kind: 2, points: [[1001, 16, 1001], [1003, 16, 1001], [1003, 17, 1002]] };
    const regions = partRegions([member(60005, 1000, 1012), member(60007, 1012, 1020)]);
    const [a, b] = [...regions.values()].map(r => clipRegion([wall, detail], r));
    expect(a).toEqual([detail]);
    expect(b).toEqual([wall]);
  });

  it('po Float32 doloží disjunktnost a odhalí překryv', () => {
    const regions = partRegions([member(60005, 1000, 1012), member(60007, 1012, 1020)]);
    const objects = [...regions].map(([slot, part]) => ({ slot, id: 900, part, whole: square(1000, 1000, 1020, 1010), faces: clipRegion(roof, part) }));
    const groups = new Map([[900, [60005, 60007]]]);
    const [proof] = checkPartFiles(encodeTiles(objects), objects, groups);
    // Čára řezu 10 m a dva kraje okraje po 2 × 0,5 m.
    expect(proof.pairs[0].seam).toBeCloseTo(12, 8);
    expect(proof.pairs[0].overlap).toBeLessThanOrEqual(1.5);
    expect(proof.area).toBeCloseTo(200, 0);
    // Celá střecha v obou slotech: překryv ani součet neprojdou.
    const doubled = objects.map(o => ({ ...o, faces: roof }));
    expect(() => checkPartFiles(encodeTiles(doubled), doubled, groups)).toThrow(/přesahují|překrývají/);
    expect(() => checkPartFiles(encodeTiles(objects), objects, new Map([[900, [60005, 60007, 60009]]]))).toThrow('Neúplný díl');
  });

  it('registr dílů jmenuje každé ID_BUD vzestupně a bez cizích slotů', () => {
    const groups = objectParts();
    for (const [, slots] of groups) expect([...slots].sort((a, b) => a - b)).toEqual(slots);
    expect(new Set([...groups.values()].flat()).size).toBe([...groups.values()].flat().length);
    expect(objectParts([[3, 31, 900], [1, 32, 900], [2, 33, 901]])).toEqual(new Map([[900, [1, 3]], [901, [2]]]));
  });
});

describe('validace sdíleného ID_BUD', () => {
  const name = 't_2_-2.bin';
  const face = z => ({ kind: 1, points: [[1030, 7, z], [1040, 8, z], [1040, 7, z + 10]] });
  function example() {
    const files = joinIprTiles(encodeTiles([{ slot: 1, faces: [face(-520)] }, { slot: 2, faces: [face(-560)] }]), [], []);
    const world = { 'terrain.bin': Buffer.of(1), 'world/base.bin': Buffer.of(2), ['world/' + name]: Buffer.of(3) };
    return {
      approved: { [name]: [{ slot: 1, id: 101, iprId: 201 }, { slot: 2, id: 102, iprId: 201 }] },
      bridges: [], bridgeTiles: [], world, digest, files,
      manifest: {
        objects: [{ slot: 1, id: 201 }, { slot: 2, id: 201 }], terrainSha256: digest(world['terrain.bin']),
        tiles: files.map(({ file, bytes, slots, vertices, triangles }) => ({ file, bytes: bytes.length, slots: [...slots], vertices, triangles, sha256: digest(bytes) })),
      },
      links: {
        sources: { 'world/base.bin': digest(world['world/base.bin']), ['world/' + name]: digest(world['world/' + name]) },
        buildings: [{ slot: 1, id: 101 }, { slot: 2, id: 102 }], bridges: [],
      },
    };
  }

  it('povolí totéž ID_BUD jen v doložených dílech', () => {
    expect(() => validateIprFiles(example())).toThrow('budova IPR');
    expect(() => validateIprFiles({ ...example(), objectParts: new Map([[201, [1, 2]]]) })).not.toThrow();
    expect(() => validateIprFiles({ ...example(), objectParts: new Map([[201, [1]]]) })).toThrow('budova IPR');
    expect(() => validateIprFiles({ ...example(), objectParts: new Map([[201, [1, 2, 3]]]) })).toThrow('budova IPR');
    expect(() => validateIprFiles({ ...example(), objectParts: new Map([[201, [1, 2]], [999, [3]]]) })).toThrow('Neúplné díly objektu IPR 999');
    expect(() => validateIprFiles({ ...example(), objectParts: new Map([[202, [1, 2]]]) })).toThrow(/budova IPR|Neúplné/);
  });

  it('díl nesmí nést druhý objekt', () => {
    const data = example();
    data.approved[name][1].secondIprId = 301;
    data.manifest.objects[1].second = { id: 301 };
    expect(() => validateIprFiles({ ...data, objectParts: new Map([[201, [1, 2]]]) })).toThrow('budova IPR');
  });
});
