// Čtečka výřezu OSM PBF: vlastní malý soubor se známým obsahem, výběr prvků jako Overpass `out geom`.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lineHits, readPbf } from '../../tools/lib/osmPbf.mjs';
import { SETS, select, selectFuel, withGround } from '../../tools/osm-from-pbf.mjs';

const varint = (n) => { const out = []; while (n >= 128) { out.push(n % 128 | 128); n = Math.floor(n / 128); } return Buffer.from([...out, n]); };
const zz = (n) => varint(n < 0 ? -n * 2 - 1 : n * 2);
const num = (field, n) => Buffer.concat([varint(field * 8), varint(n)]);
const msg = (field, ...parts) => { const b = Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p) : p))); return Buffer.concat([varint(field * 8 + 2), varint(b.length), b]); };
const delta = (list) => list.map((v, i) => zz(v - (i ? list[i - 1] : 0)));
const blob = (type, data) => {
  const body = Buffer.concat([num(2, data.length), msg(3, deflateSync(data))]), head = Buffer.concat([msg(1, type), num(3, body.length)]);
  const size = Buffer.alloc(4); size.writeUInt32BE(head.length);
  return Buffer.concat([size, head, body]);
};
const strings = ['', 'building', 'yes', 'roof', 'amenity', 'fuel', 'landuse', 'forest', 'outer', 'natural', 'tree'];
const s = (v) => strings.indexOf(v);
// uzly: 0–3 čtverec budovy, 4–5 dlouhá čára přes výřez, 6 strom, 7 stanice s id nad 2^32
const nodes = [[1, 500000000, 144000000], [2, 500000000, 144001000], [3, 500001000, 144001000], [4, 500001000, 144000000],
  [5, 499000000, 144000500], [6, 501000000, 144000500], [7, 500000500, 144000500], [14264925828, 500000512, 144000487]];
const tagged = { 7: ['natural', 'tree'], 14264925828: ['amenity', 'fuel'] };
const wayMsg = (id, tag, refs) => msg(3, num(1, id), msg(2, varint(s(tag[0]))), msg(3, varint(s(tag[1]))), msg(8, ...delta(refs)));
const block = Buffer.concat([
  msg(1, ...strings.map((t) => msg(1, t))),
  msg(2, msg(2, msg(1, ...delta(nodes.map((n) => n[0]))), msg(8, ...delta(nodes.map((n) => n[1]))), msg(9, ...delta(nodes.map((n) => n[2]))),
    msg(10, ...nodes.flatMap(([id]) => [...(tagged[id] ?? []).map((t) => varint(s(t))), varint(0)])))),
  msg(2, wayMsg(10, ['building', 'roof'], [1, 2, 3, 4, 1]), wayMsg(11, ['landuse', 'forest'], [5, 6]), wayMsg(12, ['building', 'yes'], [5, 999])),
  msg(2, msg(4, num(1, 20), msg(2, varint(s('landuse'))), msg(3, varint(s('forest'))), msg(8, varint(s('outer')), varint(s('outer'))), msg(9, ...delta([10, 777])), msg(10, varint(1), varint(1)))),
]);
const BOX = [49.99, 14.39, 50.01, 14.41];

describe('výřez OSM PBF', () => {
  let dir, pbf;
  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'pbf-'));
    writeFileSync(path.join(dir, 'a.osm.pbf'), Buffer.concat([
      blob('OSMHeader', Buffer.concat([msg(4, 'OsmSchema-V0.6'), msg(4, 'DenseNodes'), msg(16, 'test'), num(32, 1796158693)])), blob('OSMData', block)]));
    pbf = await readPbf(path.join(dir, 'a.osm.pbf'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('přečte čas, počty, velká id a přesné souřadnice', () => {
    expect(pbf.timestamp).toBe(new Date(1796158693000).toISOString());
    expect(pbf.counts).toEqual({ nodes: 8, ways: 3, relations: 1 });
    expect([...pbf.taggedNodes()]).toEqual([
      { type: 'node', id: 7, lat: 50.00005, lon: 14.40005, tags: { natural: 'tree' } },
      { type: 'node', id: 14264925828, lat: 50.0000512, lon: 14.4000487, tags: { amenity: 'fuel' } }]);
  });

  it('vybere uzly, relace a cesty včetně čáry bez bodu uvnitř výřezu', () => {
    const list = select(pbf, SETS.osm, BOX);
    expect(list.map((e) => e.type + e.id)).toEqual(['node7', 'node14264925828', 'relation20', 'way10', 'way11']);
    expect(list[3]).toMatchObject({ nodes: [1, 2, 3, 4, 1], geometry: { length: 5 }, tags: { building: 'roof' } });
    expect(list[2].members).toHaveLength(1); // člen 777 ve výřezu není
  });

  it('povrchy přidá jen na přání', () => {
    const parking = { amenity: 'parking' };
    expect(SETS.osm.way(parking)).toBeFalsy();
    expect(withGround(SETS.osm).way(parking)).toBe('parking');
    expect(withGround(SETS.osm).way({ building: 'yes' })).toBeTruthy();
  });

  it('u stanice vezme i střechu do 100 m', () => expect(selectFuel(pbf, BOX).map((e) => e.type + e.id)).toEqual(['node14264925828', 'way10']));

  it('nepodporovaný soubor odmítne', async () => {
    const file = path.join(dir, 'b.osm.pbf');
    writeFileSync(file, blob('OSMHeader', msg(4, 'HistoricalInformation')));
    await expect(readPbf(file)).rejects.toThrow(/HistoricalInformation/);
  });

  it('průchod výřezem', () => {
    const p = (lat, lon) => ({ lat, lon });
    expect(lineHits([p(0, 0), p(2, 2)], [0.5, 0.5, 1.5, 1.5])).toBe(true);
    expect(lineHits([p(0, 0), p(2, 0)], [0.5, 0.5, 1.5, 1.5])).toBe(false);
  });
});
