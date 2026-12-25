import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decodeLod, decodeTile, FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';

const dir = mkdtempSync(path.join(tmpdir(), 'pristresky-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Malý svět z fixture s obrysem přístřešku u ulice (cesta 1010) navíc. */
function build(building: string) {
  const src = path.join(dir, building), out = path.join(dir, `${building}-out`);
  cpSync('tests/fixtures/pipeline', src, { recursive: true });
  const [s, w, n, e] = [50.0865, 14.4165, 50.0865135, 14.416556];
  const geometry = [[s, w], [s, e], [n, e], [n, w], [s, w]].map(([lat, lon]) => ({ lat, lon }));
  const tags = { amenity: 'shelter', shelter_type: 'public_transport' };
  for (const [file, more] of [['osm.json', { building }], ['osm-street.json', {}]] as const) {
    const at = path.join(src, file), data = JSON.parse(readFileSync(at, 'utf8'));
    data.elements.push({ type: 'way', id: 9100, tags: { ...tags, ...more }, geometry });
    writeFileSync(at, JSON.stringify(data));
  }
  execFileSync(process.execPath, ['tools/build-world.mjs', `--osm=${src}/osm.json`, `--out=${out}`, '--bbox=50.085,14.408,50.089,14.418'], { stdio: 'pipe' });
  const read = (f: string) => Uint8Array.from(readFileSync(path.join(out, 'world', f))).buffer;
  const tiles = readdirSync(path.join(out, 'world')).filter((f) => f.startsWith('t_')).map((f) => decodeTile(read(f)));
  const [x, z] = toLocal((s + n) / 2, (w + e) / 2);
  const shelters = tiles.flatMap((t) => {
    const f = t.furn ?? [], found: number[][] = [];
    for (let i = 0; i < f.length; i += 4) if (FURN_KINDS[f[i + 2]] === 'shelter' && Math.hypot(f[i] - x, f[i + 1] - z) < 3) found.push([f[i] - x, f[i + 1] - z, f[i + 3]]);
    return found;
  });
  const has = (list: { id: number }[]) => list.some((b) => b.id === 9100);
  return { shelters, house: tiles.some((t) => has(t.buildings)), lod: decodeLod(read('lod.bin')).tiles.some((t) => has(t.buildings)) };
}

describe('build-world: přístřešek zakreslený jako budova', () => {
  it('místo domu postaví na obrysu přístřešek otevřený k ulici', () => {
    const { shelters, house, lod } = build('yes');
    expect(house || lod).toBe(false);
    expect(shelters).toHaveLength(1);
    const [dx, dz, h] = shelters[0];
    expect(Math.hypot(dx, dz)).toBeLessThan(0.2);
    expect(Math.cos(h)).toBeLessThan(-0.99); // ulice je na severu
  });

  it('střechu nechá budovou', () => {
    expect(build('roof').house).toBe(true);
  });
});
