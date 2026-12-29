import { expect, it } from 'vitest';
import { hasUnderpassLights, underpassLights } from '../../src/city/underpassLights';
import data from '../../src/data/underpassLights.json';
import { TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { lampFalloff, lampReach, RAYS } from '../../src/world/lampLight';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { Collision } from '../../src/world/Collision';

const terrain = { heightAt: () => 3 };
it('podjezdy mají krátké vějíře a ani součet blízkých světel nepřekročí běžnou lampu', () => {
  const sources = Object.keys(data).flatMap(key => {
    const lights = underpassLights(key, terrain);
    for (const l of lights) {
      expect([Math.floor(l.x / TILE_SIZE), Math.floor(l.z / TILE_SIZE)].join(',')).toBe(key);
      expect(l.fan).toHaveLength(RAYS);
      expect(Math.min(...l.fan)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...l.fan)).toBeLessThanOrEqual(lampReach(l.h));
    }
    return lights;
  });
  for (const l of sources) {
    const sum = sources.reduce((v, o) => v + o.power * lampFalloff(Math.hypot(l.x - o.x, l.z - o.z), o.h), 0);
    expect(sum).toBeLessThan(0.75);
  }
  expect(underpassLights('999,999', terrain)).toEqual([]);
  expect(hasUnderpassLights('999,999')).toBe(false);
});

it('svítí cyklostezka pod Trojským mostem, soukromá komunikace ani polní cesta ne', () => {
  const ids = Object.values(data).flat().map(l => l.id);
  expect(ids).toContain(394315787);
  for (const id of [995533783, 133060888, 386293950]) expect(ids).not.toContain(id);
});

it('při odjezdu z dlaždice zmizí i stropní světla, na desku se nedostanou', () => {
  const key = Object.keys(data)[0], sources = underpassLights(key, terrain);
  const lamps = new StreetLamps({
    terrain, bridges: { deckAt: () => 8 }, removeVehicleObstacles() {},
  } as unknown as Collision);
  lamps.addPassageLights('underpass:' + key, sources);
  const { x, z } = sources[0];
  const lamp = lamps.nearby(x, z, 1)[0];
  expect(lamp.ceiling).toBe(true);
  expect(lamp.halo).toBeUndefined();
  expect(lamp.light.layer).toBeUndefined();
  expect(lamp.light.fan).toBe(sources[0].fan);
  lamps.removeChunk('underpass:' + key);
  expect(lamps.nearby(x, z, 1)).toEqual([]);
});

it('nepřenese osvětlení horní vozovky z předpolí Čechova a Štefánikova mostu pod desku', () => {
  const ids = new Set(Object.values(data).flat().map(l => l.id));
  // 998180856 má na x −293,7 z −732,8 vozovku přímo na desce, nikoli na terénu.
  expect(ids.has(998180856)).toBe(false);
  expect(ids.has(4086162)).toBe(false);
  expect(ids.has(135704733)).toBe(false);
});
