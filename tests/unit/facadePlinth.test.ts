import { expect, it } from 'vitest';
import { buildTileGeometry, buildTileQuadrants, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { facadeStreetRise, hasFacadePlinth, packFacade, packStreet, plainFacadeCode, streetFacadeCode, withFacadePlinth } from '../../src/world/facade';

it('přenese okap, styl a každý krok svahu přes Float32 s příznakem i bez něj', () => {
  for (const style of [0, 1, 2, 3, 7]) for (const eave of [0.05, 14.55, 62.9, 799]) {
    const facade = packFacade(eave, style);
    for (let quarter = 0; quarter <= 100; quarter++) {
      const code = Math.fround(packStreet(facade, quarter / 4));
      const tagged = withFacadePlinth(code);
      expect(Math.fround(tagged)).toBe(tagged);
      expect(hasFacadePlinth(code)).toBe(false);
      expect(hasFacadePlinth(tagged)).toBe(true);
      expect(Math.fround(streetFacadeCode(tagged))).toBe(code);
      expect(facadeStreetRise(tagged)).toBe(quarter / 4);
      expect(Math.fround(plainFacadeCode(tagged))).toBe(Math.fround(plainFacadeCode(code)));
    }
  }
});

const house = (): PlacedBuilding => ({
  rec: { id: 805, p: new Float32Array([0, 0, 16, 0, 16, 18, 0, 18]), h: 12, roof: 'hipped', t: 'residential' },
  base: 0,
  top: 12,
  streetHeight: (x) => x / 8,
});

function vertices(info: PlacedBuilding) {
  const [mesh] = buildTileQuadrants([info], () => false, 500, 500);
  if (!mesh) throw new Error('Chybí živá geometrie zkušebního domu');
  return Array.from({ length: mesh.position.length / 3 }, (_, i) => ({
    x: mesh.position[i * 3],
    z: mesh.position[i * 3 + 2],
    ny: mesh.normal[i * 3 + 1],
    v: mesh.extra[i * 4 + 1],
    code: mesh.extra[i * 4 + 3],
  }));
}

it('označí venkovní zdi při obou výškách chodníku, vynechá vnitřní obvod a krytinu', () => {
  const b = house();
  b.rec.holes = [new Float32Array([4, 4, 12, 4, 12, 14, 4, 14])];
  const all = vertices(b);
  const tagged = all.filter((v) => hasFacadePlinth(v.code));
  expect(tagged.length).toBe(16);
  expect(tagged.every((v) => v.ny === 0 && (v.x === 0 || v.x === 16))).toBe(true);
  expect(new Set(tagged.filter((v) => v.v < 0).map((v) => facadeStreetRise(v.code)))).toEqual(new Set([0, 2]));
  expect(all.some((v) => v.ny === 0 && v.x === 4 && v.v < 0)).toBe(true);
  expect(all.some((v) => v.ny > 0.3)).toBe(true);
});

it('vynechá podloubí, průjezd i líc domu ve vodě', () => {
  const b = house();
  const arcaded = { ...b, arcades: [{ edge: 0, t0: 0, t1: 16, depth: 2 }] };
  const passage = { ...b, passage: { opens: [{ 0: [[4, 7] as [number, number]] }], walls: [], floors: [], lights: [] } };
  const flooded = vertices({ ...b, waterAt: (_x, z) => z < 0 ? 2 : undefined });
  for (const special of [arcaded, passage]) {
    expect(vertices(special).some((v) => hasFacadePlinth(v.code))).toBe(false);
  }
  expect(flooded.some((v) => v.z === 0 && v.x > 0 && v.x < 16)).toBe(true);
  expect(flooded.filter((v) => v.z === 0 && v.x > 0 && v.x < 16).every((v) => !hasFacadePlinth(v.code))).toBe(true);
});

it('ponechá běžnou geometrii bez příznaku a zachová parter v živých datech', () => {
  const b = { ...house(), shopEdges: new Set([0]) };
  const plain = buildTileGeometry([b], () => false);
  const [live] = buildTileQuadrants([b], () => false, 500, 500);
  if (!plain || !live) throw new Error('Chybí geometrie zkušebního parteru');
  const standard = plain.extra.filter((_, index) => index % 4 === 3);
  const packed = live.extra.filter((_, index) => index % 4 === 3);
  expect(standard.some(hasFacadePlinth)).toBe(false);
  expect(packed.some(hasFacadePlinth)).toBe(true);
  expect(packed.map(streetFacadeCode)).toEqual(standard);
  expect(live.position).toEqual(plain.position);
  expect(live.normal).toEqual(plain.normal);
  expect(live.color).toEqual(plain.color);
  expect(live.index).toEqual(plain.index);
  expect(live.extra.filter((_, index) => index % 4 !== 3)).toEqual(plain.extra.filter((_, index) => index % 4 !== 3));
});
