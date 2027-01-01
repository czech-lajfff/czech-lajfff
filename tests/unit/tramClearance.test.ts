// Průjezdný profil tramvají: nic se sloupkem nebo podstavcem nesmí stát v dráze vozu (i na skutečných datech).
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { decodeTerrain, decodeTile, FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { curveTracks } from '../../src/roads/trackCurve';
import type { TerrainData, TileData, TransitData } from '../../src/data/types';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { prepareSignals } from '../../src/roads/signals';
import { NODE } from '../../src/data/roadCodec.mjs';
import { onBridge, pedSignalPoses, placeSigns, signalPole, signFit, type SignFit } from '../../src/roads/signs';
import { layoutLamps } from '../../src/city/lampLayout';
import { alignContainers, clearCycleways, clearFurniture, clearRailway, FURN_FOOT, levelFurniture, separateBenches } from '../../src/city/furnitureFoot';
import { FurniturePlacer } from '../../src/city/furniturePlacer';
import type { FurnKind } from '../../src/city/furnitureModels';
import { squareFurniture } from '../../src/city/squareFurniture';
import { sampleHeight } from '../../src/world/heightfield';
import { offsetPolyline, rightOf, STOP_SIDE } from '../../src/transit/trackGeom';
import { Polyline } from '../../src/core/util';
import { StopProps } from '../../src/transit/stopProps';
import { onRoad, STOP_POLE_R, TramClearance, TRACK_OFFSET, TRAM_HALF, TRAM_MARGIN } from '../../src/transit/tramClearance';

/** dlaždice s uhlazenými osami tramvají jako ve hře */
const curvedTile = (bytes: Parameters<typeof decodeTile>[0]) => { const t = decodeTile(bytes); t.rails = curveTracks(t.rails); return t; };

const SHELTER = [FURN_FOOT.shelter[0], FURN_FOOT.shelter[1]] as const;
const rail = (p: number[], extra = {}) => ({ id: 1, p: Float32Array.from(p), t: 'tram', ...extra });
const EDGE = TRAM_HALF + TRAM_MARGIN;

describe('průjezdný profil', () => {
  it('přímá kolej: šířka vozu a rezerva, tunel a vlak ne', () => {
    const c = new TramClearance([]);
    c.addTile('0,0', [rail([0, 50, 200, 50]), { ...rail([0, 80, 200, 80]), t: 'rail' }, rail([0, 110, 200, 110], { tunnel: 1 as const })]);
    expect(c.blocked(100, 50 + EDGE + 0.29, 0.3)).toBe(true);
    expect(c.blocked(100, 50 + EDGE + 0.31, 0.3)).toBe(false);
    expect(c.blocked(100, 80, 0.3)).toBe(false);
    expect(c.blocked(100, 110, 0.3)).toBe(false);
    c.removeTile('0,0');
    expect(c.blocked(100, 50, 0.3)).toBe(false);
  });

  it('v oblouku je profil širší o vybočení vozu', () => {
    const arc: number[] = [], R = 25;
    for (let a = 0; a <= 90; a += 5) arc.push(100 + R * Math.sin(a * Math.PI / 180), 100 - R * Math.cos(a * Math.PI / 180));
    const c = new TramClearance([]);
    c.addTile('0,0', [rail(arc)]);
    const at = (d: number) => c.blocked(100 + (R + d) * Math.SQRT1_2, 100 - (R + d) * Math.SQRT1_2, 0);
    expect(at(EDGE + 0.4)).toBe(true);
    expect(at(-EDGE - 0.4)).toBe(true);
    expect(at(EDGE + 1)).toBe(false);
  });

  it('osa GTFS platí jen tam, kde souběžná kolej z OSM není', () => {
    const c = new TramClearance([[0, 100, 400, 100]]), z = 100 + TRACK_OFFSET;
    expect(c.blocked(200, z, 0)).toBe(true);
    c.addTile('0,0', [rail([0, 103, 200, 103])]);
    expect(c.blocked(100, z - 0.3, 0)).toBe(false); // tady vůz jede po koleji na z = 103
    expect(c.blocked(100, 103, 0)).toBe(true);
    expect(c.blocked(300, z, 0)).toBe(true);
  });

  it('posunutý označník stojí na zemi svého nového místa', () => {
    const props = new StopProps([{ x: 10, z: 0, h: 0, mode: 'tram' }, { x: 40, z: 0, h: 0, mode: 'tram' }], (x) => x / 10, () => 0,
      (x, z) => (x === 10 ? { x: x + 5, z } : { x, z }));
    const at: number[][] = [];
    props.collect(0, 0, 100, (_m, x, y, z) => at.push([x, y, z]));
    expect(at).toEqual([[15, 1.5, 0], [40, 4, 0]]);
  });

  it('sloupek nestojí ani mezi dvěma kolejemi, i když by se tam vešel', () => {
    const c = new TramClearance([]);
    c.addTile('0,0', [rail([0, 50, 200, 50]), rail([0, 53.4, 200, 53.4])]);
    expect(c.blocked(100, 51.7, 0.2)).toBe(false);
    const p = c.fit(100, 51.7, 0, 1, 0.2)!;
    expect(p.z).toBeGreaterThan(53.4 + EDGE + 0.2 - 0.01);
    expect(c.fit(100, 51.7, 0, 1, 0.2, () => false)).toBeNull();
  });

  it('kolej na mostě vadí jen tomu, co stojí na mostě', () => {
    const c = new TramClearance([]);
    c.addTile('0,0', [rail([0, 50, 200, 50], { bridge: 1 as const }), rail([0, 80, 200, 80])]);
    expect([c.blocked(100, 50, 0.2, false), c.blocked(100, 50, 0.2, true), c.blocked(100, 50, 0.2)]).toEqual([false, true, true]);
    expect([c.blocked(100, 80, 0.2, false), c.blocked(100, 80, 0.2, true)]).toEqual([true, false]);
  });

  it('přístřešek se posune podél nástupiště, když napříč místo není', () => {
    const c = new TramClearance([]);
    c.addTile('0,0', [rail([0, 50, 200, 50])]);
    const p = c.fitBox(100, 51, 2.05, 0.75, 0, (x) => x > 106, 4, 24)!;
    expect(p.x).toBeGreaterThan(106);
    expect(c.boxBlocked(p.x, p.z, 2.05, 0.75, 0)).toBe(false);
    expect(c.fitBox(100, 51, 2.05, 0.75, 0, (x) => x > 106, 4)).toBeNull();
    // za kolejí se otočí čelem zpátky k ní
    expect(c.fitBox(100, 51, 2.05, 0.75, 0, (_x, z) => z < 49, 8)!.turn).toBe(true);
    expect(c.fitBox(100, 51, 2.05, 0.75, 0, (_x, z) => z > 51, 8)!.turn).toBe(false);
  });

  it('sloupek ustoupí za koleje, ne na vozovku; bez místa se vynechá', () => {
    const c = new TramClearance([]);
    c.addTile('0,0', [rail([0, 50, 200, 50]), rail([0, 53, 200, 53])]);
    const p = c.fit(100, 50, 0, 1, 0.3)!;
    expect(p.z).toBeGreaterThan(53 + EDGE + 0.3 - 1e-6);
    expect(p.z).toBeLessThan(53 + EDGE + 0.3 + 0.3);
    expect(c.fit(100, 50, 0, 1, 0.3, () => false)).toBeNull();
    expect(c.fit(100, 20, 0, 1, 0.3)).toEqual({ x: 100, z: 20 });
    expect(onRoad([{ id: 1, p: Float32Array.of(0, 0, 100, 0), w: 6, t: 'primary' }], 50, 3.1)).toBe(true);
    expect(onRoad([{ id: 1, p: Float32Array.of(0, 0, 100, 0), w: 6, t: 'footway' }], 50, 0)).toBe(false);
  });
});

const DIR = 'public/data/world';
describe('skutečná data Prahy', () => {
  it('žádná značka, semafor, lampa ani mobiliář nestojí v průjezdu tramvaje', () => {
    const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
    const tram = new TramClearance(transit.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape)));
    const tiles: TileData[] = [], byKey = new Map<string, TileData>(), gone: [number, number][] = [], levels: string[] = [], poles: { name: string; x: number; z: number; h: number }[] = [];
    for (const f of readdirSync(DIR)) {
      const m = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(f);
      if (!m) continue;
      const t = curvedTile(readFileSync(`${DIR}/${f}`));
      tram.addTile(`${m[1]},${m[2]}`, t.rails);
      byKey.set(`${m[1]},${m[2]}`, t);
      if (t.rails.some((r) => r.t === 'tram')) tiles.push(t);
    }
    expect(tiles.length).toBeGreaterThan(50);

    const count = { signs: [0, 0, 0], pedSignals: [0, 0, 0], signals: [0, 0, 0], lamps: [0, 0, 0], furniture: [0, 0, 0], shelters: [0, 0, 0], stops: [0, 0, 0] };
    const tally = (k: keyof typeof count, before: number, after: number, dropped: number) => { count[k][0] += before; count[k][1] += after; count[k][2] += dropped; };

    const d = readRoads(), g = new RoadGraph(d), p = prepareSignals(d), idx = new CrossingIndex(g, p.carDegree, p.stops), ct = crossingTiles(d);
    for (const k of ct.keys) idx.ensureTile(k);
    const signalNodes = new Set(p.stops.map((s) => s.node));
    d.nodes.flags.forEach((f, n) => { if (f & NODE.SIGNAL) signalNodes.add(n); });
    const fit = signFit(g, tram), nodes = [...d.nodes.x.keys()], crossings = idx.list;
    // úroveň (most / země) zná jen pravidlo, které prvek umisťuje: počítá se přímo v něm
    const watched: SignFit = (x, z, ox, oz, r, up) => {
      const q = fit(x, z, ox, oz, r, up), k = r === 0.2 ? 'pedSignals' : 'signs';
      tally(k, +tram.blocked(x, z, r, up), q ? +(tram.blocked(q.x, q.z, r, up) || tram.between(q.x, q.z)) : 0, 0);
      return q;
    };
    const was = placeSigns(g, nodes, crossings, (n) => signalNodes.has(n)), now = placeSigns(g, nodes, crossings, (n) => signalNodes.has(n), watched);
    const ped = (l: typeof was) => l.filter((s) => s.kind === 'pedSignal'), plate = (l: typeof was) => l.filter((s) => s.kind !== 'pedSignal');
    tally('signs', 0, 0, plate(was).length - plate(now).length);
    tally('pedSignals', 0, 0, ped(was).length - ped(now).length);
    // čočky semaforů pro chodce kreslí TrafficRender ze stejných míst jako sloupky
    const c0 = crossings.find((c) => c.ctrl >= 0 && pedSignalPoses(c, fit, onBridge(d, c.edges[0])).length === 2)!;
    for (const q of pedSignalPoses(c0, fit, onBridge(d, c0.edges[0]))) expect(now.some((s) => s.kind === 'pedSignal' && s.x === q.x && s.z === q.z)).toBe(true);
    for (const s of p.stops) {
      const a = signalPole(s)!, up = onBridge(d, s.edge), b = signalPole(s, fit, up);
      tally('signals', +tram.blocked(a.x, a.z, 0.25, up), b ? +tram.blocked(b.x, b.z, 0.25, up) : 0, b ? 0 : 1);
    }
    for (const t of tiles) {
      const free = layoutLamps(t.roads, t.areas), clear = layoutLamps(t.roads, t.areas, {
        blocked: (x, z, _cx, _cz, up) => tram.blocked(x, z, 0.12, !!up), fit: (x, z, ox, oz, up) => tram.fit(x, z, ox, oz, 0.2, (px, pz) => !onRoad(t.roads, px, pz), up) });
      // poloha lampy se zaokrouhluje na decimetry
      tally('lamps', free.filter((l) => tram.blocked(l.x, l.z, 0.12, !!l.bridge)).length, clear.filter((l) => tram.blocked(l.x, l.z, 0.12, !!l.bridge)).length, free.length - clear.length);
      for (const l of clear) if (!tram.blocked(l.x, l.z, 0.12, !!l.bridge) && tram.blocked(l.x, l.z, 0.12)) levels.push(`${l.bridge ? 'na mostě' : 'pod mostem'} ${l.x},${l.z}`);
      const hits = (f: Float32Array | undefined) => {
        let n = 0;
        for (let i = 0; f && i < f.length; i += 4) {
          const [hx, hz, h] = FURN_FOOT[FURN_KINDS[f[i + 2]] as FurnKind];
          if (tram.boxBlocked(f[i], f[i + 1], h > 0 ? hx : 0.4, h > 0 ? hz : 0.4, f[i + 3], false)) n++;
        }
        return n;
      };
      const f0 = squareFurniture(t), f1 = clearFurniture({ ...t, furn: f0 }, tram);
      const shelters = (f: Float32Array | undefined) => { let n = 0; for (let i = 2; f && i < f.length; i += 4) if (FURN_KINDS[f[i]] === 'shelter') n++; return n; };
      const lost = shelters(f0) - shelters(f1);
      tally('shelters', shelters(f0), shelters(f1), lost);
      if (lost) for (let i = 0; f0 && i < f0.length; i += 4) if (FURN_KINDS[f0[i + 2]] === 'shelter' && tram.boxBlocked(f0[i], f0[i + 1], ...SHELTER, f0[i + 3], false)
        && !clearFurniture({ ...t, furn: f0.slice(i, i + 4) }, tram)!.length) gone.push([f0[i], f0[i + 1]]);
      tally('furniture', hits(f0), hits(f1), ((f0?.length ?? 0) - (f1?.length ?? 0)) / 4);
    }
    // označníky zastávek jako v Transit.ts
    for (const r of transit.routes) if (r.mode === 'tram') for (const v of r.variants) {
      const line = new Polyline(offsetPolyline(v.shape, TRACK_OFFSET));
      for (const s of v.stops) {
        const [tx, tz, h] = line.sample(line.project(s.x, s.z).s), [ox, oz] = rightOf(h), x = tx + ox * STOP_SIDE, z = tz + oz * STOP_SIDE;
        if (poles.some((q) => q.name === s.name && Math.hypot(q.x - x, q.z - z) < 60 && Math.cos(q.h - h) > 0)) continue;
        const roads = byKey.get(`${Math.floor(x / 500)},${Math.floor(z / 500)}`)?.roads ?? [];
        const p = tram.fitStop(x, z, ox, oz, STOP_POLE_R, (px, pz) => !onRoad(roads, px, pz));
        poles.push({ name: s.name, x, z, h });
        tally('stops', +tram.blocked(x, z, STOP_POLE_R), p ? +(tram.blocked(p.x, p.z, STOP_POLE_R) || tram.between(p.x, p.z)) : 0, p ? 0 : 1);
        if (!p) console.log('bez označníku', s.name, x.toFixed(1), z.toFixed(1));
      }
    }
    console.log('lampy v jiné úrovni než kolej', levels.length, levels.join(' | '));
    for (const [x, z] of gone) {
      const n = [...poles].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      console.log('bez přístřešku', x.toFixed(1), z.toFixed(1), n.name, Math.hypot(n.x - x, n.z - z).toFixed(0), 'm');
    }
    expect(count.stops[2]).toBe(0);
    console.log('celkem značek', plate(was).length, 'chodeckých semaforů', ped(was).length);
    console.log('v průjezdu tramvaje před → po, vynecháno:', JSON.stringify(count));
    for (const [k, [before, after]] of Object.entries(count)) { if (k === 'shelters') { expect(after, 'přístřešky').toBe(before); continue; } expect(after, k).toBe(0); if (k !== 'furniture') expect(before, k).toBeGreaterThan(0); }
  }, 120_000);

  // Dřív rozhodovalo, zda už je načtená sousední dlaždice s kolejemi: přístřešek po návratu stál i o 27 m jinde.
  it('místo mobiliáře nezávisí na pořadí načítání dlaždic', async () => {
    const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
    const shapes = transit.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape));
    const tiles = new Map<string, TileData>();
    for (const f of readdirSync('public/data/world')) {
      const m = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(f);
      if (m) tiles.set(`${m[1]},${m[2]}`, curvedTile(readFileSync(`public/data/world/${f}`)));
    }
    const terrain = decodeTerrain(readFileSync('public/data/terrain.bin')) as TerrainData, ground = { height: (x: number, z: number) => sampleHeight(terrain, x, z), water: () => false };
    type Placed = Map<string, Float32Array | undefined>;
    const run = async (keys: string[]) => {
      const placer = new FurniturePlacer(shapes, 500, (k) => tiles.has(k), async (k) => tiles.get(k)!.rails, ground), out: Placed = new Map();
      for (const key of keys) out.set(key, await placer.place(tiles.get(key)!));
      return { out, read: placer.readCount };
    };
    /** dřívější umístění: jen s kolejemi dlaždic, které se už načetly */
    const early = (keys: string[]) => {
      const tram = new TramClearance(shapes), out: Placed = new Map();
      for (const key of keys) { const t = tiles.get(key)!; tram.addTile(key, t.rails); out.set(key, clearFurniture({ ...t, furn: separateBenches(squareFurniture(t)) }, tram)); }
      return out;
    };
    const keys = [...tiles.keys()], back = [...keys].reverse();
    const differ = (a: Placed, b: Placed) =>
      keys.filter((k) => { const x = a.get(k), y = b.get(k); return x?.length !== y?.length || !!x && x.some((v, i) => v !== y![i]); });
    const all = new TramClearance(shapes);
    for (const [key, t] of tiles) all.addTile(key, t.rails);
    const whole: Placed = new Map(keys.map((k) => {
      const t = tiles.get(k)!, furn = clearFurniture({ ...t, furn: clearRailway(clearCycleways(separateBenches(squareFurniture(t)), t.roads), t.rails) }, all);
      return [k, levelFurniture({ ...t, furn: alignContainers({ ...t, furn }, all, ground.water) }, all, ground)];
    }));
    const a = await run(keys), b = await run(back), old = differ(early(keys), early(back));
    console.log('dlaždic', keys.length, 'čtených sousedů', a.read, 'dřív záleželo na pořadí u', old.join(' '));
    // s dnešními daty už na pořadí nic nezávisí, sousední koleje se ale pořád čtou
    expect(a.read).toBeGreaterThan(0);
    expect(differ(a.out, b.out)).toEqual([]);
    // a je stejné, jako kdyby bylo načtené celé město
    expect(differ(a.out, whole)).toEqual([]);
    // kontejner srovnaný s chodníkem ani koš přesunutý ze svahu neskončí v průjezdu vlaku
    expect(keys.filter((k) => clearRailway(a.out.get(k), tiles.get(k)!.rails) !== a.out.get(k))).toEqual([]);
  }, 120_000);
});
