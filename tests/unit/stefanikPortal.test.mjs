import { describe, expect, it } from 'vitest';
import { Ray, Vector3 } from 'three';
import { stefanikPlan } from '../../src/world/stefanikProfile';
import { iprToLocal } from '../../tools/ipr-3d/projection.mjs';
import {
  bankSection, checkedLine, contact, cut, exterior, local, readSurvey, slope, throughTriangle,
} from '../../tools/ipr-3d/stefanik-portal.mjs';

const point = (r, u, h) => ({ r, u, h, s: r + stefanikPlan.skew * u });
const line = (r, h) => [point(r, -1, h), point(r, 1, h)];

describe('Severní předmostí – vnější bod #680', () => {
  it('není na portálové ose ani v obálce Float32 styku', () => {
    const ray = new Ray(new Vector3(315.230398, 20, -871.266368), new Vector3(0, -1, 0));
    const hit = ray.intersectTriangle(...exterior.map(v => new Vector3(...v)), true, new Vector3());
    const p = local(hit.x, hit.y + 185.10, hit.z);
    expect(p.h).toBeCloseTo(193.275255, 6);
    expect(p.u).toBeCloseTo(-72.203841, 5);
    expect(p.r - stefanikPlan.north).toBeCloseTo(0.003644, 6);
    const [x, h, z] = iprToLocal([-742374.911904, -1042189.385590, p.h], 185.10);
    expect(Math.hypot(x - hit.x, z - hit.z)).toBeLessThan(0.001);
    expect(h).toBeCloseTo(hit.y, 8);
  });

  it('na styku 0–20 mm nezamění líc a kryt, ani nedoplní chybějící zem nulou', () => {
    expect(contact(196, 196)).toEqual({ face: 196, ground: 196, gapMm: 0, within: true, cover: 196.04 });
    expect(contact(196, 195.98).within).toBe(true);
    for (const z of [195.97999, 196.00001, 196.04]) expect(contact(196, z).within).toBe(false);
    for (const z of [0, NaN, undefined, null]) expect(() => contact(196, z)).toThrow();
  });

  it('měří sklon přes skutečnou délku šikmého řezu a nepočítá společný vrchol dvakrát', () => {
    const a = point(284, -5, 194), b = point(284, 5, 195), mid = point(284, 0, 194.5);
    expect(slope(a, b)).toBeCloseTo(100 / Math.hypot(10, 1.4), 9);
    expect(cut([a, b], 'u', 0)).toEqual(mid);
    expect(cut([a, mid, b], 'u', 0)).toEqual(mid);
    expect(() => cut([a, b], 'r', 284)).toThrow(/Souběh/);
    expect(() => cut([a, b], 'u', 6)).toThrow(/jednoznačný/);
    expect(() => cut([a, b, a], 'u', 0)).toThrow(/jednoznačný/);
    expect(() => cut([a, point(284, 5, 0)], 'u', 0)).toThrow(/Bpv/);
    expect(() => slope(a, a)).toThrow();
  });

  it('porovnává obě plochy na totožném XY a odmítne prodloužení úsečky', () => {
    const triangle = [point(0, 0, 190), point(2, 0, 192), point(0, 2, 190)];
    const di = [point(1, -1, 195), point(1, 2, 198)];
    const { a, b, trianglePct, tangentShift } = throughTriangle(di, triangle);
    expect(tangentShift).toBeCloseTo(1 / Math.hypot(1, 0.14), 9);
    expect([a.u, b.u, a.diff, b.diff, trianglePct]).toEqual([0, 1, 5, 6, 0]);
    expect(() => throughTriangle(line(3, 195), triangle)).toThrow();
    expect(() => throughTriangle([di[0], point(1, -0.5, 196)], triangle)).toThrow();
    expect(() => throughTriangle(line(1, null), triangle)).toThrow();
  });

  it('nevezme osu tunelu za rampu, zeď za hranu ani jinou DI za osu téže úrovně', () => {
    const record = { id: 1000414312027, level: 0, type: 'osa pozemní komunikace', lines: [line(290, 197)] };
    expect(checkedLine('westRamp', record)).toBe(record.lines[0]);
    for (const change of [{ level: -1 }, { id: 1000414312476 }, { type: 'zeď' },
      { lines: [] }, { lines: [[]] }, { lines: [line(290, 0)] }]) {
      expect(() => checkedLine('westRamp', { ...record, ...change })).toThrow();
    }
    expect(() => checkedLine('mouth', undefined)).toThrow(/Chybí/);
  });

  it('odmítne i převrácení výšek při zachování pořadí XY', () => {
    const rows = { lower: line(265, 191), bankSouth: line(273, 196), upperSouth: line(275, 196),
      upperNorth: line(285, 196), bankNorth: line(287, 196), hillside: line(288, 202) };
    expect(bankSection(rows, 0).upperNorth.h).toBe(196);
    expect(() => bankSection({ ...rows, lower: line(265, 197) }, 0)).toThrow(/spodní/);
    expect(() => bankSection({ ...rows, lower: rows.upperSouth, upperSouth: rows.lower }, 0)).toThrow(/linií/);
    expect(() => bankSection({ ...rows, bankNorth: [] }, 0)).toThrow();
  });

  it('bez archivů nenahradí měření herním terénem', async () => {
    await expect(readSurvey('tests/unit', {})).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
