// Shoda projekce src/geo/proj.ts a tools/lib/proj.mjs na pevné sadě 200 bodů přes celý BBOX.
import { describe, expect, it } from 'vitest';
import {
  ORIGIN as SRC_ORIGIN,
  M_PER_DEG_LAT as SRC_LAT, M_PER_DEG_LON as SRC_LON,
  toLatLon, toLocal,
} from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import * as toolsProj from '../../tools/lib/proj.mjs';

const BBOX = toolsProj.BBOX as { south: number; west: number; north: number; east: number };

const POINTS: [number, number][] = Array.from({ length: 200 }, (_, i) => {
  const row = Math.floor(i / 20);
  const col = i % 20;
  const lat = BBOX.south + ((BBOX.north - BBOX.south) * row) / 9;
  const lon = BBOX.west + ((BBOX.east - BBOX.west) * col) / 19;
  return [lat, lon];
});

describe('projekce: shoda runtime a pipeline v celém BBOX', () => {
  it('konstanty projekce jsou v obou modulech stejné', () => {
    expect(SRC_ORIGIN).toEqual(toolsProj.ORIGIN);
    expect(SRC_LAT).toBeCloseTo(toolsProj.M_PER_DEG_LAT, 12);
    expect(SRC_LON).toBeCloseTo(toolsProj.M_PER_DEG_LON, 12);
  });

  it('pevná sada 200 bodů pokrývá celý BBOX včetně rohů', () => {
    expect(POINTS).toHaveLength(200);
    const lats = POINTS.map(([lat]) => lat);
    const lons = POINTS.map(([, lon]) => lon);
    expect(Math.min(...lats)).toBeCloseTo(BBOX.south, 12);
    expect(Math.max(...lats)).toBeCloseTo(BBOX.north, 12);
    expect(Math.min(...lons)).toBeCloseTo(BBOX.west, 12);
    expect(Math.max(...lons)).toBeCloseTo(BBOX.east, 12);
  });

  it('toLocal dá na všech 200 bodech shodné lokální metry do 1e-9', () => {
    for (const [lat, lon] of POINTS) {
      const a = toLocal(lat, lon);
      const b = toolsProj.toLocal(lat, lon) as [number, number];
      expect(Number.isFinite(a[0]) && Number.isFinite(a[1])).toBe(true);
      expect(Math.abs(a[0] - b[0])).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(a[1] - b[1])).toBeLessThanOrEqual(1e-9);
    }
  });

  it('toLatLon je shodné tam i zpět a oba moduly se vrátí k původním souřadnicím do 1e-9', () => {
    for (const [lat, lon] of POINTS) {
      const localSrc = toLocal(lat, lon);
      const localTools = toolsProj.toLocal(lat, lon) as [number, number];
      const srcForward = toLatLon(localSrc[0], localSrc[1]);
      const toolsSame = toolsProj.toLatLon(localSrc[0], localSrc[1]) as [number, number];
      expect(Math.abs(srcForward[0] - toolsSame[0])).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(srcForward[1] - toolsSame[1])).toBeLessThanOrEqual(1e-9);

      const srcBack = toLatLon(localSrc[0], localSrc[1]);
      const toolsBack = toolsProj.toLatLon(localTools[0], localTools[1]) as [number, number];
      for (const back of [srcBack, toolsBack]) {
        expect(Math.abs(back[0] - lat)).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(back[1] - lon)).toBeLessThanOrEqual(1e-9);
      }
      expect(Math.abs(srcBack[0] - toolsBack[0])).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(srcBack[1] - toolsBack[1])).toBeLessThanOrEqual(1e-9);
    }
  });
});
