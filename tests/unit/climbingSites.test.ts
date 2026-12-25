import { describe, expect, it } from 'vitest';
import { SMICHOV_BOULDER_SITE, STRAHOV_CLIMBING_WALL } from '../../src/data/climbingSites';
import { toLatLon } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';

const OSM_REF = /^(node|way|relation)\/\d+$/;

function expectInBbox(x: number, z: number, label: string) {
  expect(Number.isFinite(x) && Number.isFinite(z), label).toBe(true);
  const [lat, lon] = toLatLon(x, z);
  expect(lat, label).toBeGreaterThanOrEqual(BBOX.south);
  expect(lat, label).toBeLessThanOrEqual(BBOX.north);
  expect(lon, label).toBeGreaterThanOrEqual(BBOX.west);
  expect(lon, label).toBeLessThanOrEqual(BBOX.east);
}

describe('katalog climbingSites', () => {
  it('obě místa odkazují na OSM entity platného tvaru', () => {
    expect(STRAHOV_CLIMBING_WALL.osm).toMatch(OSM_REF);
    expect(STRAHOV_CLIMBING_WALL.entryOsm).toMatch(OSM_REF);
    expect(SMICHOV_BOULDER_SITE.osm).toMatch(OSM_REF);
    expect(SMICHOV_BOULDER_SITE.entranceOsm).toMatch(OSM_REF);
  });

  it('střed i vstup obou míst jsou konečné souřadnice uvnitř BBOX', () => {
    expectInBbox(STRAHOV_CLIMBING_WALL.x, STRAHOV_CLIMBING_WALL.z, 'strahov');
    expectInBbox(STRAHOV_CLIMBING_WALL.entryX, STRAHOV_CLIMBING_WALL.entryZ, 'strahov entry');
    expectInBbox(SMICHOV_BOULDER_SITE.x, SMICHOV_BOULDER_SITE.z, 'smichov');
    expectInBbox(SMICHOV_BOULDER_SITE.entryX, SMICHOV_BOULDER_SITE.entryZ, 'smichov entry');
  });

  it('vstup leží do 15 m od středu místa a ne přímo v něm', () => {
    const strahov = Math.hypot(
      STRAHOV_CLIMBING_WALL.entryX - STRAHOV_CLIMBING_WALL.x,
      STRAHOV_CLIMBING_WALL.entryZ - STRAHOV_CLIMBING_WALL.z,
    );
    expect(strahov).toBeGreaterThan(0);
    expect(strahov).toBeLessThan(15);
    const smichov = Math.hypot(
      SMICHOV_BOULDER_SITE.entryX - SMICHOV_BOULDER_SITE.x,
      SMICHOV_BOULDER_SITE.entryZ - SMICHOV_BOULDER_SITE.z,
    );
    expect(smichov).toBeGreaterThan(0);
    expect(smichov).toBeLessThan(15);
  });

  it('rozměry strahovské stěny jsou kladné a osvětlení je boolean', () => {
    expect(STRAHOV_CLIMBING_WALL.width).toBeGreaterThan(0);
    expect(STRAHOV_CLIMBING_WALL.height).toBeGreaterThan(0);
    expect(STRAHOV_CLIMBING_WALL.overhang).toBeGreaterThanOrEqual(0);
    expect(typeof STRAHOV_CLIMBING_WALL.lit).toBe('boolean');
  });

  it('obě místa jsou od sebe vzdálená přes kilometr', () => {
    const d = Math.hypot(
      SMICHOV_BOULDER_SITE.x - STRAHOV_CLIMBING_WALL.x,
      SMICHOV_BOULDER_SITE.z - STRAHOV_CLIMBING_WALL.z,
    );
    expect(d).toBeGreaterThan(1000);
  });
});
