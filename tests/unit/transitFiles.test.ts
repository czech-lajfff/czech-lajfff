import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { mergeTransitData } from '../../src/transit/transitData';

const fixture = 'tests/fixtures/pipeline';

describe('licenční oddělení MHD (#221)', () => {
  it('přestavba i migrace dají stejné bajty a za běhu vrátí původní data', () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'pl-transit-'));
    const rebuilt = path.join(tmp, 'build'), migrated = path.join(tmp, 'split'), withoutWorld = path.join(tmp, 'gtfs');
    const bbox = '--bbox=50.085,14.408,50.089,14.418';
    const run = (tool: string, ...args: string[]) => execFileSync(process.execPath, [`tools/${tool}.mjs`, ...args]);
    const read = (file: string) => JSON.parse(readFileSync(path.join(rebuilt, file), 'utf8'));
    try {
      const nodes = JSON.parse(readFileSync(`${fixture}/osm.json`, 'utf8'));
      // S1 má vstup v GTFS i uzel poblíž; S2 má jen OSM fallback.
      nodes.elements.push({ type: 'node', id: 6000, lat: 50.0858, lon: 14.4093,
        tags: { railway: 'subway_entrance', name: 'Náhradní vstup (test)' } });
      const osmInput = path.join(tmp, 'osm.json');
      writeFileSync(osmInput, JSON.stringify(nodes));
      run('build-world', `--osm=${osmInput}`, `--out=${rebuilt}`, bbox);
      const build = (out: string) => run('build-transit', `--gtfs=${fixture}/gtfs`, `--out=${out}`, bbox, `--ferries=${fixture}/ferries.json`);
      build(rebuilt);
      build(withoutWorld);
      expect(readFileSync(path.join(rebuilt, 'transit.json')).equals(readFileSync(path.join(withoutWorld, 'transit.json')))).toBe(true);
      // transit-legacy.json: export původního generátoru (8cb16eab) s výše přidaným uzlem.
      run('split-transit', `${fixture}/transit-legacy.json`, path.join(rebuilt, 'world/base.bin'), migrated);
      for (const file of ['transit.json', 'transit-osm.json', 'transit-ferries.json']) {
        expect(readFileSync(path.join(rebuilt, file)).equals(readFileSync(path.join(migrated, file))), file).toBe(true);
      }
      const base: TransitData = read('transit.json'), osm = read('transit-osm.json'), ferries = read('transit-ferries.json');
      expect(base.routes.find(r => r.mode === 'rail')?.variants[0]).not.toHaveProperty('railOff');
      expect(base.routes.find(r => r.mode === 'rail')?.variants[0]).not.toHaveProperty('tunnels');
      expect(base.routes.some(r => r.mode === 'ferry')).toBe(false);
      expect(osm.ferries[0].variants[0]).not.toHaveProperty('headsign');
      expect(osm.ferries[0].variants[0].stops[0]).not.toHaveProperty('name');
      expect(osm.ferries[0].variants[0].stops[0]).not.toHaveProperty('id');
      expect(ferries.routes[0].pierNames).toEqual(['Levý břeh', 'Pravý břeh']);
      expect(base.metroStations.find(s => s.id === 'S2')?.entrances).toEqual([]);
      expect(base.metroStations.find(s => s.id === 'S1')?.entrances[0].name).toBe('Vstup S1');
      expect(osm.metro).toEqual([{ id: 'S2', entrances: [expect.objectContaining({ name: 'Náhradní vstup (test)' })] }]);
      const old = JSON.parse(readFileSync(`${fixture}/transit-legacy.json`, 'utf8'));
      // Pole linek a stanic hra řadí původním českým a číselným řazením, nikoli bajtově.
      const collator = new Intl.Collator('cs', { numeric: true });
      old.metroStations.sort((a: {name: string}, b: {name: string}) => collator.compare(a.name, b.name));
      expect(mergeTransitData(base, osm, ferries)).toEqual(old);
      expect(mergeTransitData(base, { ...osm, metro: [...osm.metro, { ...osm.metro[0], id: 'S1' }] }, ferries)).toEqual(old);

      const fallback = mergeTransitData(base, null, ferries);
      expect(fallback.metroStations.find(s => s.id === 'S2')?.entrances).toEqual([]);
      expect(fallback.routes.find(r => r.mode === 'rail')?.variants[0].railOff).toBeUndefined();
      expect(fallback.routes.some(r => r.mode === 'ferry')).toBe(false);
      expect(mergeTransitData(base, { ...osm, feedVersion: 'jiný feed' }, ferries)).toEqual(fallback);
      expect(mergeTransitData(base, { ...osm, rail: [{ ...osm.rail[0], railOff: [0, 0, 0, 2] }] }, ferries)).toEqual(fallback);
      expect(mergeTransitData(base, { ...osm, rail: [{ ...osm.rail[0], tunnels: [[0, 999999]] }] }, ferries)).toEqual(fallback);
      expect(mergeTransitData(base, { ...osm, ferries: [{ id: 'F-P9', variants: [null, null] }] }, ferries)).toEqual(fallback);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 20_000);
});
