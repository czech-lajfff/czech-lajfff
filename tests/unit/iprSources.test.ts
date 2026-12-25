// Nepokryté exporty sources.mjs (fileDigest, rawDirectory, json, konstanty) na malých vstupech.
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { SOURCES, LICENSE, ATTRIBUTION, USER_AGENT, rawDirectory, fileDigest, json } from '../../tools/ipr-3d/sources.mjs';

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

describe('sources: otisk souboru, cesty a JSON', () => {
  it('fileDigest vrátí velikost a SHA-256 textového souboru', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pl-ipr-sources-'));
    try {
      const file = path.join(dir, 'vstup.txt');
      const content = 'IPR Praha – test\n';
      writeFileSync(file, content);
      await expect(fileDigest(file)).resolves.toEqual({ bytes: Buffer.byteLength(content), sha256: sha(content) });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('fileDigest zvládne prázdný i binární soubor a odmítne chybějící', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'pl-ipr-sources-'));
    try {
      const empty = path.join(dir, 'prazdny');
      const binary = path.join(dir, 'bin');
      const bytes = Buffer.from([0, 1, 2, 255, 254]);
      writeFileSync(empty, '');
      writeFileSync(binary, bytes);
      await expect(fileDigest(empty)).resolves.toEqual({ bytes: 0, sha256: sha('') });
      await expect(fileDigest(binary)).resolves.toEqual({ bytes: 5, sha256: sha(bytes) });
      await expect(fileDigest(path.join(dir, 'neexistuje'))).rejects.toThrow(/ENOENT/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('rawDirectory přijme jen absolutní cestu a připojí ipr-3d', () => {
    const result = rawDirectory('/tmp/ipr-raw/');
    expect(result).toBe(path.join(path.resolve('/tmp/ipr-raw/'), 'ipr-3d'));
    expect(path.isAbsolute(result)).toBe(true);
    expect(() => rawDirectory('data-raw')).toThrow('Zadejte absolutní cestu --raw=/…/data-raw hlavního checkoutu.');
    expect(() => rawDirectory('')).toThrow('Zadejte absolutní cestu');
    expect(() => rawDirectory(undefined)).toThrow('Zadejte absolutní cestu');
  });

  it('json zapíše odsazený JSON s koncovým znakem nového řádku', () => {
    const value = { b: 1, a: 'Český text', seznam: [true, null] };
    const out = json(value);
    expect(out.endsWith('\n')).toBe(true);
    expect(out).toBe(JSON.stringify(value, null, 2) + '\n');
    expect(JSON.parse(out)).toEqual(value);
  });

  it('konstanty zdrojů drží licenci, atribuci, user-agent a otisky archivů', () => {
    expect(LICENSE).toBe('CC BY 4.0');
    expect(ATTRIBUTION).toBe('datový podklad © IPR Praha');
    expect(USER_AGENT).toBe('osm-snapshot-fetch/1.0');
    expect(Object.keys(SOURCES).sort()).toEqual(['bridges', 'buildings']);
    for (const item of Object.values(SOURCES) as { id: string; file: string; bytes: number; sha256: string; url: string }[]) {
      expect(item.url).toBe(`https://www.arcgis.com/sharing/rest/content/items/${item.id}/data`);
      expect(item.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(Number.isInteger(item.bytes) && item.bytes > 0).toBe(true);
      expect(item.file).toMatch(/\.zip$/);
    }
  });
});
