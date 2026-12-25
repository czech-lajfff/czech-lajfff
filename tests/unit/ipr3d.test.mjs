import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { iprToLocal, krovakToWgs } from '../../tools/ipr-3d/projection.mjs';
import { asPolygon, boundaryOffset, clipTriangle, cross, crossTrackOffset, multiArea, projectedFootprint, triangulateFace } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, chooseMatch, matchBuildings } from '../../tools/ipr-3d/pilot.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { readPolygonZ } from '../../tools/ipr-3d/shapefile.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/ipr-3d/pilot.json', import.meta.url), 'utf8'));

describe('převod souřadnic IPR', () => {
  // Dvojice geometrií EPSG:5514 a atributů WGS84 vrstvy IPR Vyhlídkové body, ID 404 a 506.
  const checks = [
    { en: [-744394.764, -1042613.441], ll: [50.08907787, 14.39854823] },
    { en: [-743372.9418, -1043063.6122], ll: [50.08632253, 14.41355292] },
  ];

  it('odpovídá kontrolním bodům IPR a zpětnému převodu DMR', () => {
    for (const { en, ll } of checks) {
      const expected = toLocal(...ll), actual = toLocal(...krovakToWgs(...en));
      expect(Math.hypot(expected[0] - actual[0], expected[1] - actual[1])).toBeLessThan(0.03);
      const roundTrip = wgsToKrovak(...krovakToWgs(...en));
      expect(Math.hypot(roundTrip[0] - en[0], roundTrip[1] - en[1])).toBeLessThan(0.002);
    }
  });

  it('odečte datum terénu a odmítne obrácené osy a neplatné výšky', () => {
    const { en } = checks[0];
    const [x, y, z] = iprToLocal([...en, 252.8], 185.1);
    expect(y).toBeCloseTo(67.7, 9);
    expect(x).toBeLessThan(0);
    expect(z).toBeLessThan(0);
    expect(() => iprToLocal([en[1], en[0], 252.8], 185.1)).toThrow('EPSG:5514');
    expect(() => iprToLocal([...en, NaN], 185.1)).toThrow('Bpv');
  });
});

describe('mez a vazby dlaždic IPR3', () => {
  // Syntetické sloty mimo registr IPRP, aby i 259. objekt prošel až ke kontrole počtu.
  const objects = (n, points = [[1, 8, 2], [4, 8, 2], [1, 9, 5]]) =>
    Array.from({ length: n }, (_, i) => ({ slot: 60000 + i, faces: [{ kind: 1, points }] }));
  const bytesOf = ({ bytes }) => Uint8Array.from(bytes).buffer;

  it('přijme 128 slotů po ořezu a ověří jejich vazby na OSM', () => {
    const [tile, across] = encodeTiles(objects(128, fixture.seam));
    const links = tile.slots.map(slot => ({ slot, id: slot + 1000 }));
    const approved = new Map(links.map(({ slot, id }) => [slot, id]));
    for (const part of [tile, across]) {
      const roofs = decodeIprTile(bytesOf(part), part.tx, part.tz);
      expect([...roofs.keys()]).toEqual(part.slots);
      expect(roofs.size).toBe(128);
      expect([...bindIprBuildingTile(roofs, approved, links).keys()]).toEqual(links.map(({ id }) => id));
      expect(bindIprBuildingTile(roofs, approved, [{ ...links[1], slot: links[0].slot }, ...links.slice(1)])).toBeNull();
    }
  });

  it('počítá pouze skutečně zapsané objekty v každé dlaždici', () => {
    const objectsInTile = objects(128);
    const outside = { ...objects(1, [[501, 8, 2], [504, 8, 2], [501, 9, 5]])[0], slot: 129 };
    const quantizedAway = { ...objects(1, [[1.01, 8, 2], [1.01, 8, 2.01], [1.02, 8, 2]])[0], slot: 130 };
    const tiles = encodeTiles([...objectsInTile, outside, quantizedAway]);
    expect(tiles.map(tile => decodeIprTile(bytesOf(tile), tile.tx, tile.tz).size)).toEqual([128, 1]);
  });

  it.each([129, 259])('odmítne %i objektů v jedné dlaždici při kódování i čtení', n => {
    expect(() => encodeTiles(objects(n))).toThrow(`${n} objektů IPR3, mez je 128`);
    const bytes = bytesOf(encodeTiles(objects(128))[0]);
    new DataView(bytes).setUint16(10, n, true);
    expect(() => decodeIprTile(bytes, 0, 0)).toThrow('počet objektů IPR3');
  });
});

describe('validace a triangulace PolygonZ', () => {
  it('ponechá otvor ve šikmé střeše a trianguluje kolmou stěnu', () => {
    const roof = triangulateFace(fixture.roof);
    expect(multiArea(projectedFootprint(roof))).toBeCloseTo(96, 7);
    expect(roof.every(t => Math.abs(cross(t)[1]) > 0)).toBe(true);
    const wall = triangulateFace(fixture.wall);
    expect(wall).toHaveLength(2);
    expect(wall.reduce((area, t) => area + Math.abs(cross(t)[0]) / 2, 0)).toBe(18);
  });

  it('odmítne samoprotínající prstenec a neúplný binární vstup', () => {
    expect(() => triangulateFace(fixture.invalid)).toThrow('plocha');
    expect(() => readPolygonZ(Buffer.alloc(10), Buffer.alloc(20), [0, 0, 10, 10])).toThrow('hlavička');
  });

  it('na hraně dlaždic interpoluje výšku a zapisuje shodné bajty', () => {
    const points = [clipTriangle(fixture.seam, [0, -500, 500, 0]), clipTriangle(fixture.seam, [500, -500, 1000, 0])]
      .map(parts => [...new Set(parts.flat().filter(p => p[0] === 500).map(p => p.map(v => v.toFixed(7)).join(',')))].sort());
    expect(points[0]).toHaveLength(2);
    expect(points[0]).toEqual(points[1]);
    const objects = [
      { slot: 1, faces: [{ kind: 1, points: fixture.seam }] },
      { slot: 2, faces: [{ kind: 1, points: fixture.roof[0].slice(0, 3) }] },
    ];
    const tiles = encodeTiles(objects);
    expect(tiles.map(t => t.file)).toEqual(['t_0_-1.bin', 't_0_0.bin', 't_1_-1.bin']);
    expect(encodeTiles([...objects].reverse())).toEqual(tiles);
  });
});

describe('párování IPR a herních podkladů', () => {
  it('měří odstup průmětu stěny od nejbližší hrany OSM', () => {
    const footprint = asPolygon([[0, 0], [10, 0], [10, 10], [0, 10]]);
    expect(boundaryOffset([[[2, 1], [8, 1]]], footprint)).toBeCloseTo(1, 8);
    expect(boundaryOffset([[[2, 1], [2, 1]]], footprint)).toBeNull();
  });

  it('rozliší přijatou, nejednoznačnou a chybějící shodu', () => {
    const candidates = fixture.ipr.map(({ id, ring }) => ({ id, footprint: asPolygon(ring), invalid: [] }));
    const selection = fixture.osm.map(({ id }, index) => ({ slot: index + 1, id }));
    const matches = matchBuildings(fixture.osm, candidates, selection);
    expect(matches.map(r => r.status)).toEqual(['accepted', 'ambiguous', 'rejected']);
    expect(matches[0].candidates[0].iou).toBeCloseTo(0.9, 8);
    expect(matches[0].candidates[0].offset).toBeCloseTo(0.5, 8);
    expect(acceptedObjects(matches, candidates).map(o => o.id)).toEqual([201]);
    candidates[0].invalid.push({ record: 1, type: 'Strecha', reason: 'Chybí prstenec.' });
    expect(acceptedObjects(matches, candidates)).toEqual([]);
  });

  it('odmítne střechu společnou dvěma budovám a most bez očekávaného ID', () => {
    const [record] = fixture.osm;
    const records = [record, { ...record, id: 104 }];
    const objects = [{ id: 201, footprint: asPolygon(fixture.ipr[0].ring), invalid: [] }];
    expect(matchBuildings(records, objects, [{ slot: 1, id: 101 }, { slot: 2, id: 104 }])
      .map(r => r.status)).toEqual(['ambiguous', 'ambiguous']);
    expect(chooseMatch([{ id: 201, iou: 0.9, offset: 0.2 }], {
      expected: 202, minIou: 0.55, maxOffset: 4, minGap: 0.15,
    }).status).toBe('rejected');
  });

  it('měří odstup různě dlouhých mostovek příčnými řezy', () => {
    const a = asPolygon([[0, -100], [10, -100], [10, 0], [0, 0]]);
    const b = asPolygon([[2, -140], [12, -140], [12, -5], [2, -5]]);
    expect(crossTrackOffset(a, b)).toBeCloseTo(2, 8);
  });
});
