import { describe, expect, it } from 'vitest';
import { HOLESOVICE_WASTE_ACCESS, HOLESOVICE_WASTE_DEPOT } from '../../src/activities/holesoviceWaste';
import { wasteAccessPoints } from '../../src/activities/wasteAccess';
import { toLatLon } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';

const dist = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);

describe('holesoviceWaste', () => {
  it('depot stojí u prvního příjezdu na téže OSM komunikaci a v rozumné vzdálenosti od kotvy', () => {
    expect(HOLESOVICE_WASTE_DEPOT).toEqual({ x: 2347.95, z: -1889, way: 4595195 });
    expect(HOLESOVICE_WASTE_DEPOT.way).toBe(HOLESOVICE_WASTE_ACCESS[0].way);
    expect(dist(HOLESOVICE_WASTE_DEPOT, HOLESOVICE_WASTE_ACCESS[0].anchor)).toBeLessThan(25);
    expect(Number.isSafeInteger(HOLESOVICE_WASTE_DEPOT.way) && HOLESOVICE_WASTE_DEPOT.way > 0).toBe(true);
  });

  it('každý příjezd má konečné souřadnice kotvy, místa pro pěší a místa pro vůz', () => {
    expect(HOLESOVICE_WASTE_ACCESS).toHaveLength(3);
    for (const entry of HOLESOVICE_WASTE_ACCESS) {
      for (const point of [entry.anchor, entry.foot!, entry.drive!]) {
        expect(Number.isFinite(point.x) && Number.isFinite(point.z)).toBe(true);
      }
      expect(Number.isSafeInteger(entry.way) && entry.way! > 0).toBe(true);
    }
  });

  it('místo pro pěší leží asi 1,55 m od kotvy a místo pro vůz o něco dál, ale ne u sousední ulice', () => {
    for (const entry of HOLESOVICE_WASTE_ACCESS) {
      expect(dist(entry.anchor, entry.foot!)).toBeCloseTo(1.55, 1);
      const drive = dist(entry.anchor, entry.drive!);
      expect(drive).toBeGreaterThan(dist(entry.anchor, entry.foot!));
      expect(drive).toBeLessThan(10);
    }
  });

  it('kotvy ani komunikace se neopakují a jdou od jihu k severu', () => {
    const anchors = HOLESOVICE_WASTE_ACCESS.map(e => `${e.anchor.x}:${e.anchor.z}`);
    expect(new Set(anchors).size).toBe(anchors.length);
    const ways = HOLESOVICE_WASTE_ACCESS.map(e => e.way);
    expect(new Set(ways).size).toBe(ways.length);
    const zs = HOLESOVICE_WASTE_ACCESS.map(e => e.anchor.z);
    expect(zs[0]).toBeGreaterThan(zs[1]);
    expect(zs[1]).toBeGreaterThan(zs[2]);
  });

  it('všechny body leží uvnitř pražského herního výřezu', () => {
    const points = [HOLESOVICE_WASTE_DEPOT,
      ...HOLESOVICE_WASTE_ACCESS.flatMap(e => [e.anchor, e.foot!, e.drive!])];
    for (const point of points) {
      const [lat, lon] = toLatLon(point.x, point.z);
      expect(lat).toBeGreaterThanOrEqual(BBOX.south);
      expect(lat).toBeLessThanOrEqual(BBOX.north);
      expect(lon).toBeGreaterThanOrEqual(BBOX.west);
      expect(lon).toBeLessThanOrEqual(BBOX.east);
    }
  });

  it('spotřebitel wasteAccessPoints z kotvy a příjezdu postaví právě ověřené cíle', () => {
    const anchors = HOLESOVICE_WASTE_ACCESS.map(e => [e.anchor.x, e.anchor.z, 0] as const);
    const points = wasteAccessPoints(anchors, HOLESOVICE_WASTE_ACCESS);
    expect(points).toHaveLength(3);
    HOLESOVICE_WASTE_ACCESS.forEach((entry, i) => {
      expect(points[i].id).toBe(`${entry.anchor.x}:${entry.anchor.z}`);
      expect(points[i].foot).toEqual(entry.foot);
      expect(points[i].drive).toEqual(entry.drive);
      expect(points[i].way).toBe(entry.way);
    });
  });
});
