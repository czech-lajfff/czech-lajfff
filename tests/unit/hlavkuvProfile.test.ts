import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { iprDigest } from '../../src/data/ipr3d';
import { loadHlavkuvIpr } from '../../src/data/ipr3dBridge';
import { unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { hlavkuvDeck } from '../../src/world/hlavkuvProfile';

const data = (file: string) => Uint8Array.from(readFileSync(`public/data/${file}`)).buffer;

afterEach(() => vi.unstubAllGlobals());

describe('Hlávkův most', () => {
  it('použije kóty Bpv ve všech lomech a přes celou šířku', () => {
    const datum = 185.1, az = -725, uz = -.99;
    const deck = hlavkuvDeck(0, az, uz, 112, datum);
    expect(deck.height(0) + datum).toBeCloseTo(192.1);
    expect(deck.height((-746 - az) / uz) + datum).toBeCloseTo(192.4);
    expect(deck.height((-780 - az) / uz) + datum).toBeCloseTo(192.7);
    expect(deck.breaks.every((s, i, a) => i === 0 || s > a[i - 1])).toBe(true);
  });

  it.each(['úplný', 'chybí', 'poškozený'])('doplněk %s musí být platný jako celek', async mode => {
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', async (url: string) => {
      const file = url.slice('/data/'.length);
      if (file.endsWith('t_2_-3.bin') && mode === 'chybí') return new Response(null, { status: 404 });
      const buffer = data(file);
      if (file.endsWith('t_2_-3.bin') && mode === 'poškozený') new Uint8Array(buffer)[200] ^= 1;
      return new Response(buffer);
    });
    const terrainSha = await iprDigest(unpackTerrainSync(data('terrain.bin')));
    const survey = await loadHlavkuvIpr('/data/', 185.1, terrainSha, data('world/base.bin'));
    if (mode === 'úplný') {
      expect(survey?.arms.map(a => a.piers.length)).toEqual([3, 8]);
      expect(survey?.arms[0].soffit.length).toBeGreaterThan(0);
      expect(survey?.arms[1].soffit).toHaveLength(0);
    } else expect(survey).toBeNull();
  });
});
