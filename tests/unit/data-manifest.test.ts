// Exportované háčky manifestu surových vstupů (tools/data-manifest.mjs) na malých dočasných adresářích.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { checkManifestForBuild, writeManifestAfterFetch } from '../../tools/data-manifest.mjs';

const sha256 = (data: string): string => createHash('sha256').update(data).digest('hex');

const withFlag = async <T>(flag: string | null, fn: () => Promise<T>): Promise<T> => {
  const saved = process.argv.slice();
  for (let i = process.argv.length - 1; i >= 2; i--) {
    if (process.argv[i] === '--check-manifest' || process.argv[i] === '--write-manifest') process.argv.splice(i, 1);
  }
  if (flag) process.argv.push(flag);
  try { return await fn(); } finally { process.argv.splice(0, process.argv.length, ...saved); }
};

describe('data-manifest: exportované háčky', () => {
  it('bez přepínače jsou oba háčky no-op i nad neexistujícími cestami', async () => {
    const missing = path.join(tmpdir(), 'pl-dm-nenexistuje-' + process.pid);
    await expect(withFlag(null, () => checkManifestForBuild(missing))).resolves.toBeUndefined();
    await expect(withFlag(null, () => writeManifestAfterFetch(missing))).resolves.toBeUndefined();
  });

  it('kontrola před stavbou odmítne vstup mimo surový adresář ještě před čtením manifestu', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'pl-dm-mimo-'));
    try {
      const raw = path.join(tmp, 'raw');
      const outside = path.join(tmp, 'outside.json');
      await expect(withFlag('--check-manifest', () => checkManifestForBuild(raw, ['', outside])))
        .rejects.toThrow(`Vstup je mimo kontrolovaný adresář ${path.resolve(raw)}: ${outside}`);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });

  it('ověří platný manifest a ohlásí změnu obsahu stejné délky', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'pl-dm-check-'));
    const prev = process.cwd();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      mkdirSync(path.join(tmp, 'raw'), { recursive: true });
      mkdirSync(path.join(tmp, 'tools/data'), { recursive: true });
      const file = path.join(tmp, 'raw/osm.json');
      writeFileSync(file, 'aaaa');
      writeFileSync(path.join(tmp, 'tools/data/data-raw.manifest.json'), JSON.stringify({
        version: 1,
        files: [{ path: 'osm.json', size: 4, sha256: sha256('aaaa') }],
      }));
      process.chdir(tmp);
      await withFlag('--check-manifest', () => checkManifestForBuild('raw', ['raw/osm.json']));
      expect(log).toHaveBeenCalledWith('Manifest souhlasí (1 souborů).');

      writeFileSync(file, 'bbbb');
      await expect(withFlag('--check-manifest', () => checkManifestForBuild('raw')))
        .rejects.toThrow('Manifest nesouhlasí: 1 neshod.');
      expect(err).toHaveBeenCalledWith('Změněn (SHA-256): "osm.json"');
    } finally {
      process.chdir(prev);
      log.mockRestore();
      err.mockRestore();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('po fetchi zapíše manifest s metadaty a původem, opakování dá stejné bajty', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'pl-dm-write-'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const raw = path.join(tmp, 'data-raw');
      mkdirSync(raw, { recursive: true });
      const content = '{"elements":[]}';
      writeFileSync(path.join(raw, 'osm.json'), content);
      writeFileSync(path.join(raw, 'osm-meta.json'), JSON.stringify({ fetched: '2026-12-01T00:00:00Z' }));
      const manifestFile = path.join(tmp, 'tools/data/data-raw.manifest.json');

      await withFlag('--write-manifest', () => writeManifestAfterFetch(tmp));
      const first = readFileSync(manifestFile, 'utf8');
      const data = JSON.parse(first);
      expect(data.version).toBe(1);
      expect(data.files.map((f: { path: string }) => f.path)).toEqual(['osm-meta.json', 'osm.json']);
      expect(data.files[1]).toEqual({
        dateBasis: 'metadata', fetched: '2026-12-01T00:00:00Z', license: 'ODbL 1.0', path: 'osm.json',
        sha256: sha256(content), size: Buffer.byteLength(content), source: 'OpenStreetMap přes Overpass API',
      });
      expect(data.files[0]).toMatchObject({
        dateBasis: 'metadata', fetched: '2026-12-01T00:00:00Z', license: 'ODbL 1.0',
        source: 'OpenStreetMap přes Overpass API',
      });
      expect(readdirSync(path.join(tmp, 'tools/data'))).toEqual(['data-raw.manifest.json']);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('Zapsáno:'));

      await withFlag('--write-manifest', () => writeManifestAfterFetch(tmp));
      expect(readFileSync(manifestFile, 'utf8')).toBe(first);
    } finally {
      log.mockRestore();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('zápis odmítne prázdný adresář surových dat', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'pl-dm-empty-'));
    try {
      mkdirSync(path.join(tmp, 'data-raw'));
      await expect(withFlag('--write-manifest', () => writeManifestAfterFetch(tmp)))
        .rejects.toThrow('Adresář surových dat je prázdný.');
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });

  it('zápis odmítne neplatné datum fetched v metadatech', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'pl-dm-date-'));
    try {
      const raw = path.join(tmp, 'data-raw');
      mkdirSync(raw, { recursive: true });
      writeFileSync(path.join(raw, 'osm-meta.json'), JSON.stringify({ fetched: 'včera' }));
      await expect(withFlag('--write-manifest', () => writeManifestAfterFetch(tmp)))
        .rejects.toThrow('Neplatné datum „fetched“ v osm-meta.json');
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });
});
