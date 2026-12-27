import { preparedTest } from '../lib/preparedTest';
// Lampy kolem dočasných ploch nesmějí záviset na pořadí dlaždic ani na tom, zda už plocha stojí (stěny kluziště a trhu
// přibudou, až když se hráč přiblíží). Skutečné dlaždice a skutečné kolize, bez budov.
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LampStyle } from '../../src/city/lampLayout';
import { StreetLamps } from '../../src/city/StreetLamps';
import { marketLayout } from '../../src/city/ultra/marketLayout';
import { decodeTile, tileFile, tileKey, tileOf } from '../../src/data/worldCodec.mjs';
import type { TileData } from '../../src/data/types';
import { toLocal } from '../../src/geo/proj';
import { Collision, type Seg } from '../../src/world/Collision';
import { marketStallPlaces } from '../../src/world/landmarkRules';
import { marketSegments } from '../../src/world/marketCollision';
import { temporaryFootprints, temporarySiteAt } from '../../src/world/temporarySites';
import { boothLight, rinkLights, rinkWalls } from '../../src/attractions/rinkModel';
import { RINK_SITES } from '../../src/attractions/rinkSites';

// pravidlo o půdorysech jde v testu vypnout, aby šla zopakovat původní chyba
const rule = vi.hoisted(() => ({ on: true }));
vi.mock('../../src/world/temporarySites', async (original) => {
  const real = await original<typeof import('../../src/world/temporarySites')>();
  return { ...real, temporarySiteAt: (...args: Parameters<typeof real.temporarySiteAt>) => (rule.on ? real.temporarySiteAt(...args) : null) };
});
afterEach(() => { rule.on = true; });

const loaded = new Map<string, TileData>();
/** dlaždice v dosahu 40 m od půdorysů, jejichž jméno začíná `prefix` */
function tilesOf(prefix: string): string[] {
  const keys = new Set<string>();
  for (const f of temporaryFootprints().filter((s) => s.name.startsWith(prefix))) {
    const r = Math.hypot(f.hw, f.hl) + 40;
    for (const dx of [-r, 0, r]) for (const dz of [-r, 0, r]) {
      const [tx, tz] = tileOf(f.x + dx, f.z + dz), key = tileKey(tx, tz), path = `public/data/world/${tileFile(tx, tz)}`;
      if (!existsSync(path)) continue;
      if (!loaded.has(key)) loaded.set(key, decodeTile(readFileSync(path)));
      keys.add(key);
    }
  }
  return [...keys].sort();
}

const [cx, cz] = toLocal(50.08752, 14.42112), tree = { x: cx, y: 0, z: cz };
const stalls = marketLayout(tree, marketStallPlaces(cx, cz).map((p) => ({ ...p, y: 0, length: 2.5, width: 3.6, bottom: 0, top: 3.3 })), () => 0);
const places: { name: string; walls: Seg[] }[] = [
  { name: 'rink-wenceslas', walls: rinkWalls(RINK_SITES.wenceslas, 0.1, 0, 0) },
  { name: 'rink-letna', walls: rinkWalls(RINK_SITES.letna, 0.1, 0, 0) },
  // trh včetně pódia, občerstvení a betlému; pouť vlastní stěny nemá, ověřuje se jen pořadí dlaždic
  { name: 'market', walls: marketSegments({ stalls, tree }) },
  { name: 'fair', walls: [] },
];

/** `wallsAt` = po kolikáté dlaždici se plocha postaví, −1 = nikdy */
function layout(tiles: string[], walls: Seg[], wallsAt: number, reload?: string) {
  const terrain = { bbox: { minX: -6000, minZ: -6000, maxX: 6000, maxZ: 6000 }, heightAt: () => 0, isWater: () => false, isPortalCut: () => false };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  // lampy na mostech se plochy netýkají, rovina stačí
  collision.groundAt = () => ({ y: 0 }) as never;
  const lamps = new StreetLamps(collision);
  const add = (key: string) => {
    const t = loaded.get(key)!;
    lamps.addChunk(key, t.roads, t.areas);
    for (let i = 0; lamps.pending && i < 20_000; i++) lamps.pump(0);
    expect(lamps.pending).toBe(0);
  };
  tiles.forEach((key, i) => { if (i === wallsAt) collision.addSegs('plocha', walls); add(key); });
  if (wallsAt >= tiles.length) collision.addSegs('plocha', walls);
  if (reload) { lamps.removeChunk(reload); add(reload); }
  return [...lamps['lampsById'].values()].map(({ x, z }) => `${x.toFixed(2)},${z.toFixed(2)}`).sort();
}

describe('lampy u dočasných ploch nezávisejí na pořadí načtení', () => {
  for (const { name, walls } of places) preparedTest(`'${name}'`, 1, function* () {
    const tiles = tilesOf(name), reversed = [...tiles].reverse(), expected = layout(tiles, walls, -1);
    expect(expected.length).toBeGreaterThan(10);
    expect(layout(reversed, walls, -1)).toEqual(expected);
    expect(layout(tiles, walls, 0)).toEqual(expected);
    expect(layout(reversed, walls, 0)).toEqual(expected);
    yield;
    // plocha stojí a sousední dlaždice se načte znovu
    for (const key of tiles) expect(layout(tiles, walls, tiles.length, key)).toEqual(expected);
    expect(expected.filter((p) => { const [x, z] = p.split(',').map(Number); return temporarySiteAt(x, z); })).toEqual([]);
  });

  it('původní chyba: bez pravidla a příznaku rozhoduje, zda stěny kluziště už stojí; příznak sám závislost odstraní', () => {
    rule.on = false;
    const differs = (flag: boolean) => places.filter(({ name, walls }) => {
      const tiles = tilesOf(name), segs = walls.map((s) => ({ ...s, temporary: flag }));
      return layout(tiles, segs, 0).join() !== layout(tiles, segs, -1).join();
    }).map((p) => p.name);
    expect(differs(false)).toEqual(expect.arrayContaining(['rink-wenceslas', 'market']));
    expect(differs(true)).toEqual([]);
  });
});

describe('svítidla otevřeného kluziště neposouvají pouliční lampy', () => {
  const lights = (id: keyof typeof RINK_SITES) => {
    const { center, heading, width, length } = RINK_SITES[id], w = width / 2, sin = Math.sin(heading), cos = Math.cos(heading);
    return [...rinkLights(w, length / 2).map((l) => ({ ...l, power: 0.267, style: LampStyle.Modern })), { ...boothLight(w), power: 0.824, style: LampStyle.Historic }]
      .map(({ u, v, power, style }) => ({ x: center.x + u * cos + v * sin, z: center.z - u * sin + v * cos, y: 0, head: 4.5, power, style, temporary: true as const }));
  };
  /** `lightsAt` = před kolikátou dlaždicí se rozsvítí; `cars` = parkovací místa, před kterými lampy uhýbají */
  function run(id: keyof typeof RINK_SITES, tiles: string[], lightsAt: number, cars?: Float32Array, temporary = true) {
    const collision = new Collision({ bbox: { minX: -6000, minZ: -6000, maxX: 6000, maxZ: 6000 }, heightAt: () => 0, isWater: () => false, isPortalCut: () => false } as never, { walls: [], deckAt: () => null } as never);
    collision.groundAt = () => ({ y: 0 }) as never;
    const lamps = new StreetLamps(collision, cars && ((key) => (key === tiles[0] ? cars : undefined)));
    const fixed = lights(id).map((l) => (temporary ? l : { ...l, temporary: undefined }));
    const drain = () => { for (let i = 0; lamps.pending && i < 40_000; i++) lamps.pump(0); expect(lamps.pending).toBe(0); };
    tiles.forEach((key, i) => {
      if (i === lightsAt) lamps.addFixed('rink', fixed);
      const t = loaded.get(key)!;
      lamps.addChunk(key, t.roads, t.areas); drain();
    });
    if (lightsAt >= tiles.length) lamps.addFixed('rink', fixed);
    const street = () => tiles.flatMap((key) => lamps['chunks'].get(key)!.lamps!).map(({ x, z }) => ({ x, z }));
    const open = street();
    lamps.removeChunk('rink'); drain();
    expect(street()).toEqual(open);
    return open;
  }

  // počet lamp do 60 m od středu ledu
  it.each([['wenceslas', 24], ['letna', 8]] as const)('%s: %i lamp', (id, count) => {
    const tiles = tilesOf(`rink-${id}`), expected = run(id, tiles, -1);
    const { center } = RINK_SITES[id];
    expect(expected.filter((l) => Math.hypot(l.x - center.x, l.z - center.z) < 60)).toHaveLength(count);
    for (const at of [0, 1, tiles.length]) expect(run(id, tiles, at)).toEqual(expected);
    // pevná lampa mostu odstup dál vynucuje, takže test závislost opravdu vidí
    expect(run(id, tiles, 0, undefined, false)).not.toEqual(expected);
    // totéž, když lampy uhýbají parkovacím místům: stání leží na lampách nejblíž kluzišti
    const near = [...expected].sort((a, b) => Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z)).slice(0, 12);
    const cars = Float32Array.from(near.flatMap((l) => [l.x, l.z, 0])), moved = run(id, tiles, -1, cars);
    expect(moved).not.toEqual(expected);
    for (const at of [0, 1, tiles.length]) expect(run(id, tiles, at, cars)).toEqual(moved);
  });
});
