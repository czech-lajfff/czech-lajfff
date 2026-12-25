// Determinismus stavby dlaždic nad malou fixture pipeline: stejné vstupy dvakrát, kodek a pořadí OSM prvků.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeTile, encodeTile, tileFile } from '../../src/data/worldCodec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FX = path.join(ROOT, 'tests/fixtures/pipeline');
const BBOX = '50.085,14.408,50.089,14.418';

const buildWorld = (osm: string, out: string) =>
  execFileSync(process.execPath, [
    path.join(ROOT, 'tools/build-world.mjs'), `--osm=${osm}`, `--out=${out}`, `--bbox=${BBOX}`,
  ], { cwd: ROOT, stdio: 'pipe', env: { ...process.env, NO_COLOR: '1' } });

function tree(dir: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else files.set(path.relative(dir, p).split(path.sep).join('/'), readFileSync(p));
    }
  };
  walk(dir);
  return files;
}

function expectSameTree(a: Map<string, Buffer>, b: Map<string, Buffer>) {
  expect([...a.keys()]).toEqual([...b.keys()]);
  for (const [name, bytes] of a) expect(bytes.equals(b.get(name)!), name).toBe(true);
}

describe('determinismus pipeline nad fixtures/pipeline', () => {
  const dirs: string[] = [];
  let outA = '', outB = '', outReordered = '';
  let fxReordered = '';

  beforeAll(() => {
    outA = mkdtempSync(path.join(tmpdir(), 'pl-data-a-'));
    outB = mkdtempSync(path.join(tmpdir(), 'pl-data-b-'));
    fxReordered = mkdtempSync(path.join(tmpdir(), 'pl-fx-order-'));
    outReordered = mkdtempSync(path.join(tmpdir(), 'pl-data-order-'));
    dirs.push(outA, outB, fxReordered, outReordered);

    buildWorld(path.join(FX, 'osm.json'), outA);
    buildWorld(path.join(FX, 'osm.json'), outB);

    cpSync(FX, fxReordered, { recursive: true });
    const osmFile = path.join(fxReordered, 'osm.json');
    const osm = JSON.parse(readFileSync(osmFile, 'utf8'));
    osm.elements = [...osm.elements].reverse();
    writeFileSync(osmFile, JSON.stringify(osm));
    buildWorld(osmFile, outReordered);
  }, 120_000);

  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  it('dva běhy se stejnými vstupy dají bajtově shodné dlaždice, index.json i ostatní výstupy', () => {
    const a = tree(path.join(outA, 'world'));
    const b = tree(path.join(outB, 'world'));
    expectSameTree(a, b);

    const indexBytes = a.get('index.json');
    expect(indexBytes).toBeDefined();
    expect(indexBytes!.equals(b.get('index.json')!)).toBe(true);
    const index = JSON.parse(indexBytes!.toString('utf8'));
    expect(index.version).toBe(1);
    expect(index.list.length).toBeGreaterThan(0);
    expect(index.counts.buildings).toBeGreaterThan(0);
    for (const [tx, tz, bytes] of index.list) {
      const tile = a.get(tileFile(tx, tz));
      expect(tile, tileFile(tx, tz)).toBeDefined();
      expect(tile!.length).toBe(bytes);
    }
    expect(a.has('base.bin')).toBe(true);
    expect(a.has('lod.bin')).toBe(true);
    expect(a.has('overview.bin')).toBe(true);
    expect(a.has('pipeline.json')).toBe(true);
  });

  it('kodek je deterministický: zakódování dekódované dlaždice vrátí tytéž bajty', () => {
    const index = JSON.parse(readFileSync(path.join(outA, 'world/index.json'), 'utf8'));
    for (const [tx, tz] of index.list) {
      const name = tileFile(tx, tz);
      const original = readFileSync(path.join(outA, 'world', name));
      const decoded = decodeTile(original);
      const first = encodeTile(decoded);
      const second = encodeTile(decoded);
      expect(Buffer.from(first).equals(original), name).toBe(true);
      expect(Buffer.from(second).equals(Buffer.from(first)), name).toBe(true);
    }
  });

  it('změna pořadí vstupních prvků OSM (obrácení pole elements) nemění výstup', () => {
    const base = tree(path.join(outA, 'world'));
    const reordered = tree(path.join(outReordered, 'world'));
    expectSameTree(base, reordered);
    expect(base.get('index.json')!.equals(reordered.get('index.json')!)).toBe(true);
  });
});
