// npm run data:street offline: tools/fetch-osm-street.mjs nad fixtures/pipeline/osm-street.json.
// Fixture obsahuje lavičku 9007 s direction=90; filtr tagů ve fetchi směr nesmí zahodit.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('npm run data:street offline: tools/fetch-osm-street.mjs', () => {
  const script = fileURLToPath(new URL('../../tools/fetch-osm-street.mjs', import.meta.url));
  const fixtureFile = fileURLToPath(new URL('../fixtures/pipeline/osm-street.json', import.meta.url));

  it('zachová směr lavičky z fixtures a ostatní použité tagy i geometrii relací', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'pl-data-street-'));
    try {
      const callsFile = join(cwd, 'calls.json');
      const fixture = JSON.parse(readFileSync(fixtureFile, 'utf8')) as { elements: Record<string, unknown>[] };
      const mock = join(cwd, 'mock-street.mjs');
      writeFileSync(mock, `import { writeFileSync } from 'node:fs';
const calls = [];
const elements = ${JSON.stringify(fixture.elements)};
globalThis.fetch = async (url, init) => {
  calls.push({ url, method: init?.method, body: init?.body, headers: init?.headers });
  writeFileSync(${JSON.stringify(callsFile)}, JSON.stringify(calls));
  return Response.json({ elements });
};
`);
      const res = spawnSync(process.execPath, ['--import', mock, script], {
        cwd, encoding: 'utf8', timeout: 15_000,
      });
      expect(res.status, res.stderr || res.stdout).toBe(0);
      expect(res.stdout).toContain('[osm-street] 13 prvků');

      const calls = JSON.parse(readFileSync(callsFile, 'utf8')) as {
        url: string; method: string; body: string; headers: Record<string, string>;
      }[];
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe('https://overpass-api.de/api/interpreter');
      expect(calls[0].method).toBe('POST');
      expect(calls[0].headers['Content-Type']).toBe('application/x-www-form-urlencoded');
      const query = new URLSearchParams(calls[0].body).get('data');
      expect(query).toContain('node["amenity"~"^(bench|waste_basket|bicycle_parking|drinking_water|recycling)$"]');
      expect(query).toContain('nw["leisure"="outdoor_seating"]');

      const out = JSON.parse(readFileSync(join(cwd, 'data-raw/osm-street.json'), 'utf8')) as {
        elements: { type: string; id: number; tags: Record<string, string>; members?: { geometry?: unknown[] }[] }[];
      };
      expect(out.elements).toHaveLength(fixture.elements.length);
      for (const input of fixture.elements) {
        const got = out.elements.find((e) => e.type === input.type && e.id === input.id);
        expect(got, `${String(input.type)}/${String(input.id)}`).toBeDefined();
        expect(got!.tags, `${String(input.id)}`).toEqual(input.tags);
      }
      const bench = out.elements.find((e) => e.type === 'node' && e.id === 9007);
      expect(bench!.tags).toEqual({ amenity: 'bench', direction: '90' });
      const square = out.elements.find((e) => e.type === 'relation' && e.id === 9001);
      expect(square!.members).toHaveLength(2);
      expect(square!.members![0].geometry).toHaveLength(3);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
