import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { roadwaysAt } from '../../src/city/foreignRoadway';
import { KEPT_LAMPS } from '../../src/city/lampLayout';
import { RAIL_OVERHANG } from '../../src/transit/tramClearance';
import { cityRig } from '../lib/cityLamps';

it('v celém městě nestojí žádná lampa ve vozovce žádného druhu ani na přechodu, kromě vyjmenovaných, ani na tramvajové koleji', async () => {
  const { tiles, make } = cityRig(), lamps = make();
  for (const [key, t] of tiles) {
    await setImmediate();
    lamps.addChunk(key, t.roads, t.areas);
  }
  for (let i = 0; lamps.pending && i < 1e6; i++) {
    if (i % 16 === 0) await setImmediate();
    lamps.pump(1000);
  }
  const all = [...lamps['lampsById'].values()].filter((l) => l.generatedBy !== undefined && !l.bridge);
  expect(all.length).toBeGreaterThan(90_000);
  // rezerva u kraje: v obytných ulicích bez chodníku a u zdí stojí lampa těsně za krajem vlastní vozovky
  const roads = [...tiles.values()].flatMap((t) => t.roads), names = new Map(roads.map((r) => [r.id, `${r.t} ${r.name ?? r.id}`]));
  const at = roadwaysAt([roads]), bad: string[] = [], kept = new Set<string>();
  for (const [i, { x, z }] of all.entries()) {
    if (i % 2048 === 0) await setImmediate();
    const ids = at(x, z, 0.5), key = `${x},${z}`;
    if (KEPT_LAMPS.has(key)) kept.add(key);
    if (lamps.tramClear!.blocked(x, z, 0, false, RAIL_OVERHANG)) bad.push(`${key}: kolej`);
    if (ids.length && !KEPT_LAMPS.has(key)) bad.push(`${key}: ${ids.map((id) => (id < 0 ? 'přechod ' : '') + names.get(Math.abs(id))).join(', ')}`);
  }
  expect(bad).toEqual([]);
  expect(kept).toEqual(new Set(KEPT_LAMPS));
}, 90_000);
