// Nepokryté exporty anezsky-volume.mjs: sha a checkFitted.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { sha, checkFitted } from '../../tools/ipr-3d/anezsky-volume.mjs';

const ok = {
  skin: 'ee33c9a49c8869faa7d821f0f62bf085cf3f3f2910943f34537ec6ccc03cb03d',
  result: 'a'.repeat(64), count: 52, rays: 1362, free: 1006,
  tooShort: 0, missed: 0, displaced: 0, through: 0, maxError: 0.0001,
};

describe('anezsky-volume: otisk a kontrola osazení', () => {
  it('sha spočítá známé SHA-256 prázdného řetězce a „abc“', () => {
    expect(sha('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('sha přijme řetězec, Buffer i Uint8Array a shoduje se s crypto', () => {
    const text = 'IPR objekt 71038 – Česká republika';
    expect(sha(text)).toBe(createHash('sha256').update(text).digest('hex'));
    const bytes = Buffer.from([0, 255, 13, 10, 128]);
    expect(sha(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(sha(new Uint8Array(bytes))).toBe(sha(bytes));
  });

  it('checkFitted přijme platný souhrn a ignoruje pole navíc', () => {
    expect(() => checkFitted(ok)).not.toThrow();
    expect(() => checkFitted({ ...ok, poznamka: 'navíc' })).not.toThrow();
  });

  it('checkFitted odmítne jiný plášť nebo neplatný otisk výsledku', () => {
    expect(() => checkFitted({ ...ok, skin: 'jiny' })).toThrow('Rozdílný plášť');
    expect(() => checkFitted({ ...ok, result: 'xyz' })).toThrow();
    expect(() => checkFitted({ ...ok, result: 'A'.repeat(64) })).toThrow();
  });

  it('checkFitted odmítne změněné počty paprsků i chybu mimo mez', () => {
    for (const change of [
      { count: 51 }, { rays: 1362 + 1 }, { free: 1005 }, { tooShort: 1 },
      { missed: 1 }, { displaced: 1 }, { through: 1 },
      { maxError: 0.001 }, { maxError: -0.0001 }, { maxError: Number.NaN },
    ]) {
      expect(() => checkFitted({ ...ok, ...change })).toThrow();
    }
  });
});
