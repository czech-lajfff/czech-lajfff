// Převod malé syntetické sady PID GTFS do transit.json a výpočet railOff v tools/build-transit.mjs.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toLatLon } from '../../src/geo/proj';
import { encodeTile, tileFile } from '../../src/data/worldCodec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'tools/build-transit.mjs');

type Ll = [number, number];
const local = (x: number, z: number) => toLatLon(x, z);
const csv = (dir: string, name: string, rows: (string | number)[][]) =>
  writeFileSync(path.join(dir, name), rows.map((row) => row.join(',')).join('\n') + '\n');
const pt = (x: number, z: number): string[] => {
  const [lat, lon] = local(x, z);
  return [lat.toFixed(7), lon.toFixed(7)];
};

function makeFeed(dir: string): void {
  mkdirSync(dir, { recursive: true });
  csv(dir, 'feed_info.txt', [
    ['feed_publisher_name', 'feed_publisher_url', 'feed_lang', 'feed_start_date', 'feed_end_date', 'feed_version'],
    ['Test', 'https://example.org', 'cs', '20260101', '20261231', 'synthetic-1'],
  ]);
  csv(dir, 'calendar.txt', [
    ['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'],
    ['WD', 1, 1, 1, 1, 1, 0, 0, '20260101', '20261231'],
    ['SAT', 0, 0, 0, 0, 0, 1, 1, '20260101', '20261231'],
  ]);
  csv(dir, 'calendar_dates.txt', [
    ['service_id', 'date', 'exception_type'],
    ['SAT', '20260107', 1],
    ['WD', '20260107', 2],
    ['SAT', '20260108', 1],
  ]);
  csv(dir, 'routes.txt', [
    ['route_id', 'agency_id', 'route_short_name', 'route_long_name', 'route_type', 'route_color', 'route_text_color', 'is_night'],
    ['L1007', 'T', 'S7', 'Syntetický vlak', 2, '', '', 0],
    ['L17', 'T', '17', 'Syntetická tramvaj', 0, '123abc', '', 0],
  ]);
  csv(dir, 'stops.txt', [
    ['stop_id', 'stop_name', 'stop_lat', 'stop_lon', 'location_type', 'parent_station'],
    ['T1', 'Západ', ...pt(0, 0), 0, ''],
    ['T2', 'Most', ...pt(100, 0), 0, ''],
    ['T3', 'Východ', ...pt(200, 0), 0, ''],
    ['R1', 'Nádraží Západ', ...pt(0, 800), 0, ''],
    ['R2', 'Nádraží Střed', ...pt(100, 800), 0, ''],
    ['R3', 'Nádraží Východ', ...pt(200, 800), 0, ''],
  ]);
  csv(dir, 'shapes.txt', [
    ['shape_id', 'shape_pt_lat', 'shape_pt_lon', 'shape_pt_sequence'],
    ['SH17A', ...pt(-20, 0), 1],
    ['SH17A', ...pt(220, 0), 2],
    ['SH17B', ...pt(220, 0), 1],
    ['SH17B', ...pt(-20, 0), 2],
    ['SH7A', ...pt(-20, 800), 1],
    ['SH7A', ...pt(220, 800), 2],
  ]);
  csv(dir, 'trips.txt', [
    ['route_id', 'service_id', 'trip_id', 'trip_headsign', 'direction_id', 'shape_id'],
    ['L17', 'WD', 'T17A0', 'Východ', 0, 'SH17A'],
    ['L17', 'WD', 'T17B0', 'Východ', 0, 'SH17A'],
    ['L17', 'SAT', 'T17C0', 'Západ', 1, 'SH17B'],
    ['L1007', 'WD', 'TS7A0', 'Východ', 0, 'SH7A'],
    ['L1007', 'WD', 'TS7B0', 'Východ', 0, 'SH7A'],
  ]);
  csv(dir, 'stop_times.txt', [
    ['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence', 'pickup_type', 'drop_off_type'],
    ['T17A0', '08:00:00', '08:00:00', 'T1', 1, 0, 0],
    ['T17A0', '08:02:00', '08:02:00', 'T2', 2, 0, 0],
    ['T17A0', '08:04:00', '08:04:00', 'T3', 3, 0, 0],
    ['T17B0', '08:10:00', '08:10:00', 'T1', 1, 0, 0],
    ['T17B0', '08:12:00', '08:12:00', 'T2', 2, 0, 0],
    ['T17B0', '08:14:00', '08:14:00', 'T3', 3, 0, 0],
    ['T17C0', '09:00:00', '09:00:00', 'T3', 1, 0, 0],
    ['T17C0', '09:02:00', '09:02:00', 'T2', 2, 0, 0],
    ['T17C0', '09:04:00', '09:04:00', 'T1', 3, 0, 0],
    ['TS7A0', '10:00:00', '10:00:00', 'R1', 1, 0, 0],
    ['TS7A0', '10:02:00', '10:02:00', 'R2', 2, 0, 0],
    ['TS7A0', '10:04:00', '10:04:00', 'R3', 3, 0, 0],
    ['TS7B0', '10:30:00', '10:30:00', 'R1', 1, 0, 0],
    ['TS7B0', '10:32:00', '10:32:00', 'R2', 2, 0, 0],
    ['TS7B0', '10:34:00', '10:34:00', 'R3', 3, 0, 0],
  ]);
}

function makeWorld(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const bytes = encodeTile({
    tx: 0, tz: 2, buildings: [], roads: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [],
    rails: [
      { id: 10, t: 'rail', p: [-20, 802, 220, 802] },
      { id: 11, t: 'rail', p: [-20, 798, 220, 798] },
    ],
  });
  writeFileSync(path.join(dir, tileFile(0, 2)), bytes);
  writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ list: [[0, 2, bytes.length, 0]] }));
}

function buildTransit(gtfs: string, out: string, extra: string[] = []) {
  const result = spawnSync(process.execPath, [
    SCRIPT, `--gtfs=${gtfs}`, `--out=${out}`,
    `--ferries=${path.join(gtfs, '__missing_ferries.json')}`,
    `--ferry-piers=${path.join(gtfs, '__missing_piers.json')}`,
    ...extra,
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 });
  return result;
}

describe('build-transit nad syntetickým GTFS', () => {
  const dirs: string[] = [];
  let fx = '', world = '', outDefault = '', outDate = '', outEmpty = '', outEmptyDate = '', fxEmpty = '';

  beforeAll(() => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'pl-gtfs-'));
    dirs.push(tmp);
    fx = path.join(tmp, 'gtfs');
    fxEmpty = path.join(tmp, 'empty-gtfs');
    world = path.join(tmp, 'world');
    outDefault = path.join(tmp, 'out-default');
    outDate = path.join(tmp, 'out-date');
    outEmpty = path.join(tmp, 'out-empty');
    outEmptyDate = path.join(tmp, 'out-empty-date');
    makeFeed(fx);
    mkdirSync(fxEmpty, { recursive: true });
    makeWorld(world);
    for (const [gtfs, out, extra] of [
      [fx, outDefault, [`--world=${world}`]],
      [fx, outDate, [`--world=${world}`, '--date=20260108']],
      [fxEmpty, outEmpty, [`--world=${world}`, '--date=20260107']],
    ] as [string, string, string[]][]) {
      const result = buildTransit(gtfs, out, extra);
      if (result.status !== 0) throw new Error(`build-transit selhal (${result.status}): ${result.stderr || result.stdout}`);
    }
  }, 120_000);

  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  const readJson = (out: string, file: string) => JSON.parse(readFileSync(path.join(out, file), 'utf8'));

  it('výchozí středa z feed_info s výjimkou: serviceDate, tvar transit.json a prázdná OSM část', () => {
    const transit = readJson(outDefault, 'transit.json');
    expect(transit.serviceDate).toBe('20260107');
    expect(transit.feedVersion).toBe('synthetic-1');
    expect(transit.routes.map((r: { short: string }) => r.short)).toEqual(['17']);
    const route = transit.routes[0];
    expect(route).toMatchObject({ id: 'L17', short: '17', long: 'Syntetická tramvaj', mode: 'tram', color: '#123ABC', textColor: '#FFFFFF' });
    expect(route.night).toBeUndefined();
    expect(route.variants).toHaveLength(1);
    const variant = route.variants[0];
    expect(variant).toMatchObject({ dir: 1, headsign: 'Západ', length: 240, headwaySec: 600, runSec: 240 });
    expect(variant.shape).toHaveLength(4);
    expect(variant.shape[0]).toBeCloseTo(220, 1);
    expect(variant.shape[2]).toBeCloseTo(-20, 1);
    expect(variant.span).toEqual([32400, 32400]);
    expect(variant.deps).toBeUndefined();
    expect(variant.stops.map((s: { id: string }) => s.id)).toEqual(['T3', 'T2', 'T1']);
    expect(variant.stops.map((s: { name: string }) => s.name)).toEqual(['Východ', 'Most', 'Západ']);
    expect(variant.stops.map((s: { s: number }) => s.s)).toEqual([20, 120, 220]);
    expect(variant.stops.map((s: { t: number }) => s.t)).toEqual([0, 120, 240]);
    expect(transit.metroStations).toEqual([]);
    expect(transit.railStations).toEqual([]);

    expect(readJson(outDefault, 'transit-osm.json')).toEqual({
      serviceDate: '20260107', feedVersion: 'synthetic-1', rail: [], metro: [], ferries: [],
    });
    expect(readJson(outDefault, 'transit-ferries.json')).toEqual({
      serviceDate: '20260107', feedVersion: 'synthetic-1', routes: [],
    });
  });

  it('výjimka 8. 1. přidá SAT vedle WD: obě linky, seřazené varianty, zastávky a tabule vlaků', () => {
    const transit = readJson(outDate, 'transit.json');
    expect(transit.serviceDate).toBe('20260108');
    expect(transit.routes.map((r: { short: string }) => r.short)).toEqual(['17', 'S7']);
    const tram = transit.routes[0];
    expect(tram.mode).toBe('tram');
    expect(tram.variants.map((v: { dir: number }) => v.dir)).toEqual([0, 1]);
    expect(tram.variants[0].headsign).toBe('Východ');
    expect(tram.variants[0].stops.map((s: { id: string }) => s.id)).toEqual(['T1', 'T2', 'T3']);
    expect(tram.variants[0].span).toEqual([28800, 29400]);
    expect(tram.variants[0].headwaySec).toBe(600);
    expect(tram.variants[1].stops.map((s: { id: string }) => s.id)).toEqual(['T3', 'T2', 'T1']);
    expect(tram.variants[1].span).toEqual([32400, 32400]);
    expect(tram.variants[1].headwaySec).toBe(600);

    const rail = transit.routes[1];
    expect(rail).toMatchObject({ id: 'L1007', short: 'S7', mode: 'rail', color: '#251E62', textColor: '#FFFFFF' });
    expect(rail.variants).toHaveLength(1);
    const rv = rail.variants[0];
    expect(rv).toMatchObject({ dir: 0, headsign: 'Východ', length: 240, headwaySec: 1800, runSec: 240 });
    expect(rv.span).toEqual([36000, 37800]);
    expect(rv.deps).toEqual([36000, 37800]);
    expect(rv.stops.map((s: { id: string }) => s.id)).toEqual(['R1', 'R2', 'R3']);
    expect(rv.stops.map((s: { t: number }) => s.t)).toEqual([0, 120, 240]);
    expect(rv.stops.map((s: { s: number }) => s.s)).toEqual([20, 120, 220]);
    expect(rv.railOff).toBeUndefined(); // licence: posun koleje patří do transit-osm.json

    expect(transit.railStations).toEqual([
      {
        id: 'R2', name: 'Nádraží Střed', x: 100, z: 800, lines: ['S7'],
        departures: [[36120, 'S7', 'Východ', 0, ''], [37920, 'S7', 'Východ', 0, '']],
      },
      {
        id: 'R1', name: 'Nádraží Západ', x: 0, z: 800, lines: ['S7'],
        departures: [[36000, 'S7', 'Východ', 0, ''], [37800, 'S7', 'Východ', 0, '']],
      },
    ]);
    expect(transit.metroStations).toEqual([]);
  });

  it('railOff z OSM kolejí: pravá kolej (+2 m) po celé trase vlakové varianty', () => {
    const osm = readJson(outDate, 'transit-osm.json');
    expect(osm.serviceDate).toBe('20260108');
    expect(osm.feedVersion).toBe('synthetic-1');
    expect(osm.rail).toHaveLength(1);
    const rail = osm.rail[0];
    expect(rail).toMatchObject({ id: 'L1007', dir: 0 });
    expect(rail.tunnels).toBeUndefined();
    expect(Array.isArray(rail.railOff)).toBe(true);
    expect(rail.railOff).toEqual([0, 2, 240, 2]);
    expect(osm.metro).toEqual([]);
    expect(osm.ferries).toEqual([]);
  });

  it('prázdné GTFS s datem: prázdné výstupy, prázdné seznamy a varování o neaktivních službách', () => {
    const result = buildTransit(fxEmpty, outEmpty, [`--world=${world}`, '--date=20260107']);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('no active services');
    expect(readJson(outEmpty, 'transit.json')).toEqual({
      serviceDate: '20260107', feedVersion: '', routes: [], metroStations: [], railStations: [],
    });
    expect(readJson(outEmpty, 'transit-osm.json')).toEqual({
      serviceDate: '20260107', feedVersion: '', rail: [], metro: [], ferries: [],
    });
    expect(readJson(outEmpty, 'transit-ferries.json')).toEqual({
      serviceDate: '20260107', feedVersion: '', routes: [],
    });
  });

  it('prázdné GTFS bez data a feed_info: skončí chybou s návodem na --date a nic nezapíše', () => {
    const result = buildTransit(fxEmpty, outEmptyDate);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Cannot derive service date from the feed, use --date=YYYYMMDD');
    expect(() => readdirSync(outEmptyDate)).toThrow(/ENOENT/);
  });
});
