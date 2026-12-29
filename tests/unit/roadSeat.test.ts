import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { ARTIC_AXLES, ARTIC_FRONT_MID, ARTIC_JOINT, ARTIC_REAR_MID, roadSeat, roadUsesSections, seatRoad, sectionPoint, wheelHeight } from '../../src/transit/roadSeat';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
let collision: Collision, ways: { id: number; p: ArrayLike<number> }[];
beforeAll(() => {
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base); levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  collision = new Collision(terrain, new Bridges(base, terrain), [], []);
  ways = base.bridges as { id: number; p: ArrayLike<number> }[];
});

const height = (x: number, z: number, near: number) => collision.groundAt(x, z, near).y;

function lineOf(id: number) {
  const way = ways.find((w) => w.id === id)!;
  const pts = Array.from({ length: way.p.length / 2 }, (_, i) => [way.p[2 * i], way.p[2 * i + 1]] as const);
  const line: { s: number; x: number; z: number }[] = [];
  let s = 0;
  line.push({ s, x: pts[0][0], z: pts[0][1] });
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], len = Math.hypot(dx, dz), n = Math.max(1, Math.round(len));
    for (let k = 1; k <= n; k++) { s += len / n; line.push({ s, x: pts[i - 1][0] + dx * k / n, z: pts[i - 1][1] + dz * k / n }); }
  }
  return line;
}
function at(line: { s: number; x: number; z: number }[], s: number) {
  const i = Math.max(1, Math.min(line.length - 1, Math.round(s)));
  return line[i];
}

function worstGap(id: number, seated: boolean) {
  const line = lineOf(id), seat = roadSeat(true);
  let worst = 0;
  for (let i = 7; i < line.length - 7; i++) {
    const mid = line[i], ahead = line[Math.min(line.length - 1, i + 1)], back = line[Math.max(0, i - 1)];
    const heading = Math.atan2(ahead.x - back.x, ahead.z - back.z);
    const y = height(mid.x, mid.z, 12);
    if (seated) seatRoad(seat, mid.x, y, mid.z, heading, height);
    for (const axle of ARTIC_AXLES) {
      const x = mid.x + Math.sin(heading) * axle, z = mid.z + Math.cos(heading) * axle;
      const road = height(x, z, y + 2);
      const wheel = seated ? wheelHeight(seat, axle) : y;
      worst = Math.max(worst, Math.abs(wheel - road));
    }
  }
  return worst;
}

describe('kola MHD na nájezdech Jiráskova mostu', () => {
  for (const id of [1112129284, 172909891]) it(`nájezd ${id} drží kola do 15 cm`, () => {
    expect(worstGap(id, true)).toBeLessThan(0.15);
    const line = lineOf(id);
    let car = 0;
    for (let i = 3; i < line.length - 3; i++) {
      const mid = line[i], ahead = line[i + 1], back = line[i - 1];
      const heading = Math.atan2(ahead.x - back.x, ahead.z - back.z), y = height(mid.x, mid.z, 12);
      const front = height(mid.x + Math.sin(heading) * 1.4, mid.z + Math.cos(heading) * 1.4, y + 2);
      const rear = height(mid.x - Math.sin(heading) * 1.4, mid.z - Math.cos(heading) * 1.4, y + 2);
      const pitch = Math.atan2(front - rear, 2.8), y0 = (front + rear) / 2;
      car = Math.max(car, Math.abs(y0 + Math.sin(pitch) * 1.4 - front), Math.abs(y0 - Math.sin(pitch) * 1.4 - rear));
    }
    expect(car).toBeLessThan(0.15);
  });

  it('kloub obou článků je jeden bod a nápravy leží na 6,2 / 0,4 / −6,2', () => {
    const seat = roadSeat(true), heading = 0.7, x = -870, z = 1350;
    seatRoad(seat, x, 8, z, heading, (px, pz) => 8 + 0.08 * (px + 870) + 0.03 * (pz - 1350));
    const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
    sectionPoint(seat.sections[0], ARTIC_JOINT - ARTIC_FRONT_MID, a);
    sectionPoint(seat.sections[1], ARTIC_JOINT - ARTIC_REAR_MID, b);
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.02);
    for (const axle of ARTIC_AXLES) {
      const section = axle >= ARTIC_JOINT ? seat.sections[0] : seat.sections[1];
      const mid = axle >= ARTIC_JOINT ? ARTIC_FRONT_MID : ARTIC_REAR_MID;
      sectionPoint(section, axle - mid, a);
      const ex = x + Math.sin(heading) * axle, ez = z + Math.cos(heading) * axle;
      expect(Math.hypot(a.x - ex, a.z - ez)).toBeLessThan(0.08);
    }
  });

  it('při jízdě uvnitř a v Ultra zůstane kloubový vůz vcelku', () => {
    expect(roadUsesSections(true, true, false)).toBe(false);
    expect(roadUsesSections(true, false, true)).toBe(false);
    expect(roadUsesSections(true, false, false)).toBe(true);
    const seat = roadSeat(true, true);
    expect(seat.artic).toBe(false);
    expect(seat.rigid).toBe(true);
    seatRoad(seat, -870, 8, 1350, 0, (x, z) => 8 + 0.1 * (z - 1350));
    const front = 8 + 0.1 * 6.2, rear = 8 + 0.1 * -6.2;
    expect(Math.abs(wheelHeight(seat, 6.2) - front)).toBeLessThan(0.01);
    expect(Math.abs(wheelHeight(seat, -6.2) - rear)).toBeLessThan(0.01);
  });

  it('vodorovný vůz na nájezdu 5155da5d01 by testem neprošel', () => {
    expect(Math.max(worstGap(1112129284, false), worstGap(172909891, false))).toBeGreaterThan(0.15);
  });

  for (const [name, x, z, heading] of [
    ['Nuselské údolí', 1060, 1960, 0],
    ['Strahov', -2780, -400, 0],
    ['Barrandov', -2000, 3300, 0],
  ] as const) it(`${name}: posazený autobus není dál od povrchu než vodorovný`, () => {
    const y = height(x, z, 40);
    const seat = roadSeat(false);
    seatRoad(seat, x, y, z, heading, height);
    let seated = 0, flat = 0;
    for (const axle of [3.3, -2.6]) {
      const road = height(x + Math.sin(heading) * axle, z + Math.cos(heading) * axle, y + 2);
      seated = Math.max(seated, Math.abs(wheelHeight(seat, axle) - road));
      flat = Math.max(flat, Math.abs(y - road));
    }
    expect(seated).toBeLessThanOrEqual(flat + 0.02);
    expect(seated).toBeLessThan(0.15);
  });
});
