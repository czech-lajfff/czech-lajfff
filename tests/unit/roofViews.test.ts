import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error testovací pomůcka bez deklarací
import { ROOF_VIEWS } from '../dev/lib/roof-views.mjs';

type View = [name: string, lat: number, lon: number, tLat: number, tLon: number, pitch: number, dist: number, eye: number];
const views = ROOF_VIEWS as View[];

describe('kamery pro kontrolu střech IPR', () => {
  it('má ulici, otevřené místo a pohled z výšky pro každou vydanou část', () => {
    const parts = new Set(readdirSync('public/data/ipr-3d').flatMap(f => f.match(/^osm-links\.(.+)-\d+\.json$/)?.[1] ?? []));
    expect(parts.size).toBeGreaterThan(0);
    const expected = [...parts].flatMap(p => ['shora', 'ulice', 'prostranstvi'].map(k => `${p}-${k}`)).sort();
    expect(views.map(v => v[0]).sort()).toEqual(expected);
  });

  it('míří na blízké domy v oblasti hry s rozumným sklonem', () => {
    for (const [name, lat, lon, tLat, tLon, pitch, , eye] of views) {
      const d = Math.hypot((tLat - lat) * 111_200, (tLon - lon) * 71_400);
      expect(d, name).toBeGreaterThan(20);
      expect(d, name).toBeLessThan(170);
      expect(Math.abs(pitch), name).toBeLessThan(0.5);
      expect(eye, name).toBeGreaterThan(0);
      expect(eye, name).toBeLessThan(300);
    }
  });
});
