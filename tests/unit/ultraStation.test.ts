import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry } from '../../src/city/ultra/ultraBuilder';
import { metroRideEase, rideLines, rideSeed } from '../../src/transit/Metro';
import { ULTRA_HALLS } from '../../src/transit/metroHalls';
import { HALL, hallSpec } from '../../src/transit/ultra/stationMaterial';
import { buildSigns, buildStation, columnRows, waitingSpots } from '../../src/transit/ultra/stationShell';
import { CABIN_AMBIENT, createStationKit } from '../../src/transit/ultra/UltraStation';
import { tunnelLamps } from '../../src/transit/ultra/tunnel';
import transit from '../../public/data/transit.json';

const SPECS = (['side', 'island', 'columns', 'pillars'] as const).flatMap((t) => ([1, -1] as const).map((s) => hallSpec(t, s)));

describe('stanice metra v Ultra', () => {
  it.each(SPECS)('hala $id nechává průjezdný profil vozu volný', (h) => {
    const b = buildStation(h);
    expect(b.pos.every(Number.isFinite)).toBe(true);
    expect(b.nor.every(Number.isFinite)).toBe(true);
    expect(b.triangles).toBeLessThan(30_000);
    // vůz 2,82 m široký s podlahou ve výšce 0,68 m
    for (let i = 0; i < b.pos.length; i += 3) {
      const [x, y, z] = b.pos.slice(i, i + 3);
      if (z < HALL.far && h.tracks.some((t) => Math.abs(x - t) < 1.42) && y > 0.45 && y < 3.2) throw new Error(`${x} ${y} ${z}`);
    }
  });
  it.each(SPECS)('trojúhelníky haly $id míří stejně jako normály', (h) => {
    for (const b of [buildStation(h), buildSigns(h).signs, buildSigns(h).frames]) {
      let bad = 0;
      for (let i = 0; i < b.idx.length; i += 3) {
        const p = [0, 1, 2].map((k) => b.pos.slice(b.idx[i + k] * 3, b.idx[i + k] * 3 + 3)), n = b.nor.slice(b.idx[i] * 3, b.idx[i] * 3 + 3);
        const u = p[1].map((v, k) => v - p[0][k]), w = p[2].map((v, k) => v - p[0][k]);
        const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        if (c[0] * n[0] + c[1] * n[1] + c[2] * n[2] < -1e-9) bad++;
      }
      expect(bad).toBe(0);
    }
  });
  it.each(SPECS)('čekající v hale $id stojí na nástupišti mimo sloupy', (h) => {
    const spots = waitingSpots(h, 20, mulberry(5));
    expect(spots.length).toBe(20);
    for (const p of spots) {
      expect(h.platforms.some(([a, b]) => p.x > a + 0.6 && p.x < b - 0.6)).toBe(true);
      expect(columnRows(h).some((z) => Math.abs(p.z - z) < h.rows.cz && h.rows.x.some((x) => Math.abs(p.x - x) < h.rows.cx))).toBe(false);
    }
  });
  it('plynulý rozjezd a dobrzdění nemění začátek, konec ani pořadí', () => {
    for (const [a, b] of [[false, false], [true, false], [false, true], [true, true]]) {
      expect(metroRideEase(0, a, b)).toBe(0);
      expect(metroRideEase(1, a, b)).toBeCloseTo(1);
      for (let p = 0.01; p <= 1; p += 0.01) expect(metroRideEase(p, a, b)).toBeGreaterThan(metroRideEase(p - 0.01, a, b));
    }
    expect(metroRideEase(0.37, false, false)).toBeCloseTo(0.37);
  });
  it('podrobné haly odpovídají stanicím a linkám v datech', () => {
    const known = new Set((transit as unknown as { metroStations: { name: string; lines: string[] }[] }).metroStations.flatMap((s) => s.lines.map((l) => `${s.name}:${l}`)));
    for (const n of Object.keys(ULTRA_HALLS)) expect(known.has(n), n).toBe(true);
  });
  it('barvu haly určuje linka, kterou se jede', () => {
    expect(rideLines(['A', 'B'], ['B'])).toEqual(['B', 'B']);
    expect(rideLines(['A'], ['C'])).toEqual(['A', 'C']);
    expect(rideLines(['B', 'C'], ['A', 'C'])).toEqual(['C', 'C']);
  });

  it('svítidla tunelu jsou řídká, střídají strany a drží se uvnitř tubusu', () => {
    const lamps = tunnelLamps(-22, -150);
    expect(lamps.length).toBeGreaterThan(8);
    lamps.forEach((l, i) => { expect(Math.sign(l.x)).toBe(i % 2 ? 1 : -1); expect(l.z).toBeLessThan(-22); expect(l.z).toBeGreaterThan(-150); });
    expect(lamps[0].z - lamps[2].z).toBeGreaterThanOrEqual(20);
  });

  it('scéna jízdy hlásí jas odrazů ve voze, aby zastínění koutů nešpinilo bílé stěny', () => {
    const scene = new Scene();
    createStationKit().prepare(scene);
    expect(scene.userData.ambient).toBe(CABIN_AMBIENT); expect(scene.environment).toBeNull();
  });

  it('každý vlak veze jiné lidi, stejná jízda ve stejném intervalu stejné', () => {
    const a = rideSeed('Můstek', 'Muzeum', 36000);
    expect(rideSeed('Můstek', 'Muzeum', 36100)).toBe(a);
    expect(new Set([a, rideSeed('Muzeum', 'Můstek', 36000), rideSeed('Můstek', 'Muzeum', 36130), rideSeed('Můstek', 'Staroměstská', 36000)]).size).toBe(4);
  });
});
