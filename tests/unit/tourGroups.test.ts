import { describe, it, expect } from 'vitest';
import { tourCount, tourPhase, tourPose, tourShows, TOUR_ROUTES, partySize } from '../../src/city/tourGroups';

describe('skupiny s průvodcem', () => {
  it('v poledne vrcholí sezóna, déšť a okraje dne ubírají výpravy', () => {
    expect(tourCount(12, 7, 0)).toBe(3);
    expect(tourCount(12, 7, 1)).toBe(2);
    expect(tourCount(12, 1, 0)).toBe(2);
    expect(tourCount(9, 7, 0)).toBe(2);
    for (const h of [0, 8, 18, 23]) expect(tourCount(h, 6, 0)).toBe(0);
  });
  it('za průvodcem jde 8–25 lidí se stejnou zastávkou, ale vlastním místem', () => {
    for (const [k, r] of TOUR_ROUTES.entries()) {
      for (let d = 1; d <= 31; d++) { const n = partySize(k, d); expect(n).toBeGreaterThanOrEqual(8); expect(n).toBeLessThanOrEqual(25); }
      const stop = tourPhase(r, 43230);
      const pose = (seconds: number) => Array.from({ length: 26 }, (_, i) => tourPose(r, tourPhase(r, seconds), i, 26));
      const group = pose(43230);
      expect(stop.stopped).toBe(true);
      expect(pose(43270)).toEqual(group);
      for (const [i, p] of group.entries()) for (const q of group.slice(0, i)) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(0.6);
      expect(new Set(group.map(p => p.x + ',' + p.z)).size).toBe(26);
      // průvodce mluví čelem ke skupině, ta k němu; když ukazuje, natočí se k památce on i lidé
      const [guide, ...crowd] = group, facing = (p: { x: number; z: number; h: number }, x: number, z: number) => Math.cos(p.h - Math.atan2(x - p.x, z - p.z));
      const mid = (list: typeof crowd, k: 'x' | 'z') => list.reduce((a, p) => a + p[k], 0) / list.length;
      expect(facing(guide, mid(crowd, 'x'), mid(crowd, 'z'))).toBeGreaterThan(0.95);
      for (const p of crowd) expect(facing(p, guide.x, guide.z)).toBeCloseTo(1);
      const [showing, ...looking] = pose(43200 + 24);
      expect(tourShows(tourPhase(r, 43200 + 24))).toBe(true);
      expect(facing(showing, ...r.lookAt)).toBeCloseTo(1);
      for (const [i, p] of looking.entries()) expect(facing(p, ...r.lookAt)).toBeGreaterThanOrEqual(facing(crowd[i], ...r.lookAt) - 1e-9);
      const walk = tourPhase(r, 43285);
      expect(walk.stopped).toBe(false);
      expect(walk.distance).toBeCloseTo(11);
      expect(tourPhase(r, 43285 + r.length / 1.1 + 75).distance).toBeCloseTo(walk.distance);
    }
  });
});
