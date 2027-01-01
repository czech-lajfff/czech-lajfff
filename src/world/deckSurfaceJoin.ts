import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import type { Pair } from 'polygon-clipping';

type Vertex = { point: Vector3; normal: Vector3 };
type Plane = (point: Vector3) => number;
export type DeckSurface = { corners: Pair[]; height: (x: number, z: number) => number };

function split(vertices: Vertex[], distance: Plane): [Vertex[], Vertex[]] {
  const inside: Vertex[] = [], outside: Vertex[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length];
    const da = distance(a.point), db = distance(b.point);
    if (da >= 0) inside.push(a);
    else outside.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      const cut = { point: a.point.clone().lerp(b.point, t), normal: a.normal.clone().lerp(b.normal, t).normalize() };
      inside.push(cut);
      outside.push(cut);
    } else if (da === 0) outside.push(a);
  }
  return [inside, outside];
}

/** Odebere část líce uvnitř společného půdorysu. U bočnice ponechá část pod novou korunou. */
export function trimDeckFaces(geometry: BufferGeometry, covers: DeckSurface[], face: 'wall' | 'top') {
  const masks = covers.map(({ corners, height }) => {
    const area = corners.reduce((sum, [x, z], i) => {
      const [bx, bz] = corners[(i + 1) % corners.length];
      return sum + x * bz - z * bx;
    }, 0);
    const planes = corners.map(([x, z], i): Plane => {
      const [bx, bz] = corners[(i + 1) % corners.length];
      return point => Math.sign(area) * ((bx - x) * (point.z - z) - (bz - z) * (point.x - x));
    });
    if (face === 'wall') planes.push(p => p.y - height(p.x, p.z));
    return planes;
  });
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), index = geometry.getIndex();
  const positions: number[] = [], normals: number[] = [];
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const triangle = [0, 1, 2].map(j => {
      const k = index?.getX(i + j) ?? i + j;
      return { point: new Vector3().fromBufferAttribute(position, k), normal: new Vector3().fromBufferAttribute(normal, k) };
    });
    const matchesFace = triangle.every(v => face === 'wall' ? Math.abs(v.normal.y) < .4 : v.normal.y > .65);
    let remaining = [triangle];
    if (matchesFace) for (const mask of masks) {
      remaining = remaining.flatMap(polygon => {
        let inside = polygon;
        const kept: Vertex[][] = [];
        for (const plane of mask) {
          const [next, outside] = split(inside, plane);
          if (outside.length >= 3) kept.push(outside);
          inside = next;
          if (inside.length < 3) return [polygon];
        }
        return kept;
      });
    }
    for (const polygon of remaining) for (let j = 1; j + 1 < polygon.length; j++) {
      for (const { point, normal } of [polygon[0], polygon[j], polygon[j + 1]]) {
        positions.push(point.x, point.y, point.z);
        normals.push(normal.x, normal.y, normal.z);
      }
    }
  }
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('normal', new Float32BufferAttribute(normals, 3));
}
