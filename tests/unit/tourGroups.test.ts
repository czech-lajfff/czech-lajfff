import { describe, it, expect } from 'vitest';
import { nearestOnDeck } from '../../src/world/charlesLayout';
import { tourCount, tourPhase, tourPose, tourShows, TOUR_ROUTES, partySize } from '../../src/city/tourGroups';

describe('skupiny s průvodcem', () => {
  it('v poledne vrcholí sezóna, déšť a okraje dne ubírají výpravy', () => {
    expect(tourCount(12, 7, 0)).toBe(3);
    expect(tourCount(12, 7, 1)).toBe(2);
    expect(tourCount(12, 1, 0)).toBe(2);
    expect(tourCount(9, 7, 0)).toBe(2);
    for (const h of [0, 8, 18, 23]) expect(tourCount(h, 6, 0)).toBe(0);
  });
  it('na náměstí a u Hradu jdou dvojice vedle sebe, každá jinou stopou a v různých odstupech', () => {
    for (const r of TOUR_ROUTES.filter(r => !r.bridge)) {
      const phase = tourPhase(r, 43294), { dx, dz } = r.legs[0];
      const lanes: number[] = [], gaps: number[] = [];
      let prev = 0;
      for (let i = 1; i < 13; i += 2) {
        const a = tourPose(r, phase, i, 13), b = tourPose(r, phase, i + 1, 13);
        expect(Math.abs((a.x - b.x) * dx + (a.z - b.z) * dz)).toBeLessThan(0.3);
        expect(Math.abs((a.x - b.x) * dz - (a.z - b.z) * dx)).toBeGreaterThan(0.6);
        const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, along = x * dx + z * dz;
        lanes.push(x * dz - z * dx);
        if (i > 1) gaps.push(prev - along);
        prev = along;
      }
      expect(Math.max(...lanes) - Math.min(...lanes)).toBeGreaterThan(0.35);
      expect(Math.min(...gaps)).toBeGreaterThan(0.85);
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.3);
    }
  });
  it('na široké mostovce se čtyři lidé vejdou vedle sebe a protisměr zůstává volný', () => {
    const r = TOUR_ROUTES[1], { dx, dz } = r.legs[0];
    for (let n = 9; n <= 26; n++) {
      const row = Array.from({ length: n }, (_, i) => tourPose(r, tourPhase(r, 43297), i, n));
      const back = row.map(p => (row[0].x - p.x) * dx + (row[0].z - p.z) * dz);
      expect(Math.max(...back)).toBeLessThan(10);
      expect(back.filter(t => t > 1 && t < 2.4)).toHaveLength(4);
      for (const [i, p] of row.entries()) {
        expect(Math.abs((p.x - row[0].x) * dz - (p.z - row[0].z) * dx)).toBeLessThan(1.45);
        for (const q of row.slice(0, i)) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(0.6);
      }
    }
  });
  it('celý okruh zůstává mezi parapety a nechá cestu protijdoucím', () => {
    // Lomové body osy vykreslené mostovky. Líc podstavců je 4,4 m a lucerny 4,75 m od osy.
    const lines = [{ pts: [-944.81, 59.31, -897.7, 73.4, -865.7, 82.5, -822.7, 92.6, -639.3, 125.6, -622.32, 129.76], heights: [0, 0, 0, 0, 0, 0], hw: 5 }];
    const r = TOUR_ROUTES[1];
    let edge = 0, span = 0;
    for (let distance = 0; distance < r.length; distance += 0.5) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < 26; i++) {
        const p = tourPose(r, { distance, stopped: false, talk: 75 }, i, 26);
        const hit = nearestOnDeck(lines, p.x, p.z)!;
        edge = Math.max(edge, hit.dist);
        lo = Math.min(lo, hit.side * hit.dist);
        hi = Math.max(hi, hit.side * hit.dist);
      }
      span = Math.max(span, hi - lo);
    }
    expect(edge).toBeLessThan(3.6);
    expect(span).toBeLessThan(4.8);
  });
  it('vnitřní stopa v obou obrátkách na mostě má místo i pro následující dvojici', () => {
    const r = TOUR_ROUTES[1];
    for (const turn of [3, 7]) {
      let min = Infinity;
      for (const n of [8, 15, 25, 26]) for (let step = -20; step <= 280; step++) {
        const phase = { distance: r.legs[turn].start + step / 10, stopped: false, talk: 75 };
        const group = Array.from({ length: n }, (_, i) => tourPose(r, phase, i, n));
        for (const [i, p] of group.entries()) for (let j = 0; j < i; j++)
          min = Math.min(min, Math.hypot(p.x - group[j].x, p.z - group[j].z));
      }
      expect(min).toBeGreaterThan(0.6);
    }
  });
  it('před úzkými obrátkami na mostě se lidé vrátí do dvojic', () => {
    const r = TOUR_ROUTES[1];
    for (const turn of [3, 7]) {
      const { dx, dz } = r.legs[turn - 1], phase = { distance: r.legs[turn].start - 1, stopped: false, talk: 75 };
      const leader = tourPose(r, phase, 0, 25);
      for (let i = 1; i < 25; i++) {
        const p = tourPose(r, phase, i, 25);
        expect((p.z - leader.z) * dx - (p.x - leader.x) * dz).toBeCloseTo(i % 2 ? -0.4 : 0.4);
      }
    }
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
