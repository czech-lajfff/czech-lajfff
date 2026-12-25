// Akceptace datové pipeline (#2): build-world, build-terrain a build-transit doběhnou offline nad malým
// commitnutým fixture (tests/fixtures/pipeline, generuje make-fixture.mjs) a jsou deterministické.
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TransitData, WorldManifest } from '../../src/data/types';
import { decodeTile, decodeBase, decodeLod, decodeOverview, decodeTerrain, tileFile, FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { KIND, UNKNOWN } from '../../src/data/treeKinds.mjs';
import { toLatLon, toLocal } from '../../src/geo/proj';
import { mergeTransitData } from '../../src/transit/transitData';
import { WORLD_SURFACES, worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { ROAD_CLASSES, EDGE, NODE, WAY, SURFACES } from '../../src/data/roadCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { footSegs } from '../../src/city/StreetFurniture';
import { FURN, FURN_FOOT } from '../../src/city/furnitureModels';
import { pointInRing } from '../../src/core/util';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FX = path.join(ROOT, 'tests/fixtures/pipeline');
const BBOX = '50.085,14.408,50.089,14.418';

const run = (script: string, args: string[]) => execFileSync(process.execPath, [path.join(ROOT, 'tools', script), ...args], { cwd: ROOT, stdio: 'pipe', env: { ...process.env, NO_COLOR: '1' } });
const buildWorld = (out: string, ...inputs: string[]) =>
  run('build-world.mjs', [`--osm=${FX}/osm.json`, `--out=${out}`, `--bbox=${BBOX}`, ...inputs]);

function build(out: string): void {
  buildWorld(out);
  run('build-terrain.mjs', [`--out=${out}`, `--bbox=${BBOX}`, `--dem-asc=${FX}/dem.asc`, `--river=${FX}/river.json`, `--weirs=${FX}/osm.json`]);
  run('build-transit.mjs', [`--gtfs=${FX}/gtfs`, `--out=${out}`, `--bbox=${BBOX}`, `--ferries=${FX}/ferries.json`]);
  run('build-roads.mjs', [`--osm=${FX}/osm.json`, `--nodes=${FX}/none.json`, `--out=${out}`, `--bbox=${BBOX}`]);
}

/** hash všech výstupních souborů (relativní cesta + obsah) */
function digest(dir: string): string {
  const h = createHash('sha256');
  const walk = (d: string) => {
    for (const f of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else { h.update(path.relative(dir, p)); h.update(readFileSync(p)); }
    }
  };
  walk(dir);
  return h.digest('hex');
}

describe('datová pipeline nad fixture', () => {
  let a = '', b = '';
  beforeAll(() => {
    a = mkdtempSync(path.join(tmpdir(), 'pl-a-'));
    b = mkdtempSync(path.join(tmpdir(), 'pl-b-'));
    build(a);
    build(b);
    return () => { rmSync(a, { recursive: true, force: true }); rmSync(b, { recursive: true, force: true }); };
  }, 120000);

  it('je deterministická (stejný vstup = stejné bajty)', () => {
    expect(digest(a)).toBe(digest(b));
  });

  it('build-world zapisuje stejný otisk do obou výstupů nad fixture', () => {
    const first = readFileSync(path.join(a, 'world/pipeline.json'), 'utf8');
    expect(first).toBe(readFileSync(path.join(b, 'world/pipeline.json'), 'utf8'));
    expect(JSON.parse(first)).toEqual(worldPipelineHash([]));
    expect(JSON.parse(first)).not.toEqual(worldPipelineHash()); // Fixture nepoužívá městské povrchy ani DMR.
  });

  it('build-world otiskuje obsah výslovného DMR spolu s povrchy, bez přepínače otisk DMR nepřidá', () => {
    // Jen repozitářové vstupy jsou součástí otisku; výstup zůstává mimo repozitář.
    const scratch = mkdtempSync(path.join(ROOT, '.pl-dmr-'));
    const terrain = path.join(scratch, 'terrain.bin');
    const out = path.join(scratch, 'out');
    const surfaces = `--surfaces=${WORLD_SURFACES}`;
    const readHash = () => JSON.parse(readFileSync(path.join(out, 'world/pipeline.json'), 'utf8'));
    try {
      buildWorld(out, surfaces);
      const withoutTerrain = readHash();
      expect(withoutTerrain).toEqual(worldPipelineHash([WORLD_SURFACES]));

      const bytes = readFileSync(path.join(a, 'terrain.bin'));
      writeFileSync(terrain, bytes);
      buildWorld(out, surfaces, `--terrain=${terrain}`);
      const withTerrain = readHash();
      expect(withTerrain).toEqual(worldPipelineHash([WORLD_SURFACES, terrain]));
      expect(withTerrain.files).toBe(withoutTerrain.files + 1);
      expect(withTerrain.pipelineHash).not.toBe(withoutTerrain.pipelineHash);

      bytes[bytes.length - 1] ^= 1;
      writeFileSync(terrain, bytes);
      buildWorld(out, surfaces, `--terrain=${terrain}`);
      expect(readHash().pipelineHash).not.toBe(withTerrain.pipelineHash);

      buildWorld(out, surfaces);
      expect(readHash()).toEqual(withoutTerrain);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 30000);

  it('povrchy přežijí ořez a kodek včetně díry; přehled bere jen povrchovou trať', () => {
    const dir = path.join(a, 'world'), m = JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8')) as WorldManifest;
    const ar = m.list.flatMap(([x,z]) => decodeTile(readFileSync(path.join(dir, tileFile(x,z)))).areas);
    for (const k of ['railway', 'pitch_clay', 'pitch_turf', 'pitch', 'pitch_hard', 'allotments', 'brownfield', 'construction', 'industrial', 'cemetery'])
      expect(ar.some(p => p.k === k), k).toBe(true);
    expect(new Set(ar.filter(p => p.k === 'parking').map(p => p.id)).size).toBe(1);
    const ov = decodeOverview(readFileSync(path.join(dir, 'overview.bin')));
    expect(ov.areas.find(p => p.id === 9201)?.holes).toBeUndefined(); // malá díra je jen v detailu
    expect(ar.some(p => p.id === 9201 && p.holes?.length)).toBe(true);
    expect(ov.rails.filter(r => r.t === 'rail')).toHaveLength(1);
  });

  it('build-world: dlaždice, budovy (dvůr, části), POI bez komerčních jmen', () => {
    const m: WorldManifest = JSON.parse(readFileSync(path.join(a, 'world/index.json'), 'utf8'));
    expect(m.tileSize).toBe(500);
    expect(m.snapshot).toBe('2026-12-01T00:00:00.000Z');
    // obrysy s building:part nahrazeny částmi; ze „Věže“ a „Křídla“ (části jen zčásti) zůstávají zbytky obrysů (#100)
    expect(m.counts.buildings).toBe(12);
    const tiles = m.list.map(([tx, tz]) => decodeTile(readFileSync(path.join(a, 'world', tileFile(tx, tz)))));
    const buildings = tiles.flatMap((t) => t.buildings);
    expect(buildings.length).toBe(12);
    expect(buildings.find(b => b.id === 1001)).toMatchObject({ t: 'apartments' });
    expect(buildings.find(b => b.id === 1001)?.name).toBeUndefined();
    expect(buildings.some(b => b.name === 'Kostel (test)')).toBe(true);
    expect(buildings.some((x) => x.holes?.length === 1)).toBe(true);
    // #100: roh se shlukem drobných bodů zůstane (plocha jako v OSM, ne ukousnutá úhlopříčkou)
    const area = (p: ArrayLike<number>) => { let s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += p[i] * p[j + 1] - p[j] * p[i + 1]; } return Math.abs(s / 2); };
    const osmArea = (lat: number, lon: number, dLat: number, dLon: number) => {
      const [x0, z0] = toLocal(lat, lon), [x1, z1] = toLocal(lat + dLat, lon + dLon);
      return Math.abs((x1 - x0) * (z1 - z0));
    };
    const corner = buildings.find((x) => x.name === 'Roh (test)')!;
    expect(area(corner.p) / (osmArea(50.0886, 14.4152, 0.0002, 0.0005) - osmArea(50.0887, 14.41545, 0.0001, 0.00025))).toBeGreaterThan(0.99);
    // obrys pokrytý částí jen zpředu: část 0–20 m a zbytek obrysu (zadní křídlo) s vlastní výškou a jménem
    const front = buildings.find((x) => x.c === 'white' && x.h === 20)!;
    const back = buildings.find((x) => x.name === 'Křídlo (test)')!;
    expect(front.name).toBeUndefined(); // komerční část nedědí jméno obrysu
    expect(front.h).toBe(20);
    expect(back.h).toBeCloseTo(3 * 3.3 + 1, 1);
    expect(area(back.p) / osmArea(50.0853, 14.4150, 0.0003, 0.0003)).toBeCloseTo(0.6, 1);
    expect(area(front.p) + area(back.p)).toBeCloseTo(osmArea(50.0853, 14.4150, 0.0003, 0.0003), -1);
    // věž uprostřed obrysu: zbytek obrysu je dvůr kolem ní
    expect(buildings.find((x) => x.name === 'Věž (test)' && x.holes?.length === 1)).toBeDefined();
    // #90: střecha domu (část bez min_height) stojí na těle 0–20 m a tělo bez roof:shape má plochou střechu
    const body = buildings.find((x) => x.c === 'sand' && x.h === 20);
    const roof = buildings.find((x) => x.roof === 'hipped' && x.h === 32);
    expect(roof?.minH).toBe(20);
    expect(body?.roof).toBe('flat');
    expect(body?.name).toBe('Dům (test)');
    const part = buildings.find((x) => x.roof === 'pyramidal');
    expect(part?.h).toBe(40);
    expect(part?.name).toBe('Věž (test)'); // jméno převzaté z nahrazeného obrysu
    // zeleň z osm-green.json: dva stromy z uzlů, platany z řady (na vozovce vynechané), keř, plot po úsecích a záhon (#208)
    const kinds = tiles.flatMap((t) => [...t.treeInfo].filter((_, i) => i % 2 === 0)), row = kinds.filter((k) => k === KIND.platan).length;
    expect(kinds.filter((k) => k === UNKNOWN).length).toBe(2);
    expect(kinds.filter((k) => k === KIND.ker).length).toBe(1);
    expect(row).toBeGreaterThanOrEqual(3);
    expect(row).toBeLessThan(7);
    const hedges = tiles.flatMap((t) => [...t.hedges]);
    expect(hedges.length / 6).toBe(9);
    expect(hedges[4]).toBeCloseTo(1.5, 4);
    expect(hedges[5]).toBe(KIND.plot_zeleny);
    expect(tiles.flatMap((t) => t.areas).some((x) => x.k === 'flowerbed')).toBe(true);
    // náměstí z relací (osm-street.json, #213): hranice náměstí složená ze dvou cest a pěší plocha; přehledová mapa hranici nemá
    const plaza = tiles.flatMap((t) => t.areas).filter((x) => x.k === 'plaza');
    expect(plaza.map((x) => x.name)).toEqual(['Náměstí (test)']);
    expect(plaza[0].p.length).toBe(8);
    expect(tiles.flatMap((t) => t.areas).filter((x) => x.k === 'square' && x.id === 9002).length).toBe(1);
    // mobiliář (#213): lavičky, sloupek a reklamní sloup; krytá kolárna (bicycle_parking=shed) ne; přístřešek z uzlu
    // a ze zastávky se shelter=yes, lavička v přístřešku ne (má ji model)
    const furn = tiles.flatMap((t) => [...(t.furn ?? [])]);
    const furnKinds: string[] = [];
    for (let i = 2; i < furn.length; i += 4) furnKinds.push(FURN_KINDS[furn[i]]);
    expect(furnKinds.filter((k) => !['cafe_table', 'parasol', 'planter'].includes(k)).sort()).toEqual(['advertising_column', 'bench', 'bench', 'bollard', 'shelter', 'shelter', 'waste_basket']);
    // zahrádka kavárny (outdoor_seating=yes) mezi severní fasádou domu a pěší cestou: stolky v řadách podél fasády
    // (natočené podél cesty), slunečníky; nic v domě ani v pruhu chodců u osy cesty
    const tables: number[] = [];
    for (let i = 0; i < furn.length; i += 4) if (FURN_KINDS[furn[i + 2]] === 'cafe_table') tables.push(furn[i], furn[i + 1], furn[i + 3]);
    expect(tables.length / 3).toBeGreaterThanOrEqual(3);
    expect(furnKinds).toContain('parasol');
    const [, pathZ] = toLocal(50.0872, 14.4154), [, wallZ] = toLocal(50.0871, 14.4154);
    for (let i = 0; i < tables.length; i += 3) {
      expect(tables[i + 1]).toBeGreaterThan(pathZ + 0.8 + 0.4); // pruh chodců u osy cesty volný (sever = −z)
      expect(tables[i + 1]).toBeLessThan(wallZ - 0.5); // před fasádou, ne v domě
      expect(Math.abs(Math.cos(tables[i + 2]))).toBeGreaterThan(0.99); // delší strana stolku podél ulice (východ–západ)
    }
    // lavička s direction=90 hledí na východ: model hledí do +z, natočení π/2 ho otočí na +x
    const east = tiles.flatMap((t) => { const f = t.furn ?? []; const o: number[] = []; for (let i = 0; i < f.length; i += 4) if (f[i + 2] === 0) o.push(f[i + 3]); return o; });
    expect(east.some((h) => Math.abs(h - Math.PI / 2) < 0.03)).toBe(true);
    // zaparkovaná auta (#213): neoznačená obytná ulice má stání po obou stranách, hlavní silnice bez tagů ne
    const cars = tiles.flatMap((t) => [...(t.cars ?? [])]);
    expect(cars.length / 3).toBeGreaterThan(10);
    // u zastávky auta nestojí: 30 m před ní a 5 m za ní ve směru jízdy
    const sh: number[] = [];
    for (let i = 0; i < furn.length; i += 4) if (FURN_KINDS[furn[i + 2]] === 'shelter') sh.push(furn[i], furn[i + 1]);
    for (let i = 0; i < cars.length; i += 3) for (let k = 0; k < sh.length; k += 2) {
      const dx = sh[k] - cars[i], dz = sh[k + 1] - cars[i + 1], f = dx * Math.sin(cars[i + 2]) + dz * Math.cos(cars[i + 2]);
      const side = Math.abs(dx * Math.cos(cars[i + 2]) - dz * Math.sin(cars[i + 2]));
      expect(f > -5 && f < 30 && side < 10, `auto ${cars[i]},${cars[i + 1]} u zastávky`).toBe(false);
    }
    const test = tiles.flatMap((t) => t.roads).filter((r) => r.name === 'Testovací');
    expect(test.every((r) => r.pkL && r.pkR)).toBe(true);
    expect(tiles.flatMap((t) => t.roads).filter((r) => r.name === 'Hlavní (test)').some((r) => r.pkL || r.pkR)).toBe(false);
    const pois = tiles.flatMap((t) => t.pois);
    expect(pois.filter((p) => p.k === 'shop')).toHaveLength(2);
    expect(pois.find((p) => p.k === 'shop')?.name).toBeUndefined();
    expect(pois.filter(p => p.k === 'theatre').map(p => p.name)).toEqual([undefined]);
    expect(pois.find((p) => p.k === 'museum')?.name).toBe('Muzeum (test)');
    // každá budova leží v dlaždici svého těžiště
    for (const t of tiles) for (const x of t.buildings) {
      let cx = 0, cz = 0;
      for (let i = 0; i < x.p.length; i += 2) { cx += x.p[i]; cz += x.p[i + 1]; }
      expect(Math.floor(cx / (x.p.length / 2) / 500)).toBe(t.tx);
      expect(Math.floor(cz / (x.p.length / 2) / 500)).toBe(t.tz);
    }
    // souřadnice odpovídají projekci (0,1 m)
    const [ex, ez] = toLocal(50.0884, 14.4172);
    const base = decodeBase(readFileSync(path.join(a, 'world/base.bin')));
    expect(base.subwayEntrances[0].x).toBeCloseTo(Math.round(ex * 10) / 10, 1);
    expect(base.subwayEntrances[0].z).toBeCloseTo(Math.round(ez * 10) / 10, 1);
    expect(base.water.length).toBe(1);
    expect(base.bridges.map((r) => r.name)).toContain('Karlův most');
    expect(base.passages.length).toBe(1);
    expect(decodeLod(readFileSync(path.join(a, 'world/lod.bin'))).tiles.flatMap((t) => t.buildings).length).toBe(12);
    // voda, park a pěší plocha z relace; hranice náměstí (plaza) v přehledu není
    expect(decodeOverview(readFileSync(path.join(a, 'world/overview.bin'))).areas.map((x) => x.k).sort()).toEqual(['park', 'railway', 'square', 'water'].sort());
  });

  it('žádný podnik ve fixtuře nemá stolek ani truhlík v přístupu ke dveřím', () => {
    // Obecná kontrola nad vydávanou dlaždicí fixture: přístup zvenku před nejbližší stěnou budovy k POI
    // nesmí blokovat kolizní obdélníky stolků ani truhlíků (jen budovy samotné prostor před fasádou nechávají).
    const m: WorldManifest = JSON.parse(readFileSync(path.join(a, 'world/index.json'), 'utf8'));
    const tiles = m.list.map(([tx, tz]) => decodeTile(readFileSync(path.join(a, 'world', tileFile(tx, tz)))));
    const buildings = tiles.flatMap((t) => t.buildings);
    const terrain = { bbox: { minX: -1000, minZ: -1000, maxX: 1000, maxZ: 1000 }, heightAt: () => 0, water: { pool: () => 0 } };
    const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
    c.addTile('fixture', buildings.map((rec) => ({ rec, base: 0, top: rec.h })));
    const garden: ReturnType<typeof footSegs> = [];
    for (const t of tiles) {
      const f = t.furn ?? [];
      for (let i = 0; i < f.length; i += 4) {
        const kind = FURN[f[i + 2]];
        if (kind !== 'cafe_table' && kind !== 'planter') continue;
        const [hx, hz, height] = FURN_FOOT[kind];
        garden.push(...footSegs(f[i], f[i + 1], f[i + 3], hx, hz, -.3, height));
      }
    }
    c.addSegs('garden:fixture', garden);
    const pois = tiles.flatMap((t) => t.pois);
    expect(pois.length).toBeGreaterThanOrEqual(3);
    let checked = 0;
    for (const poi of pois) {
      const house = buildings.find((b) => pointInRing(poi.x, poi.z, b.p));
      if (!house) continue;
      // U každého podniku ověř přístup před každou vnější stěnou budovy (dveře mohou být
      // z kteréhokoli obytného průčelí); stolek ani truhlík nesmí stát v přístupovém pásu.
      const p = house.p;
      for (let i = 0; i < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], bx = p[(i + 2) % p.length], bz = p[(i + 3) % p.length];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        if (l2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((poi.x - ax) * dx + (poi.z - az) * dz) / l2));
        const wx = ax + dx * t, wz = az + dz * t;
        const l = Math.sqrt(l2), nx = dz / l, nz = -dx / l;
        const sign = (poi.x - wx) * nx + (poi.z - wz) * nz < 0 ? 1 : -1;
        // Venkovní přístupový bod leží 0,55 m před fasádou; normála míří ven z půdorysu.
        const px = wx + nx * sign * 0.55, pz = wz + nz * sign * 0.55;
        expect(pointInRing(px, pz, house.p), `POI ${poi.id} mimo půdorys`).toBe(false);
        expect(c.resolve(px, pz, .35, 0).hit, `POI ${poi.id} blokuje stolek nebo truhlík`).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  it('stavba nad fixture zachová psí výběhy z tools/data/dog-places.json', () => {
    const m: WorldManifest = JSON.parse(readFileSync(path.join(a, 'world/index.json'), 'utf8'));
    const source = JSON.parse(readFileSync(path.join(ROOT, 'tools/data/dog-places.json'), 'utf8')) as {
      dogPlaces: NonNullable<WorldManifest['dogPlaces']>;
    };
    expect(source.dogPlaces.parks).toHaveLength(25);
    expect(source.dogPlaces.parkNodes).toHaveLength(7);
    expect(m.dogPlaces).toEqual(source.dogPlaces);
  });

  it('build-terrain: Int16 mřížka 10 m, vyhloubená řeka, pahorek na západě', () => {
    const t = decodeTerrain(readFileSync(path.join(a, 'terrain.bin')));
    expect(t.cell).toBe(10);
    expect(t.heights.length).toBe(t.nx * t.nz);
    const at = (lat: number, lon: number) => {
      const [x, z] = toLocal(lat, lon);
      return t.heights[Math.round((z - t.z0) / t.cell) * t.nx + Math.round((x - t.x0) / t.cell)];
    };
    expect(at(50.0870, 14.4116)).toBeCloseTo(-3, 1); // koryto pod jezem (úsek „sever“ = y 0)
    expect(at(50.0870, 14.4060)).toBeGreaterThan(at(50.0870, 14.4170)); // pahorek
    expect(t.waterLevelAsl).toBeCloseTo(189.5, 1); // datum = hladina úseku pod jezem (DEM)
  });

  it('build-terrain: výšky hladin jsou jen v river-levels.json, river.json je bez nich', () => {
    const file = (name: string) => readFileSync(path.join(a, name), 'utf8');
    expect(file('river.json')).not.toMatch(/"(datum|level|asl|dem)"|ČÚZK/);
    expect(file('river-levels.json')).not.toMatch(/"(seeds|cuts|bbox|p)"|OpenStreetMap/);
  });

  it('build-terrain: úseky hladiny mezi jezy (river.json), koryto a nábřeží podle úseku', () => {
    const river = readRiver(a);
    const t = decodeTerrain(readFileSync(path.join(a, 'terrain.bin')));
    expect(river.datum).toBe(t.waterLevelAsl);
    expect(river.pools.map((p) => p.id)).toEqual(['jih', 'sever']);
    const [jih, sever] = river.pools;
    expect(sever.level).toBe(0);
    expect(jih.level).toBeGreaterThan(1); // DEM: 190,9 nad jezem × 189,5 pod ním (rozmazání u jezu)
    expect(jih.level).toBeLessThanOrEqual(1.4);
    expect(river.cuts).toHaveLength(1);
    expect(river.cuts[0].kind).toBe('weir');
    const at = (lat: number, lon: number) => {
      const [x, z] = toLocal(lat, lon);
      return t.heights[Math.round((z - t.z0) / t.cell) * t.nx + Math.round((x - t.x0) / t.cell)];
    };
    expect(at(50.0849, 14.4116)).toBeCloseTo(jih.level - 3, 1); // koryto nad jezem
    // první uzel za korytem (západně) je nábřeží aspoň 0,6 m nad hladinou svého úseku
    const [cx, cz] = toLocal(50.0849, 14.4116);
    const iz = Math.round((cz - t.z0) / t.cell);
    let ix = Math.round((cx - t.x0) / t.cell);
    while (ix > 0 && t.heights[iz * t.nx + ix] < jih.level - 2.9) ix--;
    expect(t.heights[iz * t.nx + ix]).toBeGreaterThanOrEqual(jih.level + 0.6 - 0.05);
  });

  it('build-transit: tramvaj ve 2 směrech, metro se vstupy', () => {
    const tr: TransitData = JSON.parse(readFileSync(path.join(a, 'transit.json'), 'utf8'));
    expect(tr.serviceDate).toBe('20261202'); // první středa od začátku platnosti feedu
    const tram = tr.routes.find((r) => r.short === '17')!;
    expect(tram.mode).toBe('tram');
    expect(tram.variants.map((v) => v.dir).sort()).toEqual([0, 1]);
    expect(tram.variants[0].stops.map((s) => s.name)).toEqual(['Západ', 'Most', 'Východ']);
    expect(tram.variants[0].headwaySec).toBe(600);
    expect(tr.metroStations.map((s) => s.name)).toEqual(['Staroměstská (test)', 'Čapí (test)']);
    const st = tr.metroStations.find((s) => s.name === 'Staroměstská (test)')!;
    expect(st.entrances.length).toBe(1);
    expect(st.lines).toEqual(['A']);
    // provozní doba a jízdní doby zastávek
    expect(tram.variants[0].span).toEqual([10 * 3600, 10 * 3600 + 5 * 600]);
    expect(tram.variants[0].stops.map((s) => s.t)).toEqual([0, 120, 240]);
    expect(tram.night).toBeUndefined();
    expect(tram.variants[0].deps).toBeUndefined();
  });

  it('build-transit: noční linka, vlak s tabulí a tunelem, sezónní přívoz z rozpisu', () => {
    const read = (file: string) => JSON.parse(readFileSync(path.join(a, file), 'utf8'));
    const tr = mergeTransitData(read('transit.json'), read('transit-osm.json'), read('transit-ferries.json'));
    const night = tr.routes.find((r) => r.short === '97')!;
    expect(night.night).toBe(true);
    expect(night.variants[0].span).toEqual([24 * 3600 + 600, 24 * 3600 + 600 + 3 * 1800]);
    expect(night.variants[0].deps!.length).toBe(4);
    expect(night.variants[0].headwaySec).toBe(1800); // bez denních odjezdů: interval z celé noci
    // vlak: jen linky S/R, technický bod vynechán, tunel z OSM na východní části
    expect(tr.routes.filter((r) => r.mode === 'rail').map((r) => r.short)).toEqual(['S7']);
    const s7 = tr.routes.find((r) => r.short === 'S7')!;
    expect(s7.variants[0].stops.map((s) => s.name)).toEqual(['Nádraží Západ (test)', 'Nádraží Východ (test)']);
    const tun = s7.variants[0].tunnels!;
    expect(tun.length).toBe(1);
    expect(tun[0][0]).toBeGreaterThan(400);
    expect(tun[0][1]).toBeGreaterThan(tun[0][0] + 200);
    // posun na kolej po úsecích: OSM kolej leží 2,2 m jižně (vpravo) od osy GTFS (#116)
    const ro = s7.variants[0].railOff!;
    expect(ro.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < ro.length; i += 2) expect(ro[i]).toBeCloseTo(2.2, 0);
    const rs = tr.railStations!;
    expect(rs.map((s) => s.name)).toEqual(['Nádraží Západ (test)']); // na konečné se nenastupuje
    expect(rs[0].departures.map((d) => d[0])).toEqual([8 * 3600, 8.5 * 3600, 9 * 3600]);
    expect(rs[0].departures[0].slice(1, 4)).toEqual(['S7', 'Beroun', 0]);
    // přívoz: sezónní P9 doplněný z rozpisu, P8 mimo výřez vynechán
    const ferries = tr.routes.filter((r) => r.mode === 'ferry');
    expect(ferries.map((r) => r.short)).toEqual(['P9']);
    const p9 = ferries[0];
    expect(p9.synthetic).toBe(true);
    expect(p9.season).toEqual({ from: '04-01', to: '10-31' });
    expect(p9.variants.map((v) => v.stops.map((s) => s.name))).toEqual([['Levý břeh', 'Pravý břeh'], ['Pravý břeh', 'Levý břeh']]);
    expect(p9.variants[0].deps![0]).toBe(28800);
    expect(p9.variants[1].deps![0]).toBe(28800 + 900);
    expect(p9.variants[0].shape.length).toBe(6); // přístaviště + bod v řece + přístaviště
  });

  it('build-roads: graf s křižovatkami, jednosměrkou, semaforem a přechodem', () => {
    const g = readRoads(path.join(a, 'roads.bin'));
    const wayOf = (name: string) => g.ways.name.findIndex((n) => g.names[n] === name);
    const hl = wayOf('Hlavní (test)'), jd = wayOf('Jednosměrná (test)'), ts = wayOf('Testovací');
    expect(hl).toBeGreaterThanOrEqual(0);
    expect(ROAD_CLASSES[g.ways.cls[hl]]).toBe('secondary');
    expect(g.ways.speed[hl]).toBe(50);
    expect(g.ways.lanes[hl]).toBe(2);
    expect(g.ways.w[hl]).toBeCloseTo(10, 1);
    expect(g.ways.flags[hl] & WAY.AI).toBeTruthy();
    expect(g.ways.flags[jd] & WAY.ONEWAY).toBeTruthy();
    expect(SURFACES[g.ways.surf[jd]]).toBe('sett');
    expect(g.ways.speed[ts]).toBe(40); // výchozí pro residential
    expect(g.ways.limit[hl]).toBe(50); // značka maxspeed má přednost
    expect(g.ways.limit[ts]).toBe(50); // zákonný městský limit je oddělený od rychlosti simulace
    // uzel na souřadnicích
    const nodeAt = (lat: number, lon: number) => {
      const [x, z] = toLocal(lat, lon);
      for (let i = 0; i < g.nodes.x.length; i++) if (Math.hypot(g.nodes.x[i] - x, g.nodes.z[i] - z) < 0.2) return i;
      return -1;
    };
    const sig = nodeAt(50.0876, 14.4175), cross = nodeAt(50.0876, 14.4150), j = nodeAt(50.0876, 14.4160);
    expect(g.nodes.flags[sig] & NODE.SIGNAL).toBeTruthy();
    expect(g.nodes.flags[cross] & NODE.CROSSING).toBeTruthy();
    // křižovatka Hlavní × Jednosměrná má 3 hrany, semafor (Hlavní × Testovací) 3 hrany
    const deg = (n: number) => { let d = 0; for (let e = 0; e < g.edges.a.length; e++) if (g.edges.a[e] === n || g.edges.b[e] === n) d++; return d; };
    expect(deg(j)).toBe(3);
    expect(deg(sig)).toBe(3);
    // jednosměrka: auto jen ve směru cesty, kolo a pěší oběma směry (bez oneway:bicycle jen po směru)
    for (let e = 0; e < g.edges.a.length; e++) {
      const f = g.edges.flags[e];
      if (g.edges.way[e] === jd) { expect(f & EDGE.CAR_F).toBeTruthy(); expect(f & EDGE.CAR_B).toBeFalsy(); expect(f & EDGE.FOOT).toBeTruthy(); }
      // semafor platí pro vozidla přijíždějící ke křižovatce
      if (g.edges.b[e] === sig && g.ways.flags[g.edges.way[e]] & WAY.AI) expect(f & EDGE.SIG_B).toBeTruthy();
      if (g.edges.a[e] === sig && g.ways.flags[g.edges.way[e]] & WAY.AI) expect(f & EDGE.SIG_A).toBeTruthy();
    }
    // pěší most a chodník jsou jen pro pěší, délky hran sedí s tvarem
    const most = wayOf('Karlův most');
    const e0 = g.edges.way.findIndex((w) => w === most);
    expect(g.edges.flags[e0] & (EDGE.CAR_F | EDGE.CAR_B)).toBe(0);
    expect(g.edges.flags[e0] & EDGE.BRIDGE).toBeTruthy();
    const [mx0] = toLocal(50.0865, 14.4092), [mx1] = toLocal(50.0865, 14.4140);
    expect(g.edges.len[e0]).toBeCloseTo(mx1 - mx0, 0);
  });
});

it('zakreslená zahrádka nechá průchod od dveří domu i podniku k chodníku', () => {
  const out = mkdtempSync(path.join(tmpdir(), 'pl-mapped-garden-'));
  const position = (x: number, z: number) => {
    const [lat, lon] = toLatLon(x, z);
    return { lat, lon };
  };
  const geometry = (points: number[][]) => points.map(([x, z]) => position(x, z));
  const way = (id: number, tags: Record<string, string>, points: number[][]) =>
    ({ type: 'way', id, tags, geometry: geometry(points) });
  const door = { type: 'node', id: 501, tags: { entrance: 'main' }, ...position(71, 87) };
  try {
    writeFileSync(path.join(out, 'osm.json'), JSON.stringify({ elements: [
      way(501, { building: 'yes' }, [[69, 77], [81, 77], [81, 87], [69, 87], [69, 77]]),
      way(502, { highway: 'residential' }, [[60, 100], [100, 100]]),
      { type: 'node', id: 502, tags: { amenity: 'restaurant' }, ...position(77, 86) },
    ] }));
    writeFileSync(path.join(out, 'osm-street.json'), JSON.stringify({ elements: [
      way(503, { leisure: 'outdoor_seating' }, [[70, 87.5], [79, 87.5], [79, 96], [70, 96], [70, 87.5]]),
    ] }));
    writeFileSync(path.join(out, 'addr.json'), JSON.stringify({ snapshot: '2026-12-01T00:00:00Z', elements: [door] }));
    run('build-world.mjs', [`--osm=${out}/osm.json`, `--addr=${out}/addr.json`,
      `--out=${out}`, '--bbox=50.086,14.420,50.089,14.424']);
    const { furn = [] } = decodeTile(readFileSync(path.join(out, 'world', tileFile(0, 0))));
    const terrain = { bbox: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, heightAt: () => 0, water: { pool: () => 0 } };
    const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
    const garden: ReturnType<typeof footSegs> = [];
    let tables = 0;
    for (let i = 0; i < furn.length; i += 4) {
      const kind = FURN[furn[i + 2]];
      if (kind !== 'cafe_table' && kind !== 'parasol') continue;
      if (kind === 'cafe_table') tables++;
      const [hx, hz, h] = FURN_FOOT[kind];
      garden.push(...footSegs(furn[i], furn[i + 1], furn[i + 3], hx, hz, -.3, h));
    }
    expect(tables).toBeGreaterThan(0);
    c.addSegs('garden:fixture', garden);
    for (const x of [71, 77]) for (let z = 87; z <= 96; z += 0.1) {
      expect(c.resolve(x, z, .35, 0).hit, `Přístup od dveří (${x}, 87), z = ${z.toFixed(1)}`).toBe(false);
    }
  } finally { rmSync(out, { recursive: true, force: true }); }
});

it('data:build po finálním terénu znovu sestaví svět a teprve pak staví transit a roads', () => {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  const steps = pkg.scripts['data:build'].split(/\s*&&\s*/);
  const firstWorld = steps.indexOf('node tools/build-world.mjs');
  const terrain = steps.indexOf('node tools/build-terrain.mjs');
  const secondWorld = steps.indexOf('node tools/build-world.mjs', firstWorld + 1);
  const transit = steps.indexOf('node tools/build-transit.mjs');
  const roads = steps.indexOf('node tools/build-roads.mjs');
  const letna = steps.indexOf('node tools/build-letna-roads.mjs');
  expect(firstWorld).toBeGreaterThanOrEqual(0);
  expect(firstWorld).toBeLessThan(terrain);
  expect(secondWorld).toBeGreaterThan(terrain);
  expect(secondWorld).toBeLessThan(transit);
  expect(secondWorld).toBeLessThan(roads);
  expect(secondWorld).toBeLessThan(letna);
});
