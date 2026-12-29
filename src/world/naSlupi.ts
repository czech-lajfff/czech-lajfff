import { BufferGeometry, Float32BufferAttribute } from 'three';
import { deckFrame } from './bridgeEdges';
import { stationHeight } from './prubeznaStation';

// Podchod Horská – Přemyslova. OSM 31527176 a 1512143743 vedou pod třemi
// kolejemi. Fotografie z východu: Wikimedia Commons, JiriMatejicek,
// File:Praha Vysehrad Na slupi podchod Horska Premyslova.jpg (jen reference).
const tracks = new Set([503195794, 503195796, 503195797]);
type Point = [number, number, number];

export function naSlupiDeck(ways: readonly { id: number; rail: boolean; p: ArrayLike<number> }[], ground: (x: number, z: number) => number) {
  const lines = ways.filter((w) => w.rail && tracks.has(w.id));
  const middle = lines.find((w) => w.id === 503195796)?.p;
  if (!middle || lines.length !== 3 || lines.some((w) => w.p.length !== 4)) return;
  const [ax, az, bx, bz] = Array.from(middle);
  const { ux, uz, length } = deckFrame(ax, az, bx, bz);
  const half = length / 2, width = 7.1, depth = 0.55;
  const at = (s: number, u: number, y: number): Point =>
    [ax + ux * (half + s) + uz * u, y, az + uz * (half + s) - ux * u];
  const land = (s: number, u: number) => {
    const [x, , z] = at(s, u, 0);
    return ground(x, z);
  };
  // DMR po 10 m sleduje v otvoru podchod. Výška desky je odhad podle
  // vyšší z obou cest a světlosti 2,6 m, nikoliv zaměřená výška kolejí.
  let high = -Infinity;
  for (let u = -7; u <= 7; u++) for (const s of [-2.5, 2.8]) high = Math.max(high, land(s, u));
  const top = high + 2.6 + depth;
  const faces: number[] = [], floor: number[] = [];
  const walls: { ax: number; az: number; bx: number; bz: number; base: number; top: number; topB: number; slopedGuard: true }[] = [];
  const quad = (a: Point, b: Point, c: Point, d: Point, walk = false) => {
    faces.push(...a, ...b, ...c, ...a, ...c, ...d);
    if (walk) floor.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  const low = (p: Point, y: number): Point => [p[0], y, p[2]];
  const wall = (a: Point, b: Point) => {
    const base = Math.min(ground(a[0], a[2]), ground(b[0], b[2])) - 0.5;
    quad(a, b, low(b, base), low(a, base));
    walls.push({ ax: a[0], az: a[2], bx: b[0], bz: b[2], base, top: a[1], topB: b[1], slopedGuard: true });
  };
  // Na koncích náspu vrátíme každou kolej přímo na terén. Příčné řezy
  // procházejí osami všech tří kolejí, kresba i kolize sdílejí trojúhelníky.
  const offsets = [-width, -5, 0, 4.8, width];
  const rows = [-44, -half, half, 44].map((s) => offsets.map((u) => at(s, u, Math.abs(s) === half ? top : land(s, u))));
  for (let i = 0; i < 3; i++) {
    const left = rows[i], right = rows[i + 1];
    for (let k = 1; k < offsets.length; k++) {
      const a = left[k - 1], b = right[k - 1], c = right[k], d = left[k];
      quad(a, b, c, d, true);
      if (i === 1) {
        const y = top - depth;
        quad(low(d, y), low(c, y), low(b, y), low(a, y));
        wall(low(d, y), low(a, y));
        wall(low(b, y), low(c, y));
      }
    }
    for (const [a, b] of [[right[0], left[0]], [left.at(-1)!, right.at(-1)!]]) {
      if (i === 1) quad(a, b, low(b, top - depth), low(a, top - depth));
      else wall(a, b);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(faces, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const deck = { ax: min.x, az: min.z, bx: max.x, bz: max.z, hw: 0, ha: top, hb: top, depth, rail: true, floorAt: stationHeight(new Float32Array(floor)) };
  return { tracks, geo, walls, deck };
}
