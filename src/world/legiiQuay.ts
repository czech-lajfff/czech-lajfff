import type { BufferGeometry } from 'three';

type Point = [number, number, number];
type Strip = (a: Point[], b: Point[], normals: Point[]) => BufferGeometry;
type Height = (x: number, z: number) => number;

/** Dlažba ve spáře mezi severním chodníkem mostu Legií a korunou nábřeží u divadla. */
export function legiiQuay(ground: Height, deck: Height, strip: Strip) {
  // Řezy od líce vltavské zdi k ulici. První řez leží celý pod mostovkou,
  // a jižní body dosahují až k pochozí hraně. Koruna má v tomto úseku 5,51 m.
  const sections = [
    [-604.68, 669.32, 669.4, 669.65, 671.9],
    [-604.08, 667.0, 668.06, 669.55, 671.9],
    [-602.9, 666.8, 668.06, 669.55, 671.9],
    [-601.2, 666.8, 668.06, 669.55, 671.9],
    [-599.55, 667.0, 668.06, 669.55, 671.9],
    [-598.7, 667.2, 668.06, 669.55, 671.9],
  ];
  // Nízký cíp u líce se posune za zeď, vyšší hrana dosedá pod kraj mostovky.
  const westEdge = [[-604.17, -604.37], [-603.55]];
  const rows = sections.map(([station, north, crown, joint, south], i): Point[] =>
    [north, crown, joint, south].map((z, j) => {
      const x = westEdge[i]?.[j] ?? station;
      const top = deck(x, z) - 0.02;
      const atGround = i === sections.length - 1 || (j === 0 && i > 0);
      const y = atGround ? ground(station, z) + 0.012 : j === 1 && i > 0 ? 5.506 : top;
      return [x, Math.min(top, y), z];
    }));
  const line = (j: number) => rows.map(row => row[j]);
  const up = rows.map((): Point => [0, 1, 0]);
  const top = [0, 1, 2].map(j => strip(line(j), line(j + 1), up));
  const edge = [...line(0), ...rows.at(-1)!.slice(1, -1), ...line(3).reverse(), ...rows[0].slice(1, -1).reverse()];
  const wall: BufferGeometry[] = [];
  for (let i = 0; i < edge.length; i++) {
    const a = edge[i], b = edge[(i + 1) % edge.length];
    const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
    const normal: Point = [dz / len, 0, -dx / len];
    const foot = ([x, y, z]: Point): Point => [x, y - 0.25, z];
    wall.push(strip([a, b], [foot(a), foot(b)], [normal, normal]));
  }
  // Podlaha používá stejné indexy a výšky Float32 jako vykreslený líc.
  const triangles = top.flatMap(geo => {
    const p = geo.getAttribute('position'), index = geo.index!;
    const at = (i: number): Point => {
      const v = index.getX(i);
      return [p.getX(v), p.getY(v), p.getZ(v)];
    };
    return Array.from({ length: index.count / 3 }, (_, i) => [at(i * 3), at(i * 3 + 1), at(i * 3 + 2)]);
  });
  const floorAt = (x: number, z: number): number | undefined => {
    for (const [a, b, c] of triangles) {
      const dx = b[0] - a[0], dz = b[2] - a[2], ex = c[0] - a[0], ez = c[2] - a[2];
      const det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-8) continue;
      const u = ((x - a[0]) * ez - (z - a[2]) * ex) / det;
      const v = (dx * (z - a[2]) - dz * (x - a[0])) / det;
      if (u >= -1e-5 && v >= -1e-5 && u + v <= 1 + 1e-5) return a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
    }
    return undefined;
  };
  return { floorAt, top, wall };
}
