import { preparedTest } from '../lib/preparedTest';
import { beforeAll, describe, expect, it } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assignHouseNumbers, besideEntrance, parseHouseNumbers, selectFrontage } from '../../tools/lib/houseNumbers.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { parterOpenings } from '../../src/world/facade';
import { layoutDigits, placeHouseNumbers, plateSize } from '../../src/world/houseNumberLayout';

it('vybere uliční hranu místo dvora a odmítne slepou zeď i dvorní vchod', () => {
  const box = [0, 0, 10, 0, 10, 9, 0, 9], street = x => ({ px: x, pz: -3 });
  expect(selectFrontage(box, { x: 5, z: 7 }, street)).toMatchObject({ edge: 0 });
  expect(selectFrontage(box, { x: 5, z: 7 }, street, (x, z) => z === 0)).toBeNull();
  expect(selectFrontage(box, { x: 4, z: 9, entrance: true }, street)).toBeNull();
  const door = selectFrontage(box, { x: 4, z: 0, entrance: true }, street);
  expect(door.edge).toBe(0);
  expect(door.x).toBeCloseTo(3.05);
});

it('tabulku posune doprava z pohledu ulice, případně na druhou stranu vchodu', () => {
  expect(besideEntrance(0.5, 10, 1)).toBeCloseTo(0.405);
  expect(besideEntrance(0.05, 10, 1)).toBeCloseTo(0.145);
  expect(besideEntrance(0.5, 10, -1)).toBeCloseTo(0.595);
});

const address = (id, x, z, number, street, entrance) => {
  const [lat, lon] = toLatLon(x, z);
  return { type: 'node', id, lat, lon, tags: { 'addr:housenumber': number, 'addr:street': street, entrance } };
};
const box = (id, x0, z0, x1, z1) => ({ id, h: 12, p: [x0, z0, x1, z0, x1, z1, x0, z1] });

it('rohový dům dostane dvě různá čo. na správná průčelí, zdvojený adresní bod se sloučí', () => {
  const house = box(1, 0, 0, 25, 30);
  const roads = [{ name: 'Severní', p: [-5, -4, 30, -4] }, { name: 'Východní', p: [29, -4, 29, 35] }];
  const entries = [address(1, 18, 14, '120/32', 'Severní'), address(2, 18, 14, '120/5a', 'Východní'),
    address(3, 10, 0, '120/32', 'Severní', 'main')];
  expect(assignHouseNumbers(entries, [house], roads).get(house)).toMatchObject([
    { edge: 0, blue: '32', street: 'Severní', x: expect.closeTo(9.05, 2) },
    { edge: 1, blue: '5a', street: 'Východní' },
  ]);
});

it('vynechá adresu za jinou budovou, v průjezdu a u neshodné ulice', () => {
  const house = box(1, 0, 0, 25, 30);
  const road = { name: 'Ulice', p: [-5, -20, 30, -20] };
  const entry = address(1, 12, 0, '120/32', 'Ulice');
  expect(assignHouseNumbers([entry], [house], [road]).has(house)).toBe(true);
  expect(assignHouseNumbers([entry], [house, box(2, 0, -12, 25, -5)], [road]).has(house)).toBe(false);
  expect(assignHouseNumbers([entry], [house], [road, { p: [12, -20, 12, 30], bp: 1 }]).has(house)).toBe(false);
  expect(assignHouseNumbers([{ ...entry, tags: { ...entry.tags, 'addr:street': 'Jiná' } }], [house], [road]).has(house)).toBe(false);
});

it('rozliší čp. a čo.; nevymýšlí chybějící údaje', () => {
  expect(parseHouseNumbers({ 'addr:housenumber': '120/12A' })).toEqual({ red: '120', blue: '12a' });
  expect(parseHouseNumbers({ 'addr:conscriptionnumber': '120', 'addr:streetnumber': '3a' })).toEqual({ red: '120', blue: '3a' });
  expect(parseHouseNumbers({ 'addr:place': 'Testov', 'addr:housenumber': '120' })).toEqual({ red: '120', blue: '' });
  expect(parseHouseNumbers({ 'addr:street': 'Testovací', 'addr:housenumber': '120' })).toBeNull();
  expect(parseHouseNumbers({ 'addr:housenumber': '1;2' })).toBeNull();
});

it('vlastní glyfy 12a vycentruje bez překryvu, pět znaků se vejde na modrou desku', () => {
  expect(layoutDigits('12a', 0.25, 0.2).map(d => d.glyph)).toEqual([1, 2, 10]);
  const d = layoutDigits('1234a', 0.25, 0.2);
  expect(d[2].x).toBe(0);
  expect(d[4].x + d[4].w / 2).toBeLessThan(0.10);
  expect(d[0].x).toBe(-d[4].x);
  expect(d[1].x - d[0].x).toBeGreaterThan(d[0].w);
  expect(layoutDigits('1/2', 0.25, 0.2)).toEqual([]);
});

const plaque = { building: 0, edge: 0, u: 0.5, y: 2.15, red: '148', blue: '12a' };
const frontage = (w, shopEdges = []) => ({
  rec: { ...box(-1, 0, 0, w, 10), roof: 'flat' }, base: 6, top: 18, shopEdges: new Set(shopEdges),
});

it('bez parteru ponechá kotvu a místní výšku, pod nízký okap tabulku nevnutí', () => {
  const b = { ...frontage(1.7), streetHeight: x => 7 + x / 10 };
  const [red, blue] = placeHouseNumbers([plaque], [b]);
  expect(red).toMatchObject({ x: 0.85, z: 0, nx: 0, nz: -1, text: '148' });
  expect(red.y).toBeCloseTo(9.235);
  expect(red.y - blue.y).toBeCloseTo(0.27);
  expect(placeHouseNumbers([plaque], [{ ...b, top: 9 }])).toEqual([]);
});

it('na celoprosklené úzké hraně zvedne obě tabulky nad ostění', () => {
  const b = frontage(1.8, [0]);
  const plates = placeHouseNumbers([plaque], [b]);
  expect(plates).toHaveLength(2);
  for (const p of plates) {
    expect(p.x).toBeCloseTo(0.9);
    expect(p.y - plateSize(p.blue)[1] / 2).toBeGreaterThan(b.base + parterOpenings(1.8, true)[0].y1);
  }
});

it('vchod mezi výlohami: najde nejbližší plný pilíř pro celou dvojici', () => {
  const b = frontage(9.3, [0]);
  const [left, door, right] = parterOpenings(9.3, true);
  expect(door.u1 - door.u0).toBeLessThan(left.u1 - left.u0);
  const x = door.u0 + 0.1;
  const plates = placeHouseNumbers([{ ...plaque, u: x / 9.3 }], [b]);
  expect(plates).toHaveLength(2);
  for (const p of plates) {
    const half = plateSize(p.blue)[0] / 2;
    expect(p.y).toBeCloseTo(b.base + (p.blue ? 1.88 : 2.15));
    expect(p.x - half).toBeGreaterThan(left.u1);
    expect(p.x + half).toBeLessThan(door.u0);
    expect(p.x + half).toBeLessThan(right.u0);
  }
});

it('rozsah ostění zahrnuje skutečný sklon v aFac: mezi výlohami se vejde i vodorovná tabulka', () => {
  const b = { ...frontage(9.3, [0]), streetHeight: x => 6 + x / 3 };
  const plates = placeHouseNumbers([plaque], [b]);
  expect(plates).toHaveLength(2);
  expect(plates[0].y - b.streetHeight(plates[0].x)).toBeCloseTo(2.15, 1);
  for (const p of plates) {
    const half = plateSize(p.blue)[0] / 2;
    expect(parterOpenings(9.3, true).every(r => p.x + half < r.u0 || p.x - half > r.u1)).toBe(true);
  }
});

it('tabulky respektují výlohu od sousední hrany a plný pilíř na společném průčelí', () => {
  const b = { ...frontage(31, [0]), shopPoints: new Map([[0, [0.2]]]) };
  b.rec.p = [0, 0, 3.875, 0, 31, 0, 31, 10, 0, 10];
  // Osm polí širokých 3,875 m. V prvním jsou dveře, ostatní jsou výlohy: aktivní parter nemá slepá pole.
  const bay = 31 / 8;
  const at = x => placeHouseNumbers([{ ...plaque, edge: 1, u: (x - bay) / (31 - bay) }], [b]);
  for (const field of [1, 2]) {
    const plates = at((field + 0.5) * bay);
    expect(plates).toHaveLength(2);
    for (const p of plates) {
      // Obě sousední výlohy nechávají tabulce pilíř mezi sebou.
      for (const axis of [field - 0.5, field + 0.5, field + 1.5])
        expect(Math.abs(p.x - axis * bay) - plateSize(p.blue)[0] / 2).toBeGreaterThan(1.34 + 0.13);
      expect(p.y).toBeCloseTo(b.base + (p.blue ? 1.88 : 2.15));
    }
  }
});

it('nároží: při obsazené hraně hledá dál na téže uliční čáře, nikoli za rohem', () => {
  const b = frontage(9.3, [0, 1]);
  b.rec.p = [0, 0, 1.8, 0, 9.3, 0, 9.3, 10, 0, 10];
  const closed = { u0: 0, u1: 10, y0: 6, y1: 12 };
  const blocked = { reserved: (_, edge) => edge === 0 ? [closed] : [] };
  const plates = placeHouseNumbers([plaque], [b], blocked);
  expect(plates).toHaveLength(2);
  expect(plates[0].x).toBeGreaterThan(1.8);
  expect(plates[0]).toMatchObject({ z: 0, nx: 0, nz: -1 });
  expect(placeHouseNumbers([plaque], [b], { reserved: (_, edge) => edge <= 1 ? [closed] : [] })).toEqual([]);
  const corner = placeHouseNumbers([{ ...plaque, edge: 2, blue: '13' }], [b], blocked);
  expect(corner[1]).toMatchObject({ x: 9.3, nx: 1, text: '13' });
});

it('obejde zároveň štít i markýzu, podloubí nekryje ani při změně výšky', () => {
  const b = frontage(1.8, [0]);
  const sign = { x: 0.9, z: 0, y: 9.04, nx: 0, nz: -1, width: 1.8, awning: true, slot: 1 };
  expect(placeHouseNumbers([plaque], [b], { signs: [sign] })).toEqual([]);
  // Samotný štít v instalační výšce nepřekáží; visící volán ano.
  const wide = frontage(9.3, [0]), atPier = { ...plaque, u: 3.4 / 9.3, y: 2.5 };
  const abovePier = { ...sign, x: 3.4, width: 1.6 };
  const [uncovered] = placeHouseNumbers([atPier], [wide], { signs: [{ ...abovePier, awning: false }] });
  expect(uncovered.x).toBeCloseTo(3.4);
  const displaced = placeHouseNumbers([atPier], [wide], { signs: [abovePier] });
  expect(displaced).toHaveLength(2);
  expect(displaced[0].x).toBeGreaterThan(abovePier.x + abovePier.width / 2 + plateSize(false)[0] / 2);
  const withArcade = { ...b, arcades: [{ edge: 0, t0: 0, t1: 1.8, depth: 1 }] };
  expect(placeHouseNumbers([plaque], [withArcade])).toEqual([]);
  const withPassage = { ...b, passage: { opens: [{ 0: [[0, 1.8]] }] } };
  expect(placeHouseNumbers([plaque], [withPassage])).toEqual([]);
});

describe.sequential('offline build-world zapíše deterministický dodatek do správné dlaždice bez duplicit', () => {
  let out;
  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'pl-cisla-'));
    return () => rmSync(out, { recursive: true, force: true });
  });
  const fx = 'tests/fixtures/pipeline';
  const build = (dir, withAddresses) => {
    execFileSync(process.execPath, ['tools/build-world.mjs', `--osm=${fx}/osm.json`, `--out=${out}/${dir}`,
      '--bbox=50.085,14.408,50.089,14.418', ...(withAddresses ? [`--addr=${fx}/osm-addr.json`] : [])]);
    const world = `${out}/${dir}/world`;
    return readdirSync(world).filter(f => f.startsWith('t_')).map(f => readFileSync(`${world}/${f}`));
  };
  preparedTest('dvě sestavení s adresami mají shodné dlaždice a správné domy', 2, function* () {
    const a = build('a', true);
    yield;
    const b = build('b', true);
    yield;
    expect(a).toEqual(b);
    const addressed = a.map(decodeTile).flatMap(tile => (tile.houseNumbers ?? []).map(rec => ({ ...rec, id: tile.buildings[rec.building].id })));
    expect(addressed).toMatchObject([
      { id: 1001, red: '148', blue: '12a', y: 2.15 },
      // #378 doplnilo na obrys další adresu, odlišnou od adresy vchodu.
      { id: 1001, red: '12', blue: '3a', y: 2.15 },
      { id: 1002, red: '231', blue: '', y: 2.15 },
    ]);
  });
  it('bez doplňku zůstanou dlaždice bez adres', () => {
    const old = build('old', false);
    expect(old.flatMap(bytes => decodeTile(bytes).houseNumbers ?? [])).toEqual([]);
  });
});

it('po nahrazení přístřešku čerpací stanice ukazuje index adresy na následující dům', () => {
  const out = mkdtempSync(join(tmpdir(), 'pl-cisla-fuel-'));
  const fx = 'tests/fixtures/pipeline';
  try {
    const osm = JSON.parse(readFileSync(`${fx}/fuel.osm.json`, 'utf8'));
    const roof = osm.elements.find(e => e.id === 205);
    osm.elements.push({
      type: 'way', id: 207, tags: { building: 'yes', 'addr:street': 'Testovací', 'addr:housenumber': '45/6' },
      geometry: roof.geometry.map(({ lat, lon }) => ({ lat, lon: lon + 0.001 })),
    }, {
      type: 'way', id: 208, tags: { highway: 'residential', name: 'Testovací' },
      geometry: [{ lat: 50.087, lon: 14.4244 }, { lat: 50.087, lon: 14.4251 }],
    });
    writeFileSync(join(out, 'osm.json'), JSON.stringify(osm));
    writeFileSync(join(out, 'osm-meta.json'), readFileSync(`${fx}/fuel.osm-meta.json`));
    execFileSync(process.execPath, ['tools/build-world.mjs', `--osm=${out}/osm.json`, `--out=${out}`,
      `--addr=${fx}/osm-addr.json`, `--fuel=${fx}/osm-fuel.json`, '--bbox=50.086,14.42,50.089,14.433']);
    const tile = decodeTile(readFileSync(join(out, 'world/t_0_0.bin')));
    expect(tile.buildings.some(b => b.id === 205)).toBe(false);
    const number = tile.houseNumbers.find(a => a.red === '45' && a.blue === '6');
    expect(tile.buildings[number.building]?.id).toBe(207);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

it('bez --addr čísla nevzniknou ani z adresních tagů už obsažených v základním OSM', () => {
  const out = mkdtempSync(join(tmpdir(), 'pl-cisla-opt-'));
  const fx = 'tests/fixtures/pipeline';
  try {
    const osm = JSON.parse(readFileSync(`${fx}/osm.json`, 'utf8'));
    const addr = JSON.parse(readFileSync(`${fx}/osm-addr.json`, 'utf8'));
    osm.elements.push(addr.elements[0]);
    const file = join(out, 'with-number.json');
    writeFileSync(file, JSON.stringify(osm));
    execFileSync(process.execPath, ['tools/build-world.mjs', `--osm=${file}`, `--out=${out}`,
      `--green=${fx}/osm-green.json`, `--street=${fx}/osm-street.json`, '--bbox=50.085,14.408,50.089,14.418']);
    const world = join(out, 'world'), tiles = readdirSync(world).filter(f => f.startsWith('t_'));
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every(f => !decodeTile(readFileSync(join(world, f))).houseNumbers)).toBe(true);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

it('stahovač používá pevné datum a seřadí i přefiltruje odpověď nezávisle na pořadí', async () => {
  const out = mkdtempSync(join(tmpdir(), 'pl-cisla-fetch-'));
  const fx = JSON.parse(readFileSync('tests/fixtures/pipeline/osm-addr.json', 'utf8'));
  const queries = [];
  const server = createServer((req, res) => {
    queries.push(new URL(req.url, 'http://localhost').searchParams.get('data'));
    const elements = fx.elements.map(e => ({ ...e, tags: { name: 'zahodit', ...e.tags } }));
    res.end(JSON.stringify({ elements: queries.length % 2 ? elements.reverse() : elements }));
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    for (const dir of ['a', 'b']) await promisify(execFile)(process.execPath, [
      'tools/fetch-osm-addr.mjs', `--endpoint=http://127.0.0.1:${server.address().port}/query`, `--out=${out}/${dir}.json`,
    ]);
    const a = readFileSync(join(out, 'a.json'), 'utf8');
    expect(a).toBe(readFileSync(join(out, 'b.json'), 'utf8'));
    expect(JSON.parse(a)).toEqual(fx);
    expect(queries).toHaveLength(2);
    expect(queries[0]).toBe(queries[1]);
    expect(queries[0]).toContain('[date:"2026-12-01T00:00:00Z"]');
  } finally {
    server.close();
    rmSync(out, { recursive: true, force: true });
  }
});
