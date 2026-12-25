import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { mergeTransitData } from '../../src/transit/transitData';
// @ts-expect-error — testovací offline skript bez deklarací
import { auditTransitLicences } from '../offline/transit-licence.mjs';

const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'));

describe('licence vydaných souborů MHD (#221)', () => {
  it('transit.json je jen PID GTFS; OSM a rozpis přívozů jsou v samostatných souborech', () => {
    const audit = auditTransitLicences();
    expect(audit.findings).toEqual([]);
    expect(audit.ok).toBe(true);
    expect(audit.summary.base.forbiddenFields).toBe(0);
    expect(audit.summary.osm.rail).toBeGreaterThan(0);
    expect(audit.summary.osm.railOff).toBeGreaterThan(0);
    expect(audit.summary.osm.tunnels).toBeGreaterThan(0);
    expect(audit.summary.osm.ferries).toEqual(['F-P5']);
    expect(audit.summary.ferries.routes).toEqual(['F-P5', 'L1801', 'L1802']);
    expect(audit.summary.ferries.geometryFields).toBe(0);

    const base = read('transit.json') as TransitData;
    const osm = read('transit-osm.json');
    const ferries = read('transit-ferries.json');
    const raw = JSON.stringify(base);
    for (const field of ['railOff', 'tunnels', 'synthetic', 'season', 'hours', 'pierNames']) {
      expect(raw, `transit.json nesmí obsahovat ${field}`).not.toContain(`"${field}"`);
    }
    expect(base.routes.find((r) => r.id === 'F-P5')).toBeUndefined();
    expect(base.routes.find((r) => r.id === 'L1801')?.variants[0]).not.toHaveProperty('hours');
    const merged = mergeTransitData(base, osm, ferries);
    expect(merged.routes.find((r) => r.id === 'F-P5')?.synthetic).toBe(true);
    expect(merged.routes.find((r) => r.id === 'L1801')?.hours).toBeDefined();
    const rail = merged.routes.find((r) => r.mode === 'rail' && r.variants.some((v) => v.railOff));
    expect(rail?.variants.some((v) => v.railOff || v.tunnels)).toBe(true);
  });
});
