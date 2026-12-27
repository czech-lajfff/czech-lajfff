import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { DeckSeg } from './bridgeEdges';
import { indexedRoofHeight } from './roofIndex';

// Koleje od severu k jihu, mezery mezi nimi vyplňují nástupiště.
// Koncové body kolejí i výšky přebíráme z mostů, bez změny trati.
export const stationTracks = [855312155, 855312153, 796919233, 855312149, 855312150];
type Point = [number, number, number];
type Edge = [Point, Point];
const down = ([x, y, z]: Point, depth: number): Point => [x, y - depth, z];

export function stationDeck(tracks: Map<number, DeckSeg[]>) {
  if (!stationTracks.every((id) => tracks.has(id))) return;
  const vertices: number[] = [],
    floor: number[] = [],
    ceiling: number[] = [];
  function face(a: Point, b: Point, c: Point, d: Point, hits?: number[]) {
    vertices.push(...a, ...b, ...c, ...a, ...c, ...d);
    hits?.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const lines = stationTracks.map((id) => tracks.get(id)![0]);
  const south = tracks.get(855312150)!;
  // Západní konec jižní koleje má samostatný sklon. Všechny pásy
  // rozřízneme ve stejném místě, aby mezi nimi nevznikly T-spoje.
  const bend = south[0].bx - 5928.2 + 0.212 * (south[0].bz - 2827);
  let from = -22,
    to = bend;
  // Hrana ve směru kolejí, zastřižená rovinami boků ulice.
  function edge(s: DeckSeg, offset: number, raise = 0): Edge {
    const slope = (s.bz - s.az) / (s.bx - s.ax);
    return [from, to].map((u) => {
      const dz = offset * Math.hypot(1, slope);
      const dx = (u - (s.ax - 5928.2) - 0.212 * (s.az + dz - 2827)) / (1 + 0.212 * slope);
      const t = (dx + (dz * slope) / (1 + slope * slope)) / (s.bx - s.ax);
      const y =
        s === south[0] && t > 1 && south[1]
          ? s.hb + (south[1].hb - s.hb) * Math.min(1, (dx + s.ax - s.bx) / (south[1].bx - s.bx))
          : s.ha + (s.hb - s.ha) * Math.max(0, Math.min(1, t));
      return [s.ax + dx, y + raise, s.az + slope * dx + dz];
    }) as Edge;
  }
  // Pěší pás pokračuje od hrany desky až na násep. Krajní
  // pokračování leží mimo zářez, nepodkládá sousední vlakové koleje.
  function wings(a: Edge, b: Edge) {
    for (const k of [0, 1]) {
      if (k ? to === bend : from === bend) continue;
      const along = (p: Point): Point => {
        const dx = (k ? 1 : -1) * 20;
        return [p[0] + dx, p[1], p[2] + dx * 0.167];
      };
      const l = k ? a[k] : b[k],
        r = k ? b[k] : a[k];
      const m = along(l),
        n = along(r);
      face(l, r, n, m, floor);
      face(l, m, down(m, 1), down(l, 1));
      face(n, r, down(r, 1), down(n, 1));
      face(m, n, down(n, 1), down(m, 1));
      face(down(l, 1), down(m, 1), down(n, 1), down(r, 1), ceiling);
    }
  }
  let last: Edge | undefined, bottom: Edge | undefined;
  function strip(a: Edge, b: Edge, depth: number, platform = false) {
    const c: Edge = [down(a[0], depth), down(a[1], depth)],
      d: Edge = [down(b[0], depth), down(b[1], depth)];
    face(a[0], b[0], b[1], a[1], floor);
    face(c[0], c[1], d[1], d[0], ceiling);
    if (platform) wings(a, b);
    else {
      if (from !== bend) face(a[0], c[0], d[0], b[0]);
      if (to !== bend) face(a[1], b[1], d[1], c[1]);
    }
    // Uzavíráme jen viditelný schod, nikdy dvě čela přes sebe.
    if (!last || !bottom) face(a[0], a[1], c[1], c[0]);
    else {
      if (last[0][1] !== a[0][1]) face(last[0], a[0], a[1], last[1]);
      if (bottom[0][1] !== c[0][1]) face(bottom[0], bottom[1], c[1], c[0]);
    }
    last = b;
    bottom = d;
  }
  for (const interval of [
    [-22, bend],
    [bend, 22],
  ]) {
    [from, to] = interval;
    last = bottom = undefined;
    const raised = (line: DeckSeg, off: number) => edge(line, off, 0.3);
    strip(raised(lines[0], -7), raised(lines[0], -1.75), 1, true);
    lines.forEach((s, i) => {
      if (i) {
        const lift = i === 2 || i === 4 ? 0.3 : 0;
        strip(edge(lines[i - 1], 1.75, lift), edge(s, -1.75, lift), 1, lift > 0);
      }
      // Přechodná tloušťka jen pod jižní kolejí do úpravy koridoru.
      strip(edge(s, -1.75), edge(s, 1.75), i === 4 ? 0.75 : 1);
    });
    const rim = edge(lines[4], 1.75);
    face(rim[0], down(rim[0], 0.75), down(rim[1], 0.75), rim[1]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  const floorFaces = new Float32Array(floor);
  return { geometry, floorFaces, floorAt: stationHeight(floorFaces), underside: stationHeight(new Float32Array(ceiling)) };
}

// Stejný průsečík v hlavním vlákně i ve workeru, který staví přístřešky.
export function stationHeight(points: Float32Array) {
  return (x: number, z: number) => {
    for (let i = 0; i < points.length; i += 9) {
      const h = indexedRoofHeight(points, i, x, z);
      if (h !== undefined) return h;
    }
    return null;
  };
}
