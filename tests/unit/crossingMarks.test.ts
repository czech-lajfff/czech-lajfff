// Značení přechodů a obrubníky z OSM v silničním grafu (tools/build-roads.mjs, tools/lib/roadTags.mjs).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NODE, ROAD_CLASSES, WAY, type RoadGraphData } from '../../src/data/roadCodec.mjs';
import { toLatLon } from '../../src/geo/proj';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { unmarkedCrossing } from '../../tools/lib/roadTags.mjs';

describe('značení přechodů z OSM', () => {
  let root = '', g: RoadGraphData;
  const at = (x: number, z: number) => { const [lat, lon] = toLatLon(x, z); return { lat, lon }; };
  const flags = (x: number, z: number) => {
    for (let n = 0; n < g.nodes.x.length; n++) if (Math.hypot(g.nodes.x[n] - x, g.nodes.z[n] - z) < 0.3) return g.nodes.flags[n];
    return -1;
  };
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'pl-crossing-marks-'));
    // ulice podél osy x, přechody napříč: 20 cesta bez značení, 40 cesta se zebrou přes uzel „unmarked“, 60 a 80 cesta bez údaje o značení, rozhoduje uzel
    const across = (id: number, x: number, tags: object) => ({ type: 'way', id, tags: { highway: 'footway', footway: 'crossing', ...tags }, geometry: [at(x, -6), at(x, 0), at(x, 6)] });
    const elements = [
      { type: 'way', id: 1, tags: { highway: 'residential' }, geometry: [0, 20, 40, 60, 80, 100].map((x) => at(x, 0)) },
      across(2, 20, { crossing: 'uncontrolled', 'crossing:markings': 'no' }),
      across(3, 40, { 'crossing:markings': 'zebra' }),
      across(4, 60, {}), across(5, 80, {}),
      { type: 'node', id: 11, tags: { highway: 'crossing', crossing: 'zebra' }, ...at(20, 0) },
      { type: 'node', id: 12, tags: { highway: 'crossing', crossing: 'unmarked' }, ...at(40, 0) },
      { type: 'node', id: 13, tags: { highway: 'crossing', crossing: 'unmarked' }, ...at(60, 0) },
      { type: 'node', id: 14, tags: { highway: 'crossing' }, ...at(80, 0) },
    ];
    writeFileSync(join(root, 'osm.json'), JSON.stringify({ elements }));
    writeFileSync(join(root, 'osm-kerbs.json'), JSON.stringify({ elements: [{ type: 'node', id: 21, tags: { kerb: 'lowered' }, ...at(20, -6) }] }));
    execFileSync(process.execPath, ['tools/build-roads.mjs', `--osm=${join(root, 'osm.json')}`, `--out=${root}`]);
    g = readRoads(join(root, 'roads.bin'));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('značka na cestě přechodu má přednost před uzlem, bez údaje zůstane přechod značený', () => {
    const marks = [20, 40, 60, 80].map((x) => flags(x, 0));
    expect(marks.every((f) => f > 0 && f & NODE.CROSSING)).toBe(true);
    expect(marks.map((f) => !!(f & NODE.UNMARKED))).toEqual([true, false, true, false]);
  });
  it('cesta přechodu bez značení nese příznak pro kreslení', () => {
    const ways = [2, 3, 4, 5].map((id) => g.ways.id.indexOf(id));
    expect(ways.map((i) => ROAD_CLASSES[g.ways.cls[i]])).toEqual(['crossing', 'crossing', 'crossing', 'crossing']);
    expect(ways.map((i) => !!(g.ways.flags[i] & WAY.UNMARKED))).toEqual([true, false, true, false]);
  });
  it('obrubník z vlastního souboru se připojí k uzlu na konci přechodu', () => {
    expect(flags(20, -6) & NODE.KERB).toBeTruthy();
    expect(flags(20, 6)).toBe(0);
  });
  it('crossing:markings rozhoduje před crossing', () => {
    expect(unmarkedCrossing({ crossing: 'unmarked', 'crossing:markings': 'zebra' })).toBe(false);
    expect(unmarkedCrossing({ crossing: 'traffic_signals' })).toBe(false);
    expect(unmarkedCrossing({})).toBeNull();
  });
});
