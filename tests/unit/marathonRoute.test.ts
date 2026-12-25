import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { unpackRoadsSync } from '../../src/data/roadPack.mjs';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { readRoads } from '../../tools/lib/road-files.mjs';
import route from '../../src/data/marathonRoute.json';

const roadsBytes = unpackRoadsSync(readFileSync('public/data/roads.bin')); // otisk platí pro rozbalený graf
const graph = new RoadGraph(readRoads());
const base = decodeBase(readFileSync('public/data/world/base.bin'));
const points = route.samples.map(([edge, sDm]) => graph.pointAt(edge, sDm / 10));
const names = route.samples.map(([edge]) => graph.nameOf(edge)?.toLocaleLowerCase('cs') ?? '');

it('vzorky maratonu leží na skutečných hranách silničního grafu a délka je blízko 42,195 km', () => {
  expect(createHash('sha256').update(roadsBytes).digest('hex')).toBe(route.graphSha256);
  expect(points.length).toBeGreaterThan(5000);
  let length = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i], [edge] = route.samples[i];
    const near = graph.nearest(p.x, p.z, 'foot', 3);
    expect(near?.dist ?? Infinity, `vzorek ${i} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`).toBeLessThan(0.1);
    if (i) length += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z);
    const wet = base.water.some((area) => pointInRing(p.x, p.z, area.p) && !(area.holes ?? []).some((h) => pointInRing(p.x, p.z, h)));
    if (wet) expect(graph.d.edges.flags[edge] & EDGE.BRIDGE, `vzorek ${i} nad vodou musí ležet na mostě`).not.toBe(0);
  }
  expect(Math.abs(length - route.graphDistanceM)).toBeLessThan(1);
  expect(Math.abs(length / 1000 - route.officialDistanceKm)).toBeLessThan(0.5);
  expect(route.maxSampleGapM).toBeLessThan(40);
});

it('vede v pořadí ulicemi z veřejného seznamu uzavírek, severní částí dvakrát', () => {
  const north = [
    'mánesův most', 'kosárkovo nábřeží', 'nábřeží edvarda beneše', 'nábřeží kapitána jaroše', 'bubenské nábřeží',
    'komunardů', 'jateční', 'jankovcova', 'libeňský most', 'štorchova', 'voctářova', 'rohanské nábřeží',
    'nábřeží ludvíka svobody', 'dvořákovo nábřeží', 'pařížská', 'staroměstské náměstí',
  ];
  const ordered = [
    'staroměstské náměstí', 'pařížská', 'čechův most', 'nábřeží edvarda beneše', 'klárov', 'valdštejnská', 'tomášská',
    'malostranské náměstí', 'mostecká', 'karlův most', 'křižovnická', ...north,
    'celetná', 'na příkopě', '28. října', 'národní', 'masarykovo nábřeží', 'jiráskův most', 'zborovská', 'lidická',
    'palackého most', 'rašínovo nábřeží', 'svobodova', 'na slupi', 'sekaninova', 'jaromírova', 'rašínovo nábřeží',
    'podolské nábřeží', 'rašínovo nábřeží', 'palackého most', 'svornosti', 'strakonická', 'hořejší nábřeží',
    'janáčkovo nábřeží', 'most legií', 'smetanovo nábřeží', 'křižovnická', ...north,
  ];
  let cursor = 0;
  for (const street of ordered) {
    const found = names.findIndex((name, i) => i >= cursor && name === street);
    expect(found, `v trase chybí nebo je ve špatném pořadí ${street}`).toBeGreaterThanOrEqual(cursor);
    cursor = found + 1;
  }
});

it('trasa má původ v OpenStreetMap a nevydává se za oficiální', () => {
  expect(route.source).toContain('OpenStreetMap (ODbL)');
  expect(route.source).toContain('není to oficiální trať');
  expect(JSON.stringify({ ...route, samples: [] })).not.toMatch(/GPX|mapy\.com|Oficiální trasa/i);
});
