// Sdílené řazení a zápis výstupů MHD (tools/lib/transit-files.mjs).
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { compareText, compareRoute, compareDeparture, entranceName, osmEntrances, ferryGeometry, ferrySchedule, writeTransitFiles } from '../../tools/lib/transit-files.mjs';

describe('transit-files: řazení a převody', () => {
  it('compareText řadí podle UTF-8 bajtů a je tranzitivní komparátor', () => {
    expect(compareText('Praha', 'Praha')).toBe(0);
    expect(compareText('B', 'a')).toBeLessThan(0);
    expect(compareText('2010', 'S7')).toBeLessThan(0);
    expect(compareText('Ábel', 'Čapí')).toBeLessThan(0);
    expect(compareText('Ábel', 'Z')).toBeGreaterThan(0);
    const names = ['Žižkov', 'Beroun', 'Ábel', 'Čapí'];
    expect([...names].sort(compareText)).toEqual(['Beroun', 'Ábel', 'Čapí', 'Žižkov']);
  });

  it('compareRoute řadí nejprve podle druhu MHD a pak podle čísla linky', () => {
    const routes = [
      { id: 'bus', mode: 'bus', short: '100' },
      { id: 'tram9', mode: 'tram', short: '9' },
      { id: 'metro', mode: 'metro', short: 'A' },
      { id: 'tram22', mode: 'tram', short: '22' },
      { id: 'rail', mode: 'rail', short: 'S7' },
      { id: 'ferry', mode: 'ferry', short: 'P5' },
      { id: 'trolley', mode: 'trolleybus', short: '58' },
      { id: 'funicular', mode: 'funicular', short: 'LD' },
    ];
    expect([...routes].sort(compareRoute).map((r) => r.id))
      .toEqual(['metro', 'tram22', 'tram9', 'funicular', 'ferry', 'trolley', 'bus', 'rail']);
  });

  it('compareDeparture řadí podle času, linky a cíle', () => {
    const departures = [
      [36600, 'S7', 'Beroun', 0, '1'],
      [36000, 'S7', 'Beroun', 0, '1'],
      [36000, 'R9', 'Kladno', 1, '2'],
      [36000, 'S7', 'Beroun', 1, '1'],
      [36000, 'S7', 'Aš', 0, '1'],
    ];
    expect([...departures].sort(compareDeparture)).toEqual([
      [36000, 'R9', 'Kladno', 1, '2'],
      [36000, 'S7', 'Aš', 0, '1'],
      [36000, 'S7', 'Beroun', 0, '1'],
      [36000, 'S7', 'Beroun', 1, '1'],
      [36600, 'S7', 'Beroun', 0, '1'],
    ]);
    expect(compareDeparture([36000, 'S7', 'Beroun', 0, '1'], [36000, 'S7', 'Beroun', 1, '2'])).toBe(0);
  });

  it('osmEntrances přiřadí vstupy k nejbližší stanici do 350 m a zaokrouhlí je', () => {
    const stations = [{ id: 'A', x: 0, z: 0 }, { id: 'B', x: 100, z: 0 }];
    const nodes = [
      { x: 1.26, z: -2.34, name: '' },
      { x: 50, z: 0, name: 'Tie' },
      { x: 99.96, z: -0.06, name: 'B strana' },
      { x: 1000, z: 1000, name: 'Daleko' },
    ];
    const groups = osmEntrances(stations, nodes);
    expect([...groups.keys()]).toEqual(['A', 'B']);
    expect(groups.get('A')).toEqual([{ x: 1.3, z: -2.3 }, { x: 50, z: 0, name: 'Tie' }]);
    expect(groups.get('B')).toEqual([{ x: 100, z: -0.1, name: 'B strana' }]);

    const edge = osmEntrances([{ id: 'X', x: 0, z: 0 }], [{ x: 350, z: 0 }, { x: 0, z: 0.04 }]);
    expect(edge.get('X')).toEqual([{ x: 0, z: 0 }]);
    expect(osmEntrances(stations, []).size).toBe(0);
    expect(osmEntrances([], nodes).size).toBe(0);
  });

  it('vstupy metra nejmenují obchodní řetězec, ani ve vydaných datech', () => {
    expect(entranceName('(Lidl)')).toEqual({});
    expect(entranceName('')).toEqual({});
    for (const name of ['E6', '(Obchodní centrum)', '(Albertov)']) expect(entranceName(name)).toEqual({ name });
    for (const file of ['transit.json', 'transit-osm.json']) {
      const doc = JSON.parse(readFileSync(join('public/data', file), 'utf8'));
      const names = [...(doc.metroStations ?? []), ...(doc.metro ?? [])].flatMap((s) => s.entrances.map((e: { name?: string }) => e.name)).filter(Boolean);
      expect(names.filter((n) => !entranceName(n).name), file).toEqual([]);
    }
  });

  it('ferryGeometry a ferrySchedule oddělí jen pole patřící do společných souborů', () => {
    const route = {
      id: 'P5',
      pierNames: ['Levý břeh', 'Pravý břeh'],
      variants: [{
        dir: 0,
        headsign: 'Pravý břeh',
        shape: [0, 0, 10, 0],
        length: 10,
        runSec: 60,
        stops: [
          { id: 's1', name: 'Levý břeh', s: 0, x: 1, z: 2, t: 0 },
          { id: 's2', name: 'Pravý břeh', s: 10, x: 3, z: 4, t: 12 },
        ],
      }],
    };
    const geometry = ferryGeometry(route);
    expect(geometry).toEqual({
      id: 'P5',
      variants: [{
        dir: 0,
        shape: [0, 0, 10, 0],
        length: 10,
        runSec: 60,
        stops: [{ s: 0, x: 1, z: 2, t: 0 }, { s: 10, x: 3, z: 4, t: 12 }],
      }],
    });
    expect(geometry.variants[0]).not.toHaveProperty('headsign');
    expect(geometry).not.toHaveProperty('pierNames');

    const hours = { weekday: [28800, 64800] as [number, number], weekend: [32400, 64800] as [number, number] };
    const season = { from: '04-01', to: '10-31' };
    expect(ferrySchedule('P5', season, hours, { synthetic: true, pierNames: ['A', 'B'] })).toEqual({
      id: 'P5', season, hours, synthetic: true, pierNames: ['A', 'B'],
    });
    const plain = ferrySchedule('P6', null, hours, {});
    expect(plain).toEqual({ id: 'P6', hours });
    expect('season' in plain).toBe(false);
  });
});

describe('transit-files: zápis souborů', () => {
  it('seřadí linky, stanice, koleje i odjezdy a zapíše tři. soubory se shodnou hlavičkou', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pl-transit-files-'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const data = {
        serviceDate: '20261202',
        feedVersion: 'test-1',
        routes: [
          { id: 'bus', mode: 'bus', short: '100' },
          { id: 'tram9', mode: 'tram', short: '9' },
          { id: 'metro', mode: 'metro', short: 'A' },
          { id: 'tram22', mode: 'tram', short: '22' },
        ],
        metroStations: [
          { id: 'S3', name: 'Žižkov', x: 0, z: 0, lines: [], entrances: [], order: {} },
          { id: 'S1', name: 'Ábel', x: 0, z: 0, lines: [], entrances: [], order: {} },
          { id: 'S2', name: 'Čapí', x: 0, z: 0, lines: [], entrances: [], order: {} },
        ],
        railStations: [
          {
            id: 'R2', name: 'Čapí', x: 0, z: 0, lines: ['S7', 'R9', 'S10'],
            departures: [
              [36600, 'S7', 'Beroun', 0, '1'],
              [36000, 'S7', 'Beroun', 0, '1'],
              [36000, 'R9', 'Kladno', 1, '2'],
              [36000, 'S7', 'Beroun', 1, '1'],
              [36000, 'S7', 'Aš', 0, '1'],
            ],
          },
          { id: 'R1', name: 'Ábel', x: 0, z: 0, lines: ['B', 'A'], departures: [] },
          { id: 'R3', name: 'Nádraží B', x: 0, z: 0, lines: [], departures: [] },
        ],
      };
      const osm = {
        serviceDate: 'ignored',
        rail: [{ id: 'R2', dir: 0 }, { id: 'R1', dir: 1 }, { id: 'R1', dir: 0 }],
        metro: [{ id: 'M2' }, { id: 'M1' }],
        ferries: [{ id: 'F2' }, { id: 'F1' }],
      };
      const ferries = [{ id: 'P9' }, { id: 'P5' }];
      writeTransitFiles(dir, data, osm, ferries);
      expect(log).toHaveBeenCalledTimes(3);

      const transit = JSON.parse(readFileSync(join(dir, 'transit.json'), 'utf8'));
      expect(transit.serviceDate).toBe('20261202');
      expect(transit.routes.map((r: { id: string }) => r.id)).toEqual(['metro', 'tram22', 'tram9', 'bus']);
      expect(transit.metroStations.map((s: { name: string }) => s.name)).toEqual(['Ábel', 'Čapí', 'Žižkov']);
      expect(transit.railStations.map((s: { name: string }) => s.name)).toEqual(['Nádraží B', 'Ábel', 'Čapí']);
      const rail = transit.railStations.find((s: { id: string }) => s.id === 'R2');
      expect(rail.lines).toEqual(['R9', 'S10', 'S7']);
      expect(rail.departures).toEqual([
        [36000, 'R9', 'Kladno', 1, '2'],
        [36000, 'S7', 'Aš', 0, '1'],
        [36000, 'S7', 'Beroun', 0, '1'],
        [36000, 'S7', 'Beroun', 1, '1'],
        [36600, 'S7', 'Beroun', 0, '1'],
      ]);

      const osmOut = JSON.parse(readFileSync(join(dir, 'transit-osm.json'), 'utf8'));
      expect(osmOut.serviceDate).toBe('20261202');
      expect(osmOut.feedVersion).toBe('test-1');
      expect(osmOut.rail.map((r: { id: string; dir: number }) => [r.id, r.dir])).toEqual([['R1', 0], ['R1', 1], ['R2', 0]]);
      expect(osmOut.metro.map((m: { id: string }) => m.id)).toEqual(['M1', 'M2']);
      expect(osmOut.ferries.map((f: { id: string }) => f.id)).toEqual(['F1', 'F2']);

      const ferryOut = JSON.parse(readFileSync(join(dir, 'transit-ferries.json'), 'utf8'));
      expect(ferryOut.serviceDate).toBe('20261202');
      expect(ferryOut.feedVersion).toBe('test-1');
      expect(ferryOut.routes.map((r: { id: string }) => r.id)).toEqual(['P5', 'P9']);
    } finally {
      log.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('bez železničních stanic je nevytváří a výstup je deterministický', () => {
    const a = mkdtempSync(join(tmpdir(), 'pl-transit-a-'));
    const b = mkdtempSync(join(tmpdir(), 'pl-transit-b-'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const makeData = () => ({ serviceDate: '20261202', feedVersion: 'test-1', routes: [], metroStations: [] });
    const makeOsm = () => ({ rail: [], metro: [], ferries: [] });
    try {
      writeTransitFiles(a, makeData(), makeOsm(), []);
      writeTransitFiles(b, makeData(), makeOsm(), []);
      for (const file of ['transit.json', 'transit-osm.json', 'transit-ferries.json']) {
        const first = readFileSync(join(a, file));
        expect(first.equals(readFileSync(join(b, file))), file).toBe(true);
      }
      const transit = JSON.parse(readFileSync(join(a, 'transit.json'), 'utf8'));
      expect(transit.railStations).toBeUndefined();
    } finally {
      log.mockRestore();
      rmSync(a, { recursive: true, force: true });
      rmSync(b, { recursive: true, force: true });
    }
  });
});
