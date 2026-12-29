import { roofTriangleHeight, type RoofPoint } from './roofCollision';
import { Buf, C, KIND, RAIL_HEAD, TRAM_LIFT, roadCode, type RoadGeo } from '../roads/roadGeometry';
import { deckFrame, type DeckSeg } from './bridgeEdges';

/** Za koncem desky pokračuje ulice po terénu až o 65 cm níž.
 * První metr překryje čela souběžných desek, zbytek klesne k příčnému
 * profilu ulice. Délka pokrývá i půlkruhový přesah kolize (7 + 0,3 m). */
export function trojaApproach(s: DeckSeg, start: boolean, height: number, ground: (x: number, z: number) => number) {
  const ax = start ? s.ax : s.bx, az = start ? s.az : s.bz;
  const { ux, uz, station, offset } = deckFrame(ax, az, start ? s.bx : s.ax, start ? s.bz : s.az);
  const length = 7.5, lip = 1, hw = s.hw;
  const x = (d: number, u: number) => ax - ux * d + uz * u;
  const z = (d: number, u: number) => az - uz * d - ux * u;
  const ends = [-hw, 0, hw].map(u => ground(x(length, u), z(length, u)));
  const floorAt = (px: number, pz: number) => {
    const d = -station(px, pz), u = offset(px, pz);
    if (d < 0 || d > length || Math.abs(u) > hw) return null;
    // Stejná úhlopříčka jako ve strip: z pravého začátku na levý konec.
    const i = u < 0 ? 0 : 1, across = u / hw + 1 - i;
    const t = Math.max(0, (d - lip) / (length - lip));
    return height + t * (ends[i] - height) + Math.max(0, t + across - 1) * (ends[i + 1] - ends[i]);
  };
  const rows = ends.map((end, i) => {
    const u = (i - 1) * hw;
    return [0, lip, length].map(d => [x(d, u), (d === length ? end : height) + 0.038, z(d, u)]);
  });
  return { rows, bounds: { ax, az, bx: x(length, 0), bz: z(length, 0), hw, ha: height, hb: ends[1], floorAt } };
}

/** Horní líc se kreslí s vozovkou Pod Lisem. Pořadí vrcholů i úhlopříčka
 * odpovídají floorAt, poloha v pásu je v metrech pro asfalt a sníh. */
export function trojaAsphalt({ rows, bounds }: ReturnType<typeof trojaApproach>): RoadGeo {
  const b = new Buf(), code = roadCode(2, true, 0, false, false, KIND.carriage);
  for (const [i, row] of rows.entries()) for (const [j, [x, y, z]] of row.entries()) {
    const s = Math.hypot(x - row[0][0], z - row[0][2]);
    // Vozovka má zašedlé kamenivo a používá převod pow(2.2), most barvu #48484a v sRGB.
    // Odstín sjednotíme na hraně a během dalších 6,5 m přejdeme k barvě ulice.
    const color: typeof C.asphaltMajor = j === 2 ? C.asphaltMajor : [77, 77, 79];
    const v = b.v(x, y, z, color, (i - 1) * bounds.hw, s, bounds.hw, code, 0);
    if (i && j) {
      const a = v - row.length;
      b.idx.push(a - 1, v - 1, a, v - 1, v, a);
    }
  }
  return {
    position: new Float32Array(b.pos), color: new Uint8Array(b.col), road: new Float32Array(b.road),
    mask: new Uint8Array(b.mask), lane: new Uint16Array(b.lane), index: new Uint32Array(b.idx),
  };
}

// První uzel v ulici za každým koncem mostní koleje (t_2_-6).
// Bez směru ulice by se hlavy kolejnic minuly až o 32 cm.
const tracks = [
  { bridge: 238128781, start: true, street: 238128788, x: 1009.1, z: -2915.2 },
  { bridge: 238128781, start: false, street: 87430042, x: 1092.4, z: -2631.4 },
  { bridge: 407680624, start: true, street: 407680627, x: 1096.6, z: -2633.2 },
  { bridge: 407680624, start: false, street: 1256351692, x: 1013.3, z: -2915.9 },
];
// Navazující cesta má stejný směr jako mostní kolej, liší se tedy konec, kde se stýkají.
export const trojaStreetRails = new Map(tracks.map(t => [t.street, t.start ? 'end' : 'start'] as const));

export function trojaTrack(s: DeckSeg, id: number, start: boolean, height: number, ground: (x: number, z: number) => number) {
  const street = tracks.find(t => t.bridge === id && t.start === start);
  if (!street) return;
  const ax = start ? s.ax : s.bx, az = start ? s.az : s.bz;
  const { rows, bounds } = trojaApproach({ ...s, ax, az, bx: 2 * ax - street.x, bz: 2 * az - street.z }, true, height, ground);
  const { ux, uz } = deckFrame(ax, az, bounds.bx, bounds.bz);
  // Na mostě je hlava 7 cm nad deskou, v ulici 3 cm nad tramvajovým pásem.
  const rail = (side: number, edge: number) => rows[1].map(([x, , z], j) => {
    const u = side * (j === 2 ? 0.7175 : 0.75) + edge;
    const px = x + uz * u, pz = z - ux * u;
    const y = j === 2 ? ground(px, pz) + TRAM_LIFT + RAIL_HEAD.lift : height + 0.07;
    return [px, y, pz];
  });
  const rails = [-1, 1].map(side => [rail(side, -0.04), rail(side, 0.04)]);
  for (const row of rows) {
    row[2][1] = ground(row[2][0], row[2][2]) + TRAM_LIFT;
  }
  return { rows, bounds, rails, ux, uz };
}

/** Mezi deskami kolejí je 0,7 až 1 m. Střed kopíruje oba podélné
 * sklony a stejnou úhlopříčku jako vykreslený pás. */
export function trojaMedian(a: number[], b: number[], c: number[], d: number[]) {
  const [p, q, r, s] = [a, b, c, d].map(([x, y, z]): RoofPoint => [x, y, z]);
  return {
    ax: (a[0] + b[0]) / 2, az: (a[2] + b[2]) / 2, ha: (a[1] + b[1]) / 2,
    bx: (c[0] + d[0]) / 2, bz: (c[2] + d[2]) / 2, hb: (c[1] + d[1]) / 2,
    hw: Math.max(Math.hypot(a[0] - b[0], a[2] - b[2]), Math.hypot(c[0] - d[0], c[2] - d[2])) / 2,
    depth: 0, // mezi kolejemi je jen spojovací plocha
    floorAt: (x: number, z: number) => roofTriangleHeight(x, z, p, q, r) ?? roofTriangleHeight(x, z, q, r, s) ?? null,
  };
}

/** Stejný půdorys včetně přesahu na koncích jako při výběru mostovky v deckAt. */
export function trojaSoffit(s: DeckSeg, depth: number) {
  const axis = deckFrame(s.ax, s.az, s.bx, s.bz);
  return (x: number, z: number) => {
    const t = Math.max(0, Math.min(axis.length, axis.station(x, z)));
    if (Math.hypot(x - s.ax - t * axis.ux, z - s.az - t * axis.uz) > s.hw + 0.3) return null;
    return s.ha + (s.hb - s.ha) * t / axis.length - depth;
  };
}
