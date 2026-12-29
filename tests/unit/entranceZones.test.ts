import { expect, it } from 'vitest';
import { ENTRANCE_LIGHTS, inEntrance } from '../../src/city/entranceZones';
import { MUNICIPAL_DOOR } from '../../src/interiors/municipalVisit';
import { TOWERS } from '../../src/world/landmarkRules';
import { gate as local, PORTAL } from '../../src/world/municipalPlan';

const [mx, mz] = TOWERS.find((s) => s.key === 'municipalHouse')!.c;
const gate = (u: number, v: number): [number, number] => { const [x, z] = local(u, v); return [mx + x, mz + z]; };

it('pod markýzou Obecního domu a před jeho dveřmi lampa nestojí, vedle vchodu ano', () => {
  expect(inEntrance(MUNICIPAL_DOOR.x, MUNICIPAL_DOOR.z)).toBe(true);
  for (const u of [-PORTAL.column[0], 0, PORTAL.column[0]]) expect(inEntrance(...gate(u, 4))).toBe(true);
  for (const u of [-8, 8]) expect(inEntrance(...gate(u, 4))).toBe(false);
  expect(inEntrance(...gate(0, 8))).toBe(false);
});

it('světla pod markýzou leží v zóně vchodu', () => {
  for (const l of ENTRANCE_LIGHTS) expect(inEntrance(l.x, l.z)).toBe(true);
});
