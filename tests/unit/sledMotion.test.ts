import { describe, expect, it } from 'vitest';
import { SLED_MAX_SPEED, SledMotion, sledAcceleration, sledGrip, sledImpact, type SledWorld } from '../../src/player/sledMotion';
import { SLED_SITES, sledRoom } from '../../src/player/sledSites';
import { toLatLon } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';
import { pointInRing } from '../../src/core/util';

const fresh = sledGrip({ snowCover: 0.75, wet: 0, temp: -2 });
const world = (height: SledWorld['height'], obstacle: SledWorld['obstacle'] = () => false): SledWorld =>
  ({ height, obstacle, inside: () => true, roomAhead: () => Infinity });

describe('pohyb sání', () => {
  it('gravitace po svahu rozjíždí, do kopce ubrzdí a nejede rychleji než 29 km/h', () => {
    expect(sledAcceleration(0.3, 0, fresh, 0)).toBeCloseTo(9.81 * (0.3 - fresh.glide) / Math.hypot(1, 0.3));
    expect(sledAcceleration(-0.2, 2, fresh, 0)).toBeLessThan(0);
    const hill = world((_, z) => -0.5 * z), m = new SledMotion(0, 0, 0, hill);
    for (let i = 0; i < 600; i++) m.step(0, 0, fresh, hill);
    expect(m.speed).toBe(SLED_MAX_SPEED);
    expect(m.y).toBeCloseTo(hill.height(m.x, m.z));
  });

  it('přimrzlý mokrý povrch klouže a hůř brzdí; břečka víc drhne a hůř zatáčí', () => {
    const ice = sledGrip({ snowCover: 0.75, wet: 0.8, temp: -2 });
    const slush = sledGrip({ snowCover: 0.75, wet: 0.8, temp: 4 });
    expect(ice.glide).toBeLessThan(fresh.glide);
    expect(ice.brake).toBeLessThan(slush.brake);
    expect(slush.glide).toBeGreaterThan(fresh.glide);
    expect(slush.steer).toBeLessThan(fresh.steer);
  });

  it('doběhne na rovinu, sám zastaví a ze zastavení už necouvá', () => {
    const hill = world((_, z) => -0.2 * Math.min(z, 8)), m = new SledMotion(0, 0, 0, hill);
    for (let i = 0; i < 1500; i++) m.step(0, 0, fresh, hill);
    expect(m.z).toBeGreaterThan(8);
    expect(m.speed).toBe(0);
    expect(m.reason).toBe('rest');
    const end = m.z;
    m.step(1, 0, fresh, hill);
    expect(m.z).toBe(end);
  });

  it('brzdí nohama a rychlý náraz shodí hráče před překážkou, pomalý zastaví', () => {
    const hill = world((_, z) => -0.27 * z, (_, _y, z) => z >= 5);
    const m = new SledMotion(0, 0, 0, hill);
    for (let i = 0; i < 400; i++) m.step(0, 0, fresh, hill);
    expect(m.phase).toBe('fallen');
    expect(m.reason).toBe('impact');
    expect(m.z).toBeLessThan(4.5);
    expect(m.speed).toBe(0);
    expect(sledImpact(0.4)).toBe('stopped');
    const braked = new SledMotion(0, 0, 0, hill);
    for (let i = 0; i < 60; i++) braked.step(0, 0, fresh, hill);
    for (let i = 0; i < 120; i++) braked.step(1, 1, fresh, hill);
    expect(braked.reason).toBe('rest');
    expect(braked.x).toBeGreaterThan(0);
    expect(braked.yaw).toBeLessThan(0.4);
  });

  it('dobrzdí i na strmém konci před hranou, se špičkou sání uvnitř plochy', () => {
    const ring = [-5, -1, 5, -1, 5, 14, -5, 14];
    const hill = {
      ...world((_, z) => -0.45 * z),
      roomAhead: (x: number, z: number, dx: number, dz: number) => sledRoom(ring, x, z, dx, dz),
      inside: (x: number, z: number) => pointInRing(x, z, ring),
    };
    const m = new SledMotion(0, 0, 0, hill);
    let at12 = 0, at13 = 0;
    for (let i = 0; i < 600 && m.phase === 'sliding'; i++) {
      m.step(0, 0, fresh, hill);
      if (m.z >= 12 && !at12) at12 = m.speed;
      if (m.z >= 13 && !at13) at13 = m.speed;
    }
    expect(at12).toBeGreaterThan(at13);
    expect(at13).toBeGreaterThan(0);
    expect(m.reason).toBe('edge');
    expect(m.z).toBeGreaterThan(13);
    expect(m.z + 0.52).toBeLessThan(14);
  });

  it('oba ručně zakreslené svahy leží v BBOX a start je uvnitř', () => {
    for (const site of SLED_SITES) {
      expect(pointInRing(site.x, site.z, site.ring)).toBe(true);
      for (let i = 0; i < site.ring.length; i += 2) {
        const [lat, lon] = toLatLon(site.ring[i], site.ring[i + 1]);
        expect(lat).toBeGreaterThan(BBOX.south);
        expect(lat).toBeLessThan(BBOX.north);
        expect(lon).toBeGreaterThan(BBOX.west);
        expect(lon).toBeLessThan(BBOX.east);
      }
    }
  });
});
