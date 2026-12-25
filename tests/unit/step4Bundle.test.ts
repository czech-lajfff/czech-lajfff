import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import supportsByTile from '../../src/transit/tramSupports.json';
import { packTramSupports, unpackTramSupports } from '../../src/transit/tramSupportsPack';
import { blueZone, ensureParkingZones, parkingZone, parkingZonesReady } from '../../src/vehicles/ownParking';
import { toLocal } from '../../src/geo/proj';

describe('krok 4: Rapier .wasm a velké JSONy', () => {
  it('tramSupportsPack: bezztrátový a deterministický kulatý převod všech 225 dlaždic', () => {
    const rawBytes = readFileSync(resolve(process.cwd(), 'src/transit/tramSupports.json'));
    const packed = packTramSupports(supportsByTile);
    const packedAgain = packTramSupports(supportsByTile);
    expect(Buffer.from(packed).equals(packedAgain)).toBe(true);
    // Surová velikost klesne o více než 55 % (168 → ~65 kB)
    expect(packed.byteLength).toBeLessThan(rawBytes.byteLength * 0.45);
    const unpacked = unpackTramSupports(packed);
    expect(unpacked).toEqual(supportsByTile);
  });

  it('tramSupportsPack odmítne neplatnou hlavičku nebo zkrácená data', () => {
    const packed = packTramSupports(supportsByTile);
    expect(() => unpackTramSupports(packed.subarray(0, 4))).toThrow();
    const badMagic = packed.slice();
    badMagic[0] ^= 1;
    expect(() => unpackTramSupports(badMagic)).toThrow(/magic/);
    expect(() => unpackTramSupports(packed.subarray(0, 12))).toThrow();
  });

  it('@dimforge/rapier3d-compat má v dist/rapier.mjs vložený base64 WASM shodný s dist/rapier_wasm3d_bg.wasm', () => {
    const dir = resolve(process.cwd(), 'node_modules/@dimforge/rapier3d-compat/dist');
    const js = readFileSync(resolve(dir, 'rapier.mjs'), 'utf8');
    const wasm = readFileSync(resolve(dir, 'rapier_wasm3d_bg.wasm'));
    const match = /(\w+)\.toByteArray\("([A-Za-z0-9+/=]{100000,})"\)\.buffer/.exec(js);
    expect(match).not.toBeNull();
    const decoded = Buffer.from(match![2], 'base64');
    expect(decoded.subarray(0, 4)).toEqual(Buffer.from([0x00, 0x61, 0x73, 0x6d]));
    expect(decoded.equals(wasm)).toBe(true);
  });

  it('ensureParkingZones zpřístupní zóny P1 a zachová chování blueZone / parkingZone', async () => {
    const zones = await ensureParkingZones();
    expect(parkingZonesReady()).toBe(true);
    expect(zones.rings.length).toBeGreaterThan(0);
    expect(zones.mixed.length).toBeGreaterThan(0);
    const [x, z] = toLocal(50.0884, 14.40560);
    expect(blueZone(x, z)).toBe(true);
    expect(parkingZone(x, z)).toBe('blue');
    expect(parkingZone(0, 0)).toBeUndefined();
  });
});
