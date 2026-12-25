// Exportovaná stavba náhledu okruhu (tools/preview-okruh.mjs) nad malými fixtures, bez sítě a data-raw.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeRoads } from '../../src/data/roadCodec.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { previewOkruh } from '../../tools/preview-okruh.mjs';

describe('preview-okruh: exportovaný previewOkruh', () => {
  it('odmítne přepsat jiný soubor v produkčním public/data', () => {
    expect(() => previewOkruh('public/data/jiny-nahled.bin')).toThrow('Náhled nesmí přepsat produkční data');
    expect(() => previewOkruh('./public/data/nested/../jiny.bin')).toThrow('Náhled nesmí přepsat produkční data');
  });

  it('s prázdnou cestou k historickému snímku Blanky ohlásí chybějící soubor', () => {
    expect(() => previewOkruh(undefined, { blankaOsm: '' }))
      .toThrow('Chybí historický snímek OSM pro Blanku: zadejte cestu k osm.json');
  });

  it('s neexistující cestou k snímku Blanky ohlásí její přesnou cestu', () => {
    const missing = path.join(tmpdir(), 'pl-preview-okruh-chybi-' + process.pid + '.json');
    expect(() => previewOkruh(undefined, { blankaOsm: missing }))
      .toThrow('Chybí historický snímek OSM pro Blanku: ' + missing);
  });

  it('cestu k adresáři místo souboru odmítne jako chybějící snímek', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pl-preview-okruh-dir-'));
    try {
      expect(() => previewOkruh(undefined, { blankaOsm: dir }))
        .toThrow('Chybí historický snímek OSM pro Blanku: ' + dir);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  let first: Buffer | undefined;
  const expectedBytes = (): Buffer => first ??= previewOkruh() as Buffer;
  it('offline sestaví dekódovatelný binární graf okruhu a vrátí jeho bajty', () => {
    const bytes = expectedBytes();
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(100);
    const graph = decodeRoads(bytes, null);
    expect(graph.edges.a.length).toBeGreaterThan(0);
    expect(graph.ways.id.length).toBeGreaterThan(0);
  }, 60_000);

  it('s výstupní cestou zapíše stejné bajty a nic nevrátí', () => {
    const expected = expectedBytes();
    expect(expected).toBeDefined();
    const dir = mkdtempSync(path.join(tmpdir(), 'pl-preview-okruh-out-'));
    try {
      const out = path.join(dir, 'okruh.bin');
      const result = previewOkruh(out);
      expect(result).toBeUndefined();
      expect(readFileSync(out).equals(expected)).toBe(true);
      expect(readRoads(out).tunnels!.size).toBeGreaterThan(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
});
