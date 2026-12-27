import { preparedTest } from '../lib/preparedTest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BODY_SPECS, PASSENGER_BODIES } from '../../src/vehicles/carSpecs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
// @ts-expect-error pipeline je čisté JS bez typů
import { toLocal } from '../../tools/lib/proj.mjs';
// @ts-expect-error pipeline je čisté JS bez typů
import { orientedParkingSlots, parkingOrientation, parkingBandAt, parkingPitch, parkingSides, taggedParkingBand } from '../../tools/lib/parking.mjs';

// @ts-expect-error pipeline je čisté JS bez typů
import { parizskaParking } from '../../tools/lib/parizskaParking.mjs';

const fixture = fileURLToPath(new URL('../fixtures/pipeline/parking-orientation.json', import.meta.url));
const tags = JSON.parse(readFileSync(fixture, 'utf8')).elements[0].tags;
const line = [0, 0, 100, 0];

describe('výslovná orientace parkovacích stání', () => {
  it('ponechá místní stranu před tagem both, ale orientace nezakládá stání', () => {
    expect(parkingSides(tags, 'residential')).toEqual({ left: true, right: true });
    expect(parkingOrientation(tags, 1)).toBe('perpendicular');
    expect(parkingOrientation(tags, -1)).toBe('diagonal');
    expect(parkingSides({ ...tags, 'parking:right': 'no' }, 'residential').right).toBe(false);
    expect(parkingSides({ 'parking:both:orientation': 'perpendicular' }, 'residential')).toEqual({ left: false, right: false });
    expect(parkingOrientation({ 'parking:both': 'lane' }, 1)).toBeNull();
    expect(parkingOrientation({ 'parking:lane:both': 'parallel' }, 1)).toBeNull();
  });

  it('použije jen doložený pás a změří kolmou, šikmou i podélnou rozteč', () => {
    expect(taggedParkingBand(tags, 1, 2)).toEqual([2, 7.5]);
    expect(taggedParkingBand({ ...tags, 'parking:both:width': 'unknown' }, 1, 2)).toBeNull();
    expect(taggedParkingBand({ ...tags, sidewalk: 'both' }, 1, 2)).toBeNull();
    expect(parkingBandAt([0, -7, 100, -7, 100, -2, 0, -2], 25, 0, 0, -1, 3)).toEqual([3, 7]);
    expect(orientedParkingSlots(line, 1, 'perpendicular', () => [2, 5], () => false)).toEqual([]);
    for (const [o, cos, side] of [['perpendicular', 0, 1], ['diagonal', 0.5, -1], ['parallel', 1, 1]] as const) {
      const slots = orientedParkingSlots(line, side, o, () => [2, 8], () => false);
      expect(slots.length).toBeGreaterThan(6);
      expect(slots[1] * side).toBeLessThan(0);
      expect(Math.abs(Math.sin(slots[2]))).toBeCloseTo(cos, 1);
      expect(slots[3] - slots[0]).toBeCloseTo(parkingPitch(o), 1);
    }
    expect(parkingPitch('perpendicular')).toBe(2.5);
    expect(parkingPitch('diagonal')).toBeCloseTo(2.887, 3);
  });

  it('přiřadí samostatně mapované obrysy jen ověřené ose, straně a orientaci', () => {
    // Smyšlené obrysy s identifikátory známých pásů; simulují tvar historické odpovědi Overpass.
    const { elements: [west, east] } = JSON.parse(readFileSync(new URL('../fixtures/pipeline/parking-separate.json', import.meta.url), 'utf8'));
    const layout = parizskaParking([east], [west]);
    expect([...layout.keys()]).toEqual([4353797]);
    expect(layout.get(4353797)).toEqual([
      expect.objectContaining({ side: 1, orientation: 'perpendicular' }),
      expect.objectContaining({ side: -1, orientation: 'diagonal' }),
    ]);
    const revised = { ...east, tags: { ...east.tags, orientation: 'parallel' } };
    expect(parizskaParking([east], [revised]).get(4353797)[0].orientation).toBe('parallel');
    expect(parizskaParking([{ ...west, nodes: [1, 2, 3, 4] }]).size).toBe(0);
  });

  it('rezerva generátoru odpovídá rozměrům osobních aut v rendereru', () => {
    expect(PASSENGER_BODIES[0]).toEqual(['hatchback', 0.25]);
    expect(BODY_SPECS.hatchback.length).toBeLessThanOrEqual(4.1);
    expect(BODY_SPECS.hatchback.width).toBeLessThanOrEqual(1.78);
    for (const [body] of PASSENGER_BODIES) {
      expect(BODY_SPECS[body].length).toBeLessThanOrEqual(4.7);
      expect(BODY_SPECS[body].width).toBeLessThanOrEqual(1.86);
    }
  });

  const build = (osm: string, dir: string) => execFileSync(process.execPath, [
    'tools/build-world.mjs', `--osm=${osm}`, `--out=${dir}`, '--bbox=50.086,14.420,50.089,14.424',
  ]);

  describe('zápis bezpečných stání a opakovatelnost', () => {
    let sharedRoot = '', sharedOut = '';
    beforeAll(() => {
      sharedRoot = mkdtempSync(join(tmpdir(), 'pl-parking-'));
      sharedOut = join(sharedRoot, 'first');
      build(fixture, sharedOut);
    });
    afterAll(() => {
      if (sharedRoot) rmSync(sharedRoot, { recursive: true, force: true });
    });

    it('pipeline zapisuje do dlaždic jen bezpečná stání, mimo přechod, vjezd, křižovatku a kmen', () => {
      const blockDistance = (x: number, z: number, h: number, px: number, pz: number) => {
        const fx = Math.sin(h), fz = Math.cos(h);
        const u = Math.max(0, Math.abs((px - x) * fx + (pz - z) * fz) - 2.35);
        const v = Math.max(0, Math.abs((px - x) * fz - (pz - z) * fx) - 0.93);
        return Math.hypot(u, v);
      };
      const dir = join(sharedOut, 'world'), cars: number[] = [];
      for (const f of readdirSync(dir)) {
        if (!f.startsWith('t_')) continue;
        const buf = Uint8Array.from(readFileSync(join(dir, f))).buffer;
        cars.push(...(decodeTile(buf).cars ?? []));
      }
      expect(JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')).parkingNoWalk).toEqual({ 710: 3 });
      const crossing = toLocal(50.0875, 14.4217)[0];
      const drive = toLocal(50.087524, 14.4224), zebra = toLocal(50.087455, 14.42188);
      const junction = toLocal(50.0875, 14.4229)[0], [tx, tz] = toLocal(50.087455, 14.42203);
      let left = 0, right = 0;
      for (let i = 0; i < cars.length; i += 3) {
        const [x, z, h] = cars.slice(i, i + 3);
        if (z < 0) left++; else right++;
        const fx = Math.sin(h), fz = Math.cos(h);
        expect(Math.abs(fx)).toBeCloseTo(z < 0 ? 0 : 0.5, 1);
        expect(Math.abs(z) - (2.35 * Math.abs(fz) + 0.93 * Math.abs(fx))).toBeGreaterThanOrEqual(2);
        expect(Math.abs(x - crossing)).toBeGreaterThan(5);
        if (z > 0) expect(blockDistance(x, z, h, drive[0], drive[1])).toBeGreaterThan(3.5);
        if (z < 0) expect(blockDistance(x, z, h, zebra[0], zebra[1])).toBeGreaterThan(5);
        expect(Math.abs(x - junction)).toBeGreaterThan(9);
        expect(blockDistance(x, z, h, tx, tz)).toBeGreaterThan(0.5);
      }
      expect(left).toBeGreaterThan(5);
      expect(right).toBeGreaterThan(5);
    });

    it('opakovaný běh pipeline vytvoří totožné bajty dlaždic', () => {
      const repeated = join(sharedRoot, 'second');
      try {
        build(fixture, repeated);
        const dir = join(sharedOut, 'world');
        for (const f of readdirSync(dir)) {
          expect(readFileSync(join(dir, f)).equals(readFileSync(join(repeated, 'world', f))), f).toBe(true);
        }
      } finally { rmSync(repeated, { recursive: true, force: true }); }
    });
  });

  preparedTest('bez šířky pásu značka s orientací neruší dosavadní stání', 1, function* () {
    const root = mkdtempSync(join(tmpdir(), 'pl-parking-'));
    try {
      const legacy = JSON.parse(readFileSync(fixture, 'utf8'));
      delete legacy.elements[0].tags['parking:both:width'];
      const osm = join(root, 'input.json'), old = join(root, 'old'), noBand = join(root, 'no-band');
      writeFileSync(osm, JSON.stringify(legacy));
      build(osm, noBand);
      yield;
      delete legacy.elements[0].tags['parking:both:orientation'];
      delete legacy.elements[0].tags['parking:right:orientation'];
      writeFileSync(osm, JSON.stringify(legacy));
      build(osm, old);
      for (const f of readdirSync(join(old, 'world'))) {
        expect(readFileSync(join(old, 'world', f)).equals(readFileSync(join(noBand, 'world', f))), f).toBe(true);
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
