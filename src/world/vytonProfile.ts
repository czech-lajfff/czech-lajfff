import { RAYS } from './lampLight';
import { BufferGeometry, Float32BufferAttribute, BoxGeometry, Vector3, Quaternion } from 'three';
import type { DeckSeg } from './bridgeEdges';

// DTM Praha 2 a 5, DI 30. 11. 2026. X, střed mezi kolejemi Z, společné
// temeno kolejnic v Bpv. U Smíchova je už v kótách zahrnuté napojení.
const survey = [
  [-880, 2389.9, 198.24],
  [-870, 2382.5, 198.28],
  [-860, 2375.8, 198.32],
  [-850, 2369.9, 198.35],
  [-840, 2364.7, 198.38],
  [-830, 2359.9, 198.42],
  [-820, 2355.7, 198.42],
  [-810, 2351.9, 198.38],
  [-800, 2348.3, 198.29],
  [-780, 2342.1, 198.11],
  [-760, 2336.7, 197.93],
  [-740, 2331.5, 197.75],
  [-720, 2326.4, 197.61],
  [-700, 2321.3, 197.5],
  [-680, 2316.1, 197.42],
  [-660, 2311, 197.4],
  [-460, 2259.7, 197.4],
  [-440, 2254.5, 197.39],
  [-420, 2249.4, 197.38],
  [-400, 2244.3, 197.37],
  [-380, 2239.1, 197.36],
  [-360, 2234, 197.35],
  [-340, 2228.8, 197.35],
  [-320, 2223.6, 197.36],
  [-300, 2218.9, 197.38],
  [-280, 2214.9, 197.37],
  [-260, 2211.7, 197.32],
  [-240, 2208.6, 197.25],
  [-220, 2205.6, 197.17],
  [-200, 2203, 197.1],
  [-190, 2202.4, 197.07],
  [-180, 2202.3, 197.06],
  [-170, 2202.6, 197.04],
  [-160, 2203.3, 197.03],
  [-150, 2204.6, 197.02],
] as const;

export const vytonRails = new Set([
  4890577, 1327958386, 158905791, 1330629976, 158905793, 1327958388, 495707536, 495707537, 913808957, 27556290,
  158905792, 282400815, 282400806, 913808958, 158905801, 158905805,
]);

export const railLift = 0.12; // Transit.railGeometry
const datum = 185.1;
type Ground = (x: number, z: number) => number;
type Point = [number, number, number];

export function vytonSection(x: number) {
  let i: number = 1;
  while (i < survey.length - 1 && x > survey[i][0]) i++;
  const a = survey[i - 1],
    b = survey[i],
    t = (x - a[0]) / (b[0] - a[0]);
  return {
    z: a[1] + t * (b[1] - a[1]),
    y: a[2] + t * (b[2] - a[2]) - datum - railLift,
    half: x < -830 ? 4.7 + (-830 - x) * 0.018 : 4.7,
  };
}

// Koncový řez se naklání podle původního terénu. Každá z obou kolejí
// tak začíná ve vlastní výšce i při rozdílném příčném sklonu DMR.
function row(x: number, ground: Ground): Point[] {
  const { z, y, half } = vytonSection(x);
  if (x >= -800 && x <= -200) return [-half, -0.5, 0.5, half].map((u) => [x, y, z + u]);
  const west = x < -800;
  const end = west ? -880 : -150;
  const blend = Math.max(0, 1 - Math.abs(end - x) / (west ? 80 : 50));
  // Mezi osami je metrový pás vyrovnávající příčný rozdíl. Pod každou
  // kolejí má náběh vlastní podélný sklon i v oblouku před Smíchovem.
  const north = ground(end, west ? 2386.55 : 2201.91);
  const south = ground(end, west ? 2391.13 : 2207.65);
  const join = west ? vytonSection(-800).y : vytonSection(-200).y;
  return [-half, -0.5, 0.5, half].map((u) => {
    const h = u < 0 ? north : south;
    return [x, blend ? join + blend * (h - join) : y, z + u];
  });
}

export type VytonSpan = DeckSeg & { depth: number; floorAt: (x: number, z: number) => number | null };
type Wall = { ax: number; az: number; bx: number; bz: number; base: number; top: number };

// Násep končí před chodníky pod přejezdy. Nad Rašínovým nábřežím
// má plochá deska mělčí podhled, aby se pod něj vešla tramvaj.
const fills = [
  [-880, -826],
  [-800, -764],
  [-743, -665],
  [-238, -150],
];
const breaks = [...new Set([...survey.map((r) => r[0]), ...fills.flat(), -452, -430, -397, -373, -306, -282])].sort(
  (a, b) => a - b,
);

export function vytonDeck(ground: Ground) {
  const spans: VytonSpan[] = [],
    walls: Wall[] = [];
  const deck: BufferGeometry[] = [],
    masonry: BufferGeometry[] = [];
  let a = row(breaks[0], ground);
  for (const x of breaks.slice(1)) {
    const b = row(x, ground),
      left = a,
      ax = left[1][0],
      mid = (ax + x) / 2;
    const fill = fills.some(([lo, hi]) => mid > lo && mid < hi);
    const depth = mid < -452 && mid > -665 ? 1.26 : mid < -430 && mid > -452 ? 0.56 : 0.92;
    const points: number[] = [],
      sides: number[] = [];
    function face(out: number[], p: Point, q: Point, r: Point, s: Point) {
      out.push(...p, ...q, ...r, ...r, ...q, ...s);
    }
    const down = ([px, py, pz]: Point): Point => [px, fill ? Math.min(py - 0.2, ground(px, pz) - 0.6) : py - depth, pz];
    for (let j = 0; j < 3; j++) {
      face(points, left[j], left[j + 1], b[j], b[j + 1]);
      if (!fill) face(points, down(left[j]), down(b[j]), down(left[j + 1]), down(b[j + 1]));
      if (x === -452) face(sides, b[j + 1], down(b[j + 1]), b[j], down(b[j]));
      if (fill || ax === -430) {
        const p = left[j],
          q = left[j + 1];
        if (ax === -430 || fills.some(([lo]) => lo === ax)) face(sides, p, down(p), q, down(q));
        if (fill && fills.some(([, hi]) => hi === x)) face(sides, b[j + 1], down(b[j + 1]), b[j], down(b[j]));
      }
    }
    for (const k of [0, 3]) {
      const [p, q] = k ? [b[k], left[k]] : [left[k], b[k]];
      face(sides, p, q, down(p), down(q));
      if (fill)
        walls.push({
          ax,
          az: left[k][2],
          bx: x,
          bz: b[k][2],
          base: Math.min(down(p)[1], down(q)[1]),
          top: Math.max(p[1], q[1]),
        });
    }
    if (fill)
      for (const end of [left, b]) {
        const px = end[0][0];
        if (fills.some((pair) => pair.includes(px)) && px !== -880 && px !== -150)
          walls.push({
            ax: px,
            az: end[0][2],
            bx: px,
            bz: end[3][2],
            base: Math.min(...end.map((p) => down(p)[1])),
            top: end[1][1],
          });
      }
    function geometry(data: number[]) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(data, 3));
      g.setIndex(Array.from({ length: data.length / 3 }, (_, i) => i));
      g.computeVertexNormals();
      return g;
    }
    deck.push(geometry(points));
    masonry.push(geometry(sides));
    spans.push({
      depth,
      ax,
      az: left[1][2],
      bx: x,
      bz: b[1][2],
      ha: left[1][1],
      hb: b[1][1],
      hw: 6,
      rail: true,
      floorAt(px, pz) {
        if (px < ax || px > x) return null;
        const t = (px - ax) / (x - ax);
        const z = (j: number) => left[j][2] * (1 - t) + b[j][2] * t;
        if (pz < z(0) - 0.0002 || pz > z(3) + 0.0002) return null;
        const j = pz < z(1) ? 0 : pz < z(2) ? 1 : 2;
        // Stejná úhlopříčka jako na povrchu dvojice trojúhelníků.
        const dz = pz - z(j),
          split = (1 - t) * (left[j + 1][2] - left[j][2]);
        const slope = (r: Point[]) => (r[j + 1][1] - r[j][1]) / (r[j + 1][2] - r[j][2]);
        return (
          left[j][1] * (1 - t) + b[j][1] * t + Math.min(dz, split) * slope(left) + Math.max(0, dz - split) * slope(b)
        );
      },
    });
    a = b;
  }
  return { spans, deck, masonry, walls };
}

// Vedení v dávce zábradlí. V oblouku před Smíchovem je krok kratší.
// Příčníky mají nad nejvyšším sběračem (5,70 m) půl metru rezervy.
export function vytonWires(spans: VytonSpan[]) {
  const parts: BufferGeometry[] = [];
  function bar(a: Vector3, b: Vector3, w: number) {
    const dir = b.clone().sub(a);
    const g = new BoxGeometry(w, w, dir.length());
    g.setIndex(Array.from(g.index!.array).slice(0, 24));
    g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), dir.normalize()));
    parts.push(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
  }
  let prev: Vector3[] | undefined;
  for (const x of [
    -880, -860, -840, -820, -800, -760, -720, -680, -645, -610, -575, -540, -505, -470, -435, -400, -360, -320, -280,
    -240, -210, -180, -150,
  ]) {
    const { z, half } = vytonSection(x);
    const span = spans.find((s) => x >= s.ax && x <= s.bx)!;
    const top = span.floorAt(x, z)! + 6.32;
    const wire = [-1, 1].map((side) => {
      const pz = z + side * (x < -800 || x > -280 ? 2.45 : 1.96);
      return new Vector3(x, span.floorAt(x, pz)! + 5.73, pz);
    });
    if (prev) for (const i of [0, 1]) bar(prev[i], wire[i], 0.045);
    prev = wire;
    const arms = [-1, 1].map((side) => {
      const pz = z + side * (half - 0.18),
        tip = new Vector3(x, top, pz);
      bar(new Vector3(x, span.floorAt(x, pz)!, pz), tip, 0.12);
      return tip;
    });
    bar(arms[0], arms[1], 0.11);
    for (const p of wire) bar(p, new Vector3(x, top, p.z), 0.05);
  }
  return parts;
}

// Západní pěšiny OSM 31573056 a 31729918 pokračují po úbočí náspu.
// Východní dvouramenná schodiště mají v každém rameni vlastní šířku,
// jinak se překryjí paty a vršky o celé patro.
export function vytonWalk(id: number, ground: Ground) {
  const high = vytonSection(-550).y;
  const landing = (x: number, z: number): Point => [x, ground(x, z) + 0.035, z];
  const upper = (x: number, z: number): Point => [x, high, z];
  const steps = id === 31729916 || id === 31729917;
  const path =
    id === 31729914
      ? [landing(-693.5, 2327.4), upper(-661.5, 2317.6), upper(-452.3, 2263.8)]
      : id === 31729915
        ? [landing(-697, 2312.2), upper(-664.9, 2306.6), upper(-455.2, 2252.6), upper(-454.8, 2250)]
        : id === 31729916
          ? [landing(-453.2, 2250.1), upper(-454.1, 2243.8), upper(-455.7, 2244), upper(-454.8, 2250)]
          : [
              landing(-450.5, 2265.8),
              upper(-449.9, 2271.4),
              upper(-451.5, 2271.6),
              upper(-452.13, 2265.5),
              upper(-452.3, 2263.8),
            ];
  if (steps) path[1][1] = path[2][1] = (high + path[0][1]) / 2;
  return path.slice(1).map(([bx, hb, bz], i) => {
    const [ax, ha, az] = path[i];
    return { ax, az, ha, bx, bz, hb, hw: steps ? 0.78 : 1.12 };
  });
}

// Devět svítidel na každé lávce. Výložník vychází od vnitřního zábradlí.
// Elipsu v mapě světel omezíme na průchozí pás mezi madly.
export function vytonLights(id: number, s: ReturnType<typeof vytonWalk>[number], parts: BufferGeometry[]) {
  const dx = s.bx - s.ax,
    dz = s.bz - s.az,
    length = Math.hypot(dx, dz);
  const side = id === 31729914 ? 1 : -1;
  const nx = (-side * dz) / length,
    nz = (side * dx) / length;
  const h = 4.5,
    y = s.ha;
  const fan = new Float32Array(RAYS);
  for (let i = 0; i < RAYS; i++) {
    const a = (i * Math.PI * 2) / RAYS,
      x = Math.sin(a),
      z = Math.cos(a);
    fan[i] = 1 / Math.hypot((nx * x + nz * z) / 0.87, (nz * x - nx * z) / 12);
  }
  return Array.from({ length: 9 }, (_, i) => {
    const t = (i + 0.5) / 9,
      x = s.ax + dx * t,
      z = s.az + dz * t;
    function box(w: number, height: number, depth: number, offset: number, lift: number) {
      parts.push(
        new BoxGeometry(w, height, depth)
          .rotateY(Math.atan2(nx, nz))
          .translate(x + nx * offset, y + lift, z + nz * offset),
      );
    }
    box(0.085, h + 0.12, 0.085, -0.91, (h + 0.12) / 2);
    box(0.075, 0.075, 0.91, -0.455, h + 0.08);
    box(0.28, 0.1, 0.48, 0, h + 0.05);
    return { x, z, y, h, fan, power: 0.85, halo: 0.42, color: [1, 0.86, 0.64] as const };
  });
}
