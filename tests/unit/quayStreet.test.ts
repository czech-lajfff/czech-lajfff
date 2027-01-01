// Koruna nábřežní zdi končí u okraje vozovky a kolejí, ne až za nimi (#1368).
import { existsSync, readFileSync } from 'node:fs';
import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { Embankments, fitQuays } from '../../src/world/embankment';
import { linesNear, rasinSidewalk, streetBack, streetEdge, streetLines } from '../../src/world/quayStreet';
import { quayProfile, RASIN_WIDTH } from '../../src/world/promenades';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { readRiver } from '../../tools/lib/river-files.mjs';

/** zeď podél osy x, souš na jih (+z) */
const v = { x: 50, z: 0, nx: 0, nz: 1, s: 50 };
const road = (p: number[], w = 6, more = {}) => ({ id: 1, p: Float32Array.from(p), w, t: 'secondary', ...more });
const lines = (...roads: object[]) => streetLines({ roads, rails: [] } as never);

describe('okraj ulice za nábřežní zdí', () => {
  it('okraj je osa bez půlky šířky; pěšiny, mosty a silnice před lícem se nepočítají', () => {
    expect(streetEdge(v, 0, lines(road([0, 8, 100, 8])))).toBeCloseTo(5, 1);
    expect(streetEdge(v, 0, lines(road([0, 8, 100, 8], 6, { t: 'footway' }), road([0, 8, 100, 8], 6, { bridge: 1 })))).toBe(Infinity);
    expect(streetEdge(v, 12, lines(road([0, 8, 100, 8])))).toBe(Infinity);
  });
  it('ulice kolmo ke zdi korunu neusekne, kolej ano', () => {
    expect(streetEdge(v, 0, lines(road([50, 0, 50, 60])))).toBe(Infinity);
    expect(streetEdge(v, 0, streetLines({ rails: [{ id: 2, p: Float32Array.from([0, 6, 100, 6]), t: 'tram' }] }))).toBeCloseTo(4.6, 1);
  });
  it('koruna nikdy nepřesáhne okraj, dotáhne se k němu a od vzdálené ulice se vrací plynule', () => {
    expect(streetBack(0, 7, 5, true)).toBe(5);
    expect(streetBack(0, 7, 5, false)).toBe(5);
    expect(streetBack(0, 7, 9, true)).toBe(9);
    expect(streetBack(0, 7, 9, false)).toBe(7);
    expect(streetBack(0, 7, Infinity, true)).toBe(7);
    expect(streetBack(0, 7, 0.1, true)).toBeGreaterThan(0.5);
    for (let e = 1; e < 20; e += 0.1) expect(Math.abs(streetBack(0, 7, e + 0.1, true) - streetBack(0, 7, e, true))).toBeLessThan(0.11);
  });
  it('vybere jen úsečky u dílu', () => {
    const l = lines(road([0, 8, 100, 8]), road([0, 400, 100, 400]));
    expect(linesNear([l], v, { ...v, x: 60 }).length).toBe(5);
  });
});

describe('koruna a vozovky ve skutečných datech', () => {
  const world = decodeBase(readFileSync('public/data/world/base.bin')), data = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const quays = fitQuays(data, world.water, world.bridges), river = new RiverMask(world.water, readRiver(), world.bbox), land = (x: number, z: number) => sampleHeight(data, x, z);
  const col = {
    terrain: { heightAt: land, drawnHeightAt: land, waterLevelAt: (x: number, z: number) => river.levelAt(x, z) }, groundAt: (x: number, z: number) => ({ y: land(x, z) }),
    raisedRoadAt: () => -Infinity, onRaisedRoads: [] as ((key: string) => void)[],
    bridges: { deckAt: () => null }, addSegs() {}, removeTile() {}, newCrowns: new Set<string>(),
  } as unknown as { crownAt(x: number, z: number, hint: number): number | undefined };
  const stream = { onTileLoaded: [] as ((t: unknown) => void)[], onTileUnloaded: [] };
  const lamps = new Map<string, { x: number; y: number; z: number }[]>();
  const quay = new Embankments(stream as never, new Scene(), col as never, { addFixed: (key: string, l: { x: number; y: number; z: number }[]) => lamps.set(key, l), removeChunk: (key: string) => lamps.delete(key) } as never, { date: new Date(2026, 6, 1), hours: 12 } as never, quays);
  const tiles = [...quays.tiles.keys()].map((k) => k.split(',').map(Number)).filter(([x, z]) => existsSync('public/data/world/' + tileFile(x, z)))
    .map(([x, z]) => ({ key: `${x},${z}`, data: decodeTile(readFileSync('public/data/world/' + tileFile(x, z))) }));
  for (const t of tiles) for (const load of stream.onTileLoaded) load(t);
  while (quay.refresh());
  /** Tady leží zaměřený říční chodník u Palackého náměstí. */
  const vaulted = (x: number, z: number) => x > -560 && x < -480 && z > 1612 && z < 1772;
  const under = (name: RegExp) => {
    let m = 0, axis = 0;
    for (const { data: d } of tiles) for (const r of d.roads) if (!r.bridge && !r.tunnel && /^(primary|secondary|tertiary|residential)$/.test(r.t) && name.test(r.name ?? '')) for (let k = 2; k < r.p.length; k += 2) {
      const dx = r.p[k] - r.p[k - 2], dz = r.p[k + 1] - r.p[k - 1], l = Math.hypot(dx, dz);
      axis += l;
      for (let s = 0; s < l; s += 2) if (!vaulted(r.p[k - 2] + dx * s / l, r.p[k - 1] + dz * s / l) && col.crownAt(r.p[k - 2] + dx * s / l, r.p[k - 1] + dz * s / l, Infinity) !== undefined) m += 2;
    }
    return { m, axis };
  };
  it.each(['Edvarda Beneše', 'Rašínovo', 'Masarykovo'])('%s: osa vozovky neleží pod korunou', (name) => {
    const { m, axis } = under(new RegExp(name));
    expect(axis).toBeGreaterThan(200);
    expect(m).toBe(0);
  });
  it('horní chodník nad klenbami má příčný spád do 3 % a končí u obrubníku', () => {
    let points = 0;
    for (const { a, width } of [...quays.tiles.values()].flat()) if (width === RASIN_WIDTH && vaulted(a.x, a.z) && a.z > 1640 && a.z < 1740) {
      const { front } = quayProfile(a, width), surveyed = rasinSidewalk(a)!;
      const at = (d: number) => col.crownAt(a.x + a.nx * d, a.z + a.nz * d, Infinity);
      const inner = surveyed.kerb - .25, outer = front + .3;
      expect(inner - outer).toBeGreaterThan(1.1);
      expect(at(outer)).toBeCloseTo(surveyed.height + .08, 1);
      expect(at(inner)).toBeCloseTo(surveyed.height + .08, 1);
      expect(Math.abs(at(outer)! - at(inner)!) / (inner - outer)).toBeLessThan(.03);
      expect(at(surveyed.kerb + .25)).toBeUndefined();
      points++;
    }
    expect(points).toBeGreaterThan(5);
  });
  it('lampy stojí na koruně', () => {
    const all = [...lamps.values()].flat();
    expect(all.length).toBeGreaterThan(100);
    // v prudkém ohybu se korunami kryjí dva díly
    expect(all.filter((l) => !(Math.abs((col.crownAt(l.x, l.z, Infinity) ?? -Infinity) - l.y) < 0.15)).length).toBeLessThan(4);
  });
  // náplavka je tu 15 m široká, osa vozovky leží od břehu dál než 24 m
  it.each([[-85, -614], [250, -656], [-104, -609]])('za širokou náplavkou u %i, %i neleží pod korunou ani okraj vozovky', (x, z) => {
    let points = 0; const covered: string[] = [];
    for (const { data: d } of tiles) for (const r of d.roads) if (!r.bridge && !r.tunnel && /^(primary|secondary|tertiary|residential)$/.test(r.t)) for (let k = 2; k < r.p.length; k += 2) {
      const dx = r.p[k] - r.p[k - 2], dz = r.p[k + 1] - r.p[k - 1], l = Math.hypot(dx, dz);
      for (let s = 0; s < l; s++) for (const e of [-1, 1]) {
        const o = e * (r.w / 2 - 0.4), px = r.p[k - 2] + dx * s / l - dz / l * o, pz = r.p[k - 1] + dz * s / l + dx / l * o;
        if (Math.hypot(px - x, pz - z) > 30) continue;
        points++;
        if (col.crownAt(px, pz, Infinity) !== undefined) covered.push(`${px.toFixed(1)}, ${pz.toFixed(1)}`);
      }
    }
    expect(points).toBeGreaterThan(20);
    expect(covered).toEqual([]);
  });
});
