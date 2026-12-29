import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { Point } from '../roads/platformProfile';
import type { DeckSeg } from './bridgeEdges';
import { RAISED_GRID } from './raisedRoads';
import { buildRoofIndex } from './roofIndex';
import { stefanikLanding } from './stefanikLanding';

// Osou DI 1000414312248 k první obrátce, další ramena podle OSM 904256664 a 904256666.
// Horní a dolní průřez prvního ramene podle ZPS 500186. Druhá obrátka a počet stupňů
// jsou návrh pro návaznost na chodník v DMR. Pořadí hran při sestupu zůstává stejné.
type Row = readonly [Point, Point, number];

export function stefanikStairs(top: number, datum: number, bottom: number) {
  const first = 193.12 - datum, second = 191.45 - datum;
  const rows: Row[] = [
    [stefanikLanding[8], stefanikLanding[7], top],
    [[406.64, -864.22], [408.51, -864.71], first],
    [[406.43, -864.47], [407.64, -865.96], first],
    [[406.05, -864.42], [404.75, -865.98], first],
    [[405.96, -864.11], [403.77, -863.95], first],
    [[406.35, -860.54], [404.47, -860.25], second],
    [[405.96, -859.13], [404.42, -860.10], second],
    [[404.62, -858.40], [404.29, -860.08], second],
    [[402.92, -858.67], [404.15, -860.14], second],
    [[402.43, -859.85], [404.10, -860.20], second],
    [[401.86, -863.33], [403.58, -863.62], bottom],
  ];
  const guards: DeckSeg[] = [], positions: number[] = [], faces: number[] = [];
  type XYZ = [number, number, number];
  const quad = (a: XYZ, b: XYZ, c: XYZ, d: XYZ) => positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    for (const k of [0, 1] as const) {
      const [ax, az] = a[k], [bx, bz] = b[k];
      guards.push({ ax, az, bx, bz, ha: a[2], hb: b[2], hw: 0.1 });
    }
    const count = Math.max(1, Math.ceil((a[2] - b[2]) / 0.175));
    const point = (side: 0 | 1, step: number, h: number): XYZ => [
      a[side][0] + (b[side][0] - a[side][0]) * step / count, h,
      a[side][1] + (b[side][1] - a[side][1]) * step / count,
    ];
    for (let j = 0; j < count; j++) {
      const level = (step: number) => a[2] + (b[2] - a[2]) * step / count;
      const y = level(j), next = level(j + 1);
      const l = point(0, j, y), r = point(1, j, y), u = point(0, j + 1, y), v = point(1, j + 1, y);
      faces.push(...l, ...r, ...v, ...l, ...v, ...u);
      quad(l, r, v, u);
      if (next < y) quad(u, v, point(1, j + 1, next), point(0, j + 1, next));
      const bl = point(0, j, y - 0.24), br = point(1, j, y - 0.24);
      const bu = point(0, j + 1, next - 0.24), bv = point(1, j + 1, next - 0.24);
      quad(bl, bu, bv, br);
      quad(l, u, bu, bl);
      quad(r, br, bv, v);
    }
  }
  const mesh = new BufferGeometry();
  mesh.setAttribute('position', new Float32BufferAttribute(positions, 3));
  mesh.setIndex(Array.from({ length: positions.length / 3 }, (_, i) => i));
  mesh.computeVertexNormals();
  const floor = new Float32Array(faces);
  return { mesh, guards, raised: { faces: floor, index: buildRoofIndex(floor, RAISED_GRID) } };
}
