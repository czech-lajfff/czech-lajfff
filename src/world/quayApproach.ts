import { BufferGeometry, Float32BufferAttribute, MathUtils } from 'three';
import { deckFrame, type DeckSeg } from './bridgeEdges';

type Point = { x: number; y: number; z: number; depth: number };
type Row = [Point, Point];
type Triangle = [Point, Point, Point];
type Height = (x: number, z: number) => number;

/** Dlažba opěry a bočního náběhu sdílejí hranu. Vnitřní styk nemá svislé čelo. */
export function quayApproach(main: DeckSeg, side: Pick<DeckSeg, 'ax' | 'az' | 'bx' | 'bz' | 'hw'>, ground: Height) {
  const axis = deckFrame(main.ax, main.az, main.bx, main.bz);
  const wing = deckFrame(side.ax, side.az, side.bx, side.bz);
  const rim = (s: number, offset: number): Point => {
    const x = main.ax + axis.ux * s + axis.uz * offset;
    const z = main.az + axis.uz * s - axis.ux * offset;
    const end = s === axis.length;
    const y = end ? ground(x, z) + 0.018 : MathUtils.lerp(main.ha, main.hb, s / axis.length);
    return { x, z, y, depth: end ? 0.025 : 0.32 };
  };
  const rows: Row[] = [0, 1.55, axis.length].map(s => [rim(s, main.hw), rim(s, -main.hw)]);
  const stem: Row = [rows[1][0], rows[2][0]];
  const wingRow = (t: number, y?: number, widen = 0): Row => {
    const corner = (offset: number) => {
      const x = side.ax + wing.ux * t + wing.uz * offset;
      const z = side.az + wing.uz * t - wing.ux * offset;
      return { x, z, y: y ?? ground(x, z) + 0.018, depth: y === undefined ? 0.025 : 0.32 };
    };
    return [corner(side.hw + widen), corner(-side.hw)];
  };
  // Koruna u z = 857,6 má přibližně 5,30 m. Dlažba tam dojde k líci kamene
  // a poslední díl se zapustí pod korunu. Na říční straně přidáme šířku až za zábradlím.
  const shoulder = wingRow(wing.length * 0.67, 5.29, 0.75);
  // Rozšíření vyplní roh u paty parapetu i prohlubeň mezi náběhem a uliční dlažbou.
  const apron: Row = [
    { x: -543.57, z: 859.32, y: 5.43, depth: 0.18 },
    { x: -539.56, z: 858.38, y: ground(-539.56, 858.38) + 0.018, depth: 0.025 },
  ];
  const end = wingRow(wing.length);
  const triangles: Triangle[] = [];
  const face = (a: Row, b: Row) => {
    triangles.push([a[0], a[1], b[1]], [a[0], b[1], b[0]]);
  };
  for (let i = 1; i < rows.length; i++) face(rows[i - 1], rows[i]);
  face(stem, apron);
  face(apron, shoulder);
  face(shoulder, end);

  const top: number[] = [];
  const wall: number[] = [];
  // Nová dlažba sedí na stávajícím nábřeží, má jen vlastní okraj a podhled.
  const foot = (p: Point) => ({ ...p, y: p.y - p.depth });
  const append = (out: number[], ...points: Point[]) => {
    for (const p of points) out.push(p.x, p.y, p.z);
  };
  for (const [a, b, c] of triangles) {
    const normalY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    const first = normalY > 0 ? b : c, second = normalY > 0 ? c : b;
    append(top, a, first, second);
    append(wall, foot(a), foot(second), foot(first));
  }
  const outline = [
    rows[0][0], rows[0][1], rows[1][1], rows[2][1], stem[1],
    apron[1], shoulder[1], end[1], end[0], shoulder[0], apron[0], stem[0],
  ];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    append(wall, a, foot(a), foot(b), a, foot(b), b);
  }
  const geometry = (positions: number[]) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setIndex(Array.from({ length: positions.length / 3 }, (_, i) => i));
    g.computeVertexNormals();
    return g;
  };

  const floorAt = (x: number, z: number): number | null => {
    for (const [a, b, c] of triangles) {
      const dx = b.x - a.x, dz = b.z - a.z, ex = c.x - a.x, ez = c.z - a.z;
      const det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-8) continue;
      const u = ((x - a.x) * ez - (z - a.z) * ex) / det;
      const v = (dx * (z - a.z) - dz * (x - a.x)) / det;
      if (u >= -1e-5 && v >= -1e-5 && u + v <= 1 + 1e-5) return a.y + u * (b.y - a.y) + v * (c.y - a.y);
    }
    return null;
  };
  return { floorAt, top: geometry(top), wall: geometry(wall) };
}
