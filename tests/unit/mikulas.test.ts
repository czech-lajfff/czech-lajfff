import { expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { LANDMARKS } from '../../src/data/landmarks';
import { Box3, Mesh } from 'three';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';
import { TOWERS } from '../../src/world/landmarkRules';
import { BELL, DOME, LOWER, MIDDLE, UPPER, WAVE, Y } from '../../src/world/mikulasPlan';

const site = (key: string) => TOWERS.find((t) => t.key === key)!;
const model = (key: string, lod: number) => {
  const k = new TowerKit(); k.lod = lod; TOWER_MODELS[key](k);
  let triangles = 0;
  k.group.traverse((o) => { if (o instanceof Mesh) triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
  return { k, triangles, top: new Box3().setFromObject(k.group).max.y };
};

it('malostranská kopule a zvonice drží stejnou výšku i na vzdáleném zástupci', () => {
  // presbytář, kaple a sanktusník patří k modelu, zvonice má vlastní
  for (const id of [420783554, 420783555, 420783556, 421068712, 854167599]) expect(site('mikulas').ids).toContain(id);
  for (const [key, top] of [['mikulas', DOME.tip], ['belfry', BELL.tip]] as const) {
    const lods = [0, 1, 2].map((lod) => model(key, lod));
    for (const l of lods) expect(Math.abs(l.top - top)).toBeLessThan(0.15);
    expect(lods[0].triangles).toBeLessThan(7500);
    expect(lods[1].triangles).toBeLessThan(lods[0].triangles * 0.4);
    expect(lods[2].triangles).toBeLessThan(lods[1].triangles * 0.7);
  }
  // obě věže končí ve skutečnosti skoro stejně vysoko
  expect(Math.abs(site('mikulas').datum! + DOME.tip - site('belfry').datum! - BELL.tip)).toBeLessThan(1);
});

it('průčelí je souměrné, uprostřed vypouklé a po stranách vyduté', () => {
  for (const line of [LOWER, MIDDLE, UPPER, WAVE]) line.forEach(([u, v], i) => { const [a, b] = line[line.length - 1 - i]; expect(a).toBeCloseTo(-u); expect(b).toBeCloseTo(v); });
  const depth = (line: typeof UPPER, u: number) => line.find(([a]) => a === u)![1];
  for (const line of [MIDDLE, UPPER]) { expect(depth(line, 0)).toBeGreaterThan(depth(line, -7)); expect(depth(line, -11.1)).toBeLessThan(depth(line, -7) - 1); }
  expect(depth(LOWER, 0)).toBeLessThan(depth(MIDDLE, 0) - 3); // za sloupy ustupuje, nad nimi se klene balustráda
  expect(Math.max(...WAVE.map(([, y]) => y))).toBeGreaterThan(Y.crown + 1.5);
});

it('vchod leží před portálem průčelí, mimo stěny modelu', () => {
  const { c, a } = site('mikulas'), [x, z] = LANDMARKS.find((l) => l.id === 'mikulas-ms')!.door!;
  const dx = x - c[0], dz = z - c[1], u = dx * Math.cos(a) + dz * Math.sin(a), v = -dx * Math.sin(a) + dz * Math.cos(a);
  const { walls } = model('mikulas', 0).k;
  expect(Math.abs(v)).toBeLessThan(0.5);
  // hráč s poloměrem 0,35 m se před dveře vejde a stěnu má na dosah
  for (const r of [0, 0.4]) expect(walls.some((w) => pointInRing(u + r, v, w.p)), `${r} m`).toBe(false);
  expect(walls.some((w) => pointInRing(u + 1.2, v, w.p))).toBe(true);
});
