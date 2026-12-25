import earcut from 'earcut';

type Point = { x: number; y: number };

/** Preserve building mesh indices independently of the Earcut bundled with Three.js. */
export function triangulateBuildingShape(outer: Point[], holes: Point[][]): number[][] {
  const vertices: number[] = [];
  const holeIndices: number[] = [];
  const append = (ring: Point[]) => {
    const first = ring[0], last = ring[ring.length - 1];
    if (ring.length > 2 && first.x === last.x && first.y === last.y) ring.pop();
    for (const { x, y } of ring) vertices.push(x, y);
  };
  append(outer);
  for (const hole of holes) {
    holeIndices.push(vertices.length / 2);
    append(hole);
  }
  const indices = earcut(vertices, holeIndices);
  const triangles: number[][] = [];
  for (let i = 0; i < indices.length; i += 3) triangles.push(indices.slice(i, i + 3));
  return triangles;
}
