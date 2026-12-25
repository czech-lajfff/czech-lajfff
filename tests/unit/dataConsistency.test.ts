// Konzistence vydaných dat po přestavbě (#221): jména a velikosti všech dlaždic světa,
// otisky zdrojů IPR proti rozbaleným bajtům světa a odkazy mezi soubory v public/data.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PARIZSKA_KERBS } from '../../src/data/parizskaParking.mjs';
import { WAY } from '../../src/data/roadCodec.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
import * as worldCodec from '../../src/data/worldCodec.mjs';
import { unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import type { WorldManifest } from '../../src/data/types';

const DATA = fileURLToPath(new URL('../../public/data/', import.meta.url));
const dataPath = (...parts: string[]) => path.join(DATA, ...parts);
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const readJson = <T>(file: string) => JSON.parse(readFileSync(dataPath(file), 'utf8')) as T;

// Kodek v2 (větev vykon/svet-3) přidává unpackWorldSync; do té doby jsou soubory světa v1
// a rozbalené bajty jsou shodné s obsahem na disku. Po sloučení se rozbalení zapne samo.
const unpackWorld = (worldCodec as unknown as {
  unpackWorldSync?: (buf: ArrayBuffer | Uint8Array) => Uint8Array;
}).unpackWorldSync;

function unpackWorldBytes(file: string, disk: Uint8Array): Uint8Array {
  if (unpackWorld) return unpackWorld(disk);
  const version = disk.byteLength >= 8
    ? new DataView(disk.buffer, disk.byteOffset, disk.byteLength).getUint16(4, true)
    : 0;
  if (version === 1) return disk;
  throw new Error(`${file}: formát světa v${version} vyžaduje unpackWorldSync z worldCodec.`);
}

describe('konzistence vydaných dat (#221)', () => {
  it('šířka vozovky v dlaždici a v silničním grafu souhlasí, jen Pařížská má za jízdním pásem stání', () => {
    const { ways } = readRoads(dataPath('roads.bin')), graph = new Map(Array.from(ways.id, (id, i) => [id, i]));
    const wrong = new Set<string>();
    for (const [tx, tz] of readJson<WorldManifest>('world/index.json').list) for (const r of worldCodec.decodeTile(readFileSync(dataPath('world', worldCodec.tileFile(tx, tz)))).roads) {
      const i = graph.get(r.id);
      if (i === undefined || !(ways.flags[i] & WAY.AI) || Math.abs(r.w - ways.w[i]) < 0.06) continue;
      if (Math.abs(r.w - (PARIZSKA_KERBS.get(r.id) ?? 0)) > 0.06) wrong.add(`${r.id}: ${r.w} / ${ways.w[i]}`);
    }
    expect([...wrong]).toEqual([]);
  });

  it('world/index.json odpovídá jménům a velikostem všech 575 dlaždic i base, lod a overview', () => {
    const manifest = readJson<WorldManifest>('world/index.json');
    expect(manifest.list).toHaveLength(575);
    const tiles = new Set<string>();
    for (const [tx, tz, bytes, buildings] of manifest.list) {
      const name = `t_${tx}_${tz}.bin`;
      expect(tiles.has(name), `duplicitní dlaždice ${name}`).toBe(false);
      tiles.add(name);
      const file = dataPath('world', name);
      expect(existsSync(file), name).toBe(true);
      expect(statSync(file).size, name).toBe(bytes);
      expect(Number.isInteger(buildings) && buildings >= 0, name).toBe(true);
    }
    const bins = readdirSync(dataPath('world')).filter((file) => file.endsWith('.bin')).sort();
    expect(bins).toEqual([...tiles, 'base.bin', 'lod.bin', 'overview.bin'].sort());
    for (const [key, file] of [['base', 'base.bin'], ['lod', 'lod.bin'], ['overview', 'overview.bin']] as const) {
      expect(manifest.files[key], file).toBe(statSync(dataPath('world', file)).size);
    }
  });

  it('world/index.json má dogPlaces shodné s tools/data/dog-places.json', () => {
    const manifest = readJson<WorldManifest>('world/index.json');
    const source = JSON.parse(readFileSync(new URL('../../tools/data/dog-places.json', import.meta.url), 'utf8')) as {
      dogPlaces: NonNullable<WorldManifest['dogPlaces']>;
    };
    expect(manifest.dogPlaces).toEqual(source.dogPlaces);
    expect(manifest.dogPlaces?.parks).toHaveLength(25);
    expect(manifest.dogPlaces?.parkNodes).toHaveLength(7);
  });

  it('ipr-3d/osm-links*.json odpovídají SHA-256 rozbalených bajtů světa', () => {
    const names = readdirSync(dataPath('ipr-3d'))
      .filter((file) => file === 'osm-links.json' || /^osm-links\..+\.json$/.test(file))
      .sort();
    expect(names).toContain('osm-links.json');
    const hashes = new Map<string, string>();
    let checked = 0;
    for (const name of names) {
      const links = readJson<{ sources?: Record<string, string> }>(`ipr-3d/${name}`);
      const sources = Object.entries(links.sources ?? {});
      expect(sources.length, name).toBeGreaterThan(0);
      for (const [source, expected] of sources) {
        const message = `${name}: ${source}`;
        expect(source.startsWith('world/') && !source.includes('..'), message).toBe(true);
        expect(expected, message).toMatch(/^[0-9a-f]{64}$/);
        const target = dataPath(source);
        if (!existsSync(target)) {
          expect(existsSync(target), message).toBe(true);
          continue;
        }
        let actual = hashes.get(source);
        if (actual === undefined) {
          actual = sha256(unpackWorldBytes(source, new Uint8Array(readFileSync(target))));
          hashes.set(source, actual);
        }
        expect(actual, message).toBe(expected);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('odkazy mezi soubory v public/data nikam nechybějí', () => {
    const dir = dataPath('ipr-3d');
    const files = readdirSync(dir);
    const manifests = files.filter((file) => file === 'manifest.json' || /^manifest\..+\.json$/.test(file)).sort();
    const links = files.filter((file) => file === 'osm-links.json' || /^osm-links\..+\.json$/.test(file)).sort();
    expect(manifests.length).toBeGreaterThan(1);
    expect(links.length).toBe(manifests.length);
    const terrainSha = sha256(unpackTerrainSync(new Uint8Array(readFileSync(dataPath('terrain.bin')))));
    const referenced = new Set<string>();
    for (const name of manifests) {
      const manifest = readJson<{ terrainSha256?: string; tiles?: { file: string }[] }>(`ipr-3d/${name}`);
      expect(manifest.terrainSha256, name).toBe(terrainSha);
      expect(links.includes(name.replace(/^manifest/, 'osm-links')), `${name}: chybí osm-links`).toBe(true);
      const tiles = manifest.tiles ?? [];
      expect(tiles.length, name).toBeGreaterThan(0);
      for (const tile of tiles) {
        expect(tile.file, name).toMatch(/^t_-?\d+_-?\d+(?:\.roofs)?\.bin$/);
        referenced.add(tile.file);
      }
    }
    for (const name of links) {
      expect(manifests.includes(name.replace(/^osm-links/, 'manifest')), `${name}: chybí manifest`).toBe(true);
    }
    const bins = files.filter((file) => file.endsWith('.bin')).sort();
    expect(bins).toEqual([...referenced].sort());
  });

  it('relativní odkazy v LICENSE-DATA.md míří na existující soubory', () => {
    const markdown = readFileSync(dataPath('LICENSE-DATA.md'), 'utf8');
    const local = [...markdown.matchAll(/\]\(([^)\s]+)\)/g)]
      .map(([, href]) => href)
      .filter((href) => !/^(?:[a-z]+:|#)/i.test(href));
    expect(local.length).toBeGreaterThan(0);
    for (const href of local) {
      const target = path.resolve(DATA, decodeURIComponent(href.split('#')[0]));
      expect(existsSync(target), href).toBe(true);
    }
  });
});
