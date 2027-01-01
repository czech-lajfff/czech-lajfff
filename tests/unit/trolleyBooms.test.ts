import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { roadTrack } from '../../src/transit/laneShift';
import { stopsAlong } from '../../src/transit/transitMotion';
import { CONTACT_HEIGHT, contactHeight } from '../../src/transit/tramWireHeight';
import { TROLLEY_BOOM, trolleyBoomGeometry, trolleyBoomMatrix, trolleybusGeometry } from '../../src/transit/models';
import { TROLLEY, boomLift, boomRanges, boomSwing, underWire } from '../../src/transit/trolleyWires';

const transit = JSON.parse(readFileSync(new URL('../../public/data/transit.json', import.meta.url)).toString());
const LENGTH = 17.8, STEP = 0.25;

/** vzdálenost bodu od nejbližší troleje stejného směru */
function wireGap(x: number, z: number, h: number): number {
  let best = Infinity;
  for (const p of TROLLEY.wires) for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, l = dx * dx + dz * dz;
    if (!l || dx * Math.sin(h) + dz * Math.cos(h) < 0.7 * Math.sqrt(l)) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

describe('natáčení sběračů trolejbusu', () => {
  const gaps: number[] = [], straight: number[] = [];
  let jump = 0, points = 0;
  for (const r of transit.routes.filter((r: { mode: string }) => r.mode === 'trolleybus')) for (const v of r.variants) {
    const track = new Polyline(roadTrack(r, v));
    let last: [number, number] | null = null;
    // sběrače jsou nahoře jen v úsecích mezi zastávkami pod trolejí
    const ranges = boomRanges(track, stopsAlong(track, v.stops));
    for (let s = LENGTH; s <= track.length; s += STEP) {
      const [cx, cz] = track.sample(s - LENGTH / 2), [fx, fz] = track.sample(s), [tx, tz, th] = track.sample(s - LENGTH);
      const h = Math.atan2(fx - tx, fz - tz), bx = cx + Math.sin(h) * TROLLEY_BOOM.z, bz = cz + Math.cos(h) * TROLLEY_BOOM.z;
      const { yaw, stretch } = boomSwing(bx, bz, h, tx, tz, th, TROLLEY_BOOM.reach);
      const len = TROLLEY_BOOM.reach * stretch, x = bx - Math.sin(h + yaw) * len, z = bz - Math.cos(h + yaw) * len;
      if (boomLift(ranges, s - LENGTH / 2) < 1) { last = null; continue; }
      // posun konce tyče vůči vozu mezi dvěma kroky (škubnutí)
      const rel: [number, number] = [yaw, len];
      if (last) jump = Math.max(jump, Math.hypot(Math.sin(rel[0]) * rel[1] - Math.sin(last[0]) * last[1], Math.cos(rel[0]) * rel[1] - Math.cos(last[0]) * last[1]));
      last = rel;
      // pod drátem: trasa i zadek vozu u troleje
      if (!underWire(TROLLEY.wires, tx, tz, track.sample(s - LENGTH)[2]) || wireGap(tx, tz, h) > 0.4) continue;
      points++;
      gaps.push(wireGap(x, z, h));
      straight.push(wireGap(bx - Math.sin(h) * TROLLEY_BOOM.reach, bz - Math.cos(h) * TROLLEY_BOOM.reach, h));
    }
  }
  const over = (a: number[], limit: number) => a.filter((d) => d > limit).length;

  it('zvedá a stahuje se jen tam, kde drát není snížený pod mostem', () => {
    for (const r of transit.routes.filter((r: { mode: string }) => r.mode === 'trolleybus')) for (const v of r.variants) {
      const track = new Polyline(roadTrack(r, v));
      for (const [i, end] of boomRanges(track, stopsAlong(track, v.stops)).entries()) for (let d = 0; d <= 6; d += 1) {
        const [x, z] = track.sample(end + (i % 2 ? d : -d) - LENGTH / 2);
        expect(contactHeight(x, z), `${r.short} ${end}`).toBe(CONTACT_HEIGHT);
      }
    }
  });

  it('konec tyče drží drát i v oblouku', () => {
    gaps.sort((a, b) => a - b); straight.sort((a, b) => a - b);
    console.log('bodů', points, 'nad 0,1 m', over(gaps, 0.1), 'dřív', over(straight, 0.1), 'p99,9', gaps[Math.floor(points * 0.999)].toFixed(3),
      'max', gaps[points - 1].toFixed(2), 'dřív max', straight[points - 1].toFixed(2), 'největší krok', jump.toFixed(2));
    expect(points).toBeGreaterThan(20000);
    expect(over(gaps, 0.1) / points).toBeLessThan(0.005);
  });

  // konec pravé tyče: nahoře (0,3; 5,6; paty − dosah), stažený (0,3; 3,37; −8,85)
  const tip = (lift: number, yaw: number, stretch: number) =>
    new THREE.Vector3(0.3, 5.6, TROLLEY_BOOM.z - TROLLEY_BOOM.reach).applyMatrix4(trolleyBoomMatrix(new THREE.Matrix4(), lift, yaw, stretch));

  it('úplně stažený pohyblivý sběrač navazuje na stažený sběrač vozu, ať byl natočený jakkoli', () => {
    for (const [yaw, stretch] of [[0, 1], [1.3, 1.2], [-1, 0.8]]) {
      const p = tip(0, yaw, stretch);
      expect([p.x, p.y, p.z].map((n) => +n.toFixed(2))).toEqual([0.3, 3.37, -8.85]);
      for (let lift = 0; lift < 1; lift += 0.01) expect(tip(lift, yaw, stretch).distanceTo(tip(lift + 0.01, yaw, stretch))).toBeLessThan(0.12);
    }
    const full = tip(1, 0, 1);
    expect(full.y).toBeCloseTo(5.6, 5);
    // karoserie se zvednutými sběrači je bez nich a ty jsou zvlášť
    const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
    expect(box(trolleybusGeometry(0, null)).max.y).toBeLessThan(4);
    expect(box(trolleyBoomGeometry()).max.y).toBeCloseTo(5.6, 1);
    // stažené sběrače leží pod mezí, od které je shader pod mosty posouvá
    expect(box(trolleyBoomGeometry(false)).max.y).toBeLessThan(3.75);
  });

  it('sběrače se na konci úseku zvedají a stahují plynule', () => {
    const ranges = [100, 300];
    expect(boomLift(ranges, 93)).toBe(0);
    expect(boomLift(ranges, 100)).toBe(1);
    expect(boomLift(ranges, 300)).toBe(1);
    expect(boomLift(ranges, 307)).toBe(0);
    for (let s = 90; s < 310; s += STEP) expect(Math.abs(boomLift(ranges, s + STEP) - boomLift(ranges, s))).toBeLessThan(0.07);
  });
});
