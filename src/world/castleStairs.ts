import { lerp } from '../core/util';
import { stairPath, type StairHeight, type StairProfile, type StairRange, type StairVertex } from './stairPath';

// Staré zámecké schody. Vrcholy osy z dlaždic OSM v přesnosti jejich Float32 souřadnic.
export const CASTLE_STAIR_WAY = 24984375;
const axis = [[-901.7, -523.3], [-913.4, -519.2], [-950.1, -515.2], [-980, -513.2], [-1003.7, -509.8],
  [-1036.2, -499.2], [-1052.3, -494.5], [-1059.1, -493.1], [-1091, -485.4]].map(([x, z]) => [Math.fround(x), Math.fround(z)] as const);
const normalHalfWidth = 2.1;
// Roh domu 31931083 je v 83,1 m jen 1,98 m od osy. Ponecháme místo
// pro parapet (36 cm), přesah koruny a okraj střechy. Osa OSM se nemění.
export const castlePath = stairPath(axis, [
  [0, .66], [6, normalHalfWidth], [71, normalHalfWidth], [81, 1.4], [84, 1.4],
  [90, normalHalfWidth], [185, normalHalfWidth], [193.94, .66],
]);
const { point, length, halfWidth, pieces } = castlePath;

// Počet stupňů podle ČRo (https://plzen.rozhlas.cz/k-prazskemu-hradu-muzete-vystoupat-po-starych-i-novych-zameckych-schodech-8874228). Rozdělení do ramen a šířka jsou odhad.
// DMR stoupá o 31, 5 m. Vedle stupňů se proto mírně zvedají i dlážděné přístupy k podestám.
export function buildCastleStairs(height: StairHeight): StairProfile {
  const profile: StairProfile = { surfaces: [], edges: [] };
  const crest = (s: number) => Math.max(...[-1, 0, 1].map(side => height(...point(s, side * halfWidth(s)))));
  const add = (kind: 'approach' | 'landing' | 'tread', start: number, end: number, low: number, high: number) =>
    profile.surfaces.push({ kind, start, end, low, high });
  let start = 0, low = crest(0) + .15;
  for (let i = 0; i < 11; i++) {
    const end = 12 + i * (length - 22) / 10;
    const foot = end - 7, high = crest(end) + .32;
    const base = Math.max(low, crest(foot) + .22, high - 11 * .165);
    if (i === 0) {
      const first = crest(2) + .28;
      add('approach', start, 2, low, first);
      profile.edges.push({ start, end: 2, low, high: first });
      start = 2;
      low = first;
    }
    add('approach', start, foot, low, base);
    profile.edges.push({ start, end: foot, low, high: base });
    for (let j = 0; j < 11; j++) {
      const y = lerp(base, high, (j + 1) / 11);
      add('tread', foot + j * .5, foot + (j + 1) * .5, y, y);
    }
    add('landing', end - 1.5, end, high, high);
    profile.edges.push({ start: foot, end: end - 1.5, low: base, high }, { start: end - 1.5, end, low: high, high });
    start = end;
    low = high;
  }
  const top = crest(length) + .05;
  add('approach', start, length, low, top);
  profile.edges.push({ start, end: length, low, high: top });
  return profile;
}

const wallHeight = (side: number) => side < 0 ? 3.65 : .92;
export function castleWalls(profile: StairProfile, [first, last]: StairRange) {
  return profile.edges.flatMap(span => pieces(span, first, last).flatMap(({start, end, low, high}) => [-1, 1].map(side => {
    const u = (s: number) => side * halfWidth(s);
    const [ax, az] = point(start, u(start)), [bx, bz] = point(end, u(end));
    return { ax, az, bx, bz, base: low - 3, endBase: high - 3, top: low + wallHeight(side), topB: high + wallHeight(side), side, start, end, low, high };
  })));
}

type Finish = 'plaster' | 'stone' | 'iron' | 'glass';
export function castleWallFaces(profile: StairProfile, range: StairRange, emit: (kind: Finish, points: StairVertex[]) => void) {
  const vertex = (s: number, u: number, y: number) => {
    const [x, z] = point(s, u);
    return { x, z, y, s, u };
  };
  // Uzavřený pás mezi dvěma svislými řezy, včetně čel na volných koncích.
  function beam(kind: Finish, a: number, b: number, u: number, v: number, y: number, yy: number, h: number, caps = true) {
    // Příčné souřadnice jsou vztažené k běžné šířce, na obou koncích sledují zúžení.
    const at = (s: number, offset: number, level: number) => vertex(s, offset + Math.sign(offset) * (halfWidth(s) - normalHalfWidth), level);
    const row = (dy: number) => [at(a, u, y+dy), at(b, u, yy+dy), at(b, v, yy+dy), at(a, v, y+dy)];
    const p = row(0), q = row(h);
    emit(kind, q);
    emit(kind, [...p].reverse());
    for (let i = 0; i < 4; i++) {
      if (!caps && (i === 1 && b < length || i === 3 && a > 0)) continue;
      const j = (i+1)%4;
      emit(kind, [p[i], p[j], q[j], q[i]]);
    }
  }
  for (const {start:a, end:b, side, top:y, topB:yy} of castleWalls(profile, range)) {
    const u = side < 0 ? -2.46 : 2.1;
    beam('plaster', a, b, u, u+.36, y-6, yy-6, 5.88, false);
    beam('stone', a, b, u-.035, u+.395, y-.12, yy-.12, .12, false);
    if (side > 0) {
      beam('iron', a, b, 2.115, 2.185, y+.13, yy+.13, .07, false);
      for (let i = 0, n = Math.ceil((b-a)/2.5); i < n; i++) {
        const t = (i+.5)/n, s = lerp(a, b, t), level = lerp(y, yy, t);
        beam('iron', s-.02, s+.02, 2.13, 2.17, level-.01, level-.01, .16);
      }
    }
  }
  for (const e of profile.surfaces) {
    if (e.kind !== 'landing') continue;
    const s = e.start+.75, y = e.high+2.55;
    if (s < range[0] || s >= range[1]) continue;
    beam('iron', s-.035, s+.035, -2.14, -1.47, y+.57, y+.57, .07);
    beam('iron', s-.03, s+.03, -1.61, -1.55, y+.37, y+.37, .22);
    beam('iron', s-.2, s+.2, -1.78, -1.38, y+.32, y+.32, .08);
    beam('glass', s-.14, s+.14, -1.72, -1.44, y, y, .32);
    beam('iron', s-.17, s+.17, -1.75, -1.41, y-.07, y-.07, .07);
  }
}
