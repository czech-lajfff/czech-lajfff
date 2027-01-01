// Spodní nábřeží využívá tutéž geometrii, mapu dlažby a prostorovou mřížku podlah jako horní zeď.
import { masarykBridgeWall, masarykSidewalk } from './quayStreet';
import { masarykLowerRoad, RASIN_LOWER_START, RASIN_LOWER_END } from './masarykLowerRoad';
import { ways, revetments } from '../data/promenadeSurvey';
import { Color } from 'three';
import type { Collision, Seg } from './Collision';
import { SMICHOV_QUAY_WIDTH, smichovQuayProfile } from './smichovQuayProfile';
import { lerp, smoothstep } from '../core/util';

export interface Vertex {
  x: number;
  z: number;
  nx: number;
  nz: number;
  s: number;
}
type P = [number, number, number];
type Quad = [P, P, P, P];
interface Access {
  toe: number;
  head: number;
  steps: number;
}
export interface Span {
  a: Vertex;
  b: Vertex;
  width?: number;
  island?: boolean;
  access?: Access;
  opening?: boolean;
  /** průchod k přístavnímu můstku */
  gate?: { postA: boolean; postB: boolean };
  /** úsek s průchodem: zábradlí končí přesně u zábradlí můstku, ne deset metrů od něj */
  fenced?: boolean;
  /** koruna se v úseku srovnává s deskou můstku (gateLevel) */
  apron?: boolean;
}
type Tiles = Map<string, Span[]>;
type Shore = (p: ArrayLike<number>, include: (x: number, z: number) => boolean) => Tiles;

export const RASIN_WIDTH = 13;

// Rozsah promenád, nikoli celý vodní polygon. Na Smetanově nábřeží je jen úzký pás.
function width(x: number, z: number) {
  if (z > 1150 && z < 2295 && x > -566 && x < -430) return RASIN_WIDTH; // Pruh vede po říční straně výtoňského limnigrafu.
  if (z > 1679 && z < 2140 && x > -767 && x < -676) return SMICHOV_QUAY_WIDTH;
  if (z < -500 && z > -666 && x > -330 && x < 340) return 15;
  if (z > 310 && z < 557 && x > -615 && x < -555) return 3;
  return 0;
}

function projection(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax,
    dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return { t, d: Math.hypot(x - ax - t * dx, z - az - t * dz) };
}
/** zpevněný břeh ostrova */
export const reinforced = (x: number, z: number) =>
  revetments.some((p) => {
    for (let i = 2; i < p.length; i += 2)
      if (projection(x, z, p[i - 2], p[i - 1], p[i], p[i + 1]).d < 7) return true;
    return false;
  });
export const between = (a: Vertex, b: Vertex, t: number): Vertex => ({
  x: a.x + (b.x - a.x) * t,
  z: a.z + (b.z - a.z) * t,
  nx: a.nx + (b.nx - a.nx) * t,
  nz: a.nz + (b.nz - a.nz) * t,
  s: a.s + (b.s - a.s) * t,
});
/** Vysoká nábřežní zeď v centru. */
export function selected(x: number, z: number) {
  // Pravý břeh: Alšovo a Dvořákovo, obě strany Novotného lávky (Vltava i náhon, po severní roh muzea), potom Smetanovo až Rašínovo.
  return (z >= -665 && z < 40 && x >= -560 && x <= 346 && z > -0.22 * x - 680)
    // Novotného lávka: souvislý obvod poloostrova (Vltava, sever pod mostem i náhon); muzeum (z = 199..231) i jez zůstávají mimo.
    || (z >= 138 && z < 199 && x > -616 && x < -594)
    || (z >= 286 && z < 2300 && x > -633 && x < -430)
    || (z >= 2300 && z < 2390 && x > -472 + (z - 2300) * 0.15 && x < -430) // k železničnímu mostu; šev obrysu napříč řekou ne
    || (z > 675 && z < 1680 && x < -730 && x > -960) // Janáčkovo
    || (x > -503 && x < 475 && z < -0.32 * x - 719 && z > -920); // Edvarda Beneše
}
/** má tu vnější břeh řeky zeď, náplavku nebo obrubu? */
export const quayed = (x: number, z: number, selected: (x: number, z: number) => boolean) =>
  selected(x, z) || !!width(x, z) || reinforced(x, z);

export function promenadeTiles(
  river: { p: ArrayLike<number>; holes?: ArrayLike<number>[] },
  shore: Shore,
  selected: (x: number, z: number) => boolean
): Tiles {
  const tiles = shore(river.p, (x, z) => quayed(x, z, selected));
  const banks: Span[] = [];
  for (const spans of tiles.values())
    for (const s of spans) {
      const m = between(s.a, s.b, 0.5);
      s.island = reinforced(m.x, m.z);
      s.width = width(m.x, m.z);
      if (s.width) banks.push(s);
    }
  const station = (x: number, z: number) => {
    let best = 30,
      result: number | undefined;
    for (const { a, b } of banks) {
      const { t, d } = projection(x, z, a.x, a.z, b.x, b.z);
      if (d < best) {
        best = d;
        result = a.s + (b.s - a.s) * t;
      }
    }
    return result;
  };
  for (const [x, z, u, v, steps] of ways) {
    const toe = station(x, z),
      head = station(u, v);
    if (toe === undefined || head === undefined || Math.abs(head - toe) < 2 || Math.abs(head - toe) > 140) continue;
    const end = head + Math.sign(head - toe) * 3;
    for (const s of banks)
      if (s.b.s > Math.min(toe, end) && s.a.s < Math.max(toe, end)) s.access = { toe, head, steps };
  }
  for (const [key, spans] of tiles)
    tiles.set(
      key,
      spans.flatMap((s) => {
        // Rozděl úsek na začátku náběhu Rašínovy zdi (z = 1626), aby líc pod předmostím Palackého mostu zůstal vodorovný.
        const loZ = Math.min(s.a.z, s.b.z), hiZ = Math.max(s.a.z, s.b.z);
        const rawCuts: number[] = [];
        if (s.width === RASIN_WIDTH && loZ < 1626 - 0.1 && hiZ > 1626 + 0.1)
          rawCuts.push(s.a.s + (s.b.s - s.a.s) * (1626 - s.a.z) / (s.b.z - s.a.z));
        if (s.width === RASIN_WIDTH && s.a.x > -528 && s.a.x < -515) {
          for (const z of [1149, 1155]) if (loZ < z - .02 && hiZ > z + .02)
            rawCuts.push(s.a.s + (s.b.s - s.a.s) * (z - s.a.z) / (s.b.z - s.a.z));
        }
        if (s.access) {
          const { toe, head } = s.access, end = head + Math.sign(head - toe) * 3;
          rawCuts.push(...[toe, head, end].filter((n) => n > s.a.s && n < s.b.s));
        }
        if (!rawCuts.length && !s.access) return [s];
        const cuts = [s.a.s, ...rawCuts.sort((a, b) => a - b), s.b.s];
        const access = s.access;
        return cuts.slice(1).map((right, i) => {
          const left = cuts[i],
            mid = (left + right) / 2;
          const at = (n: number) => between(s.a, s.b, (n - s.a.s) / (s.b.s - s.a.s));
          return {
            ...s,
            a: at(left),
            b: at(right),
            opening: access ? (mid - access.head) * (mid - (access.head + Math.sign(access.head - access.toe) * 3)) < 0 : s.opening,
            access: access && (mid - access.toe) * (mid - (access.head + Math.sign(access.head - access.toe) * 3)) < 0 ? access : undefined,
          };
        });
      })
    );
  for (const hole of river.holes ?? [])
    for (const [key, spans] of shore(hole, reinforced)) {
      // U díry míří normála shoreSpans do vody; orientujeme ji na ostrov.
      for (const s of spans) {
        s.island = true;
        for (const p of [s.a, s.b]) {
          p.nx *= -1;
          p.nz *= -1;
        }
      }
      tiles.set(key, [...(tiles.get(key) ?? []), ...spans]);
    }
  return tiles;
}

// Sjezd OSM 27764053 a přilehlá náplavka. Čtyři kostky podél a dvě napříč v jedné textuře.
const rampSetts = new Color(0x958476), lowerSetts = new Color(0x817e79), rampIron = new Color(0x3c5149);
const greySetts = new Color(0x898c8b);
const smichovSetts = new Color(0x797875);
const paving = new Color(0xb2aaa0),
  kerb = new Color(0xc3b9a7),
  stone = new Color(0x958976),
  iron = new Color(0x463d37);

// ČÚZK DMR 5G (Bpv − 185,10 m), body na volné dlažbě několik metrů před lícem.
// Pod mostem pokračuje rovina sousední náplavky. Vzorky ze stěny a střech jsou mimo profil.
const RASIN_LOWER = [
  [1635, 2.78, 2.93], [1670, 2.76, 2.98],
  [1705, 2.78, 2.95], [1735, 2.72, 2.97], [1770, 2.72, 2.87],
  [1800, 2.80, 2.94], [1830, 2.98, 3.11], [1860, 3.10, 3.26],
  [1890, 3.13, 3.32], [1930, 3.15, 3.33], [1985, 3.16, 3.36],
] as const;
/** Dolní pás je za maskou nábřeží níž než původní terénní mřížka. */
export const rasinLowerReach = (x: number, z: number, margin = 0) =>
  x > -566 - margin && x < -490 + margin && z >= RASIN_LOWER_START - margin && z < RASIN_LOWER_END + margin;

function rasinLowerLevel(z: number, wl: number, outer: number, inner: number) {
  const first = RASIN_LOWER_START, last = RASIN_LOWER_END;
  const next = Math.max(1, RASIN_LOWER.findIndex(([station]) => station >= z));
  const [a, b] = [RASIN_LOWER[next - 1], RASIN_LOWER[next]];
  const t = Math.max(0, (z - a[0]) / (b[0] - a[0]));
  // Krátké zaoblení na koncích severní spojky ponechá většinu její délky v rovnoměrném spádu.
  const northLength = 140, easing = 4;
  const u = Math.min(northLength, z - first);
  const north = (u < easing ? u * u / (2 * easing) : u > northLength - easing
    ? northLength - easing - (northLength - u) ** 2 / (2 * easing) : u - easing / 2) / (northLength - easing);
  const south = smoothstep(1885, last, z);
  const floor = (p: number, q: number) => Math.max(wl + .22, lerp(p, q, t));
  // Severo- a jižní vazbu určují řezy na hranici. Krátký přesah zaručí,
  // že i při změně sousedního terénu bude na hranici platit jeho skutečná výška.
  const tieNorth = smoothstep(first, first + 5, z);
  const tieSouth = 1 - smoothstep(last - 8, last, z);
  const connect = (old: number, surveyed: number, start: number, end: number) =>
    lerp(lerp(lerp(old, start, tieNorth), surveyed, north), lerp(old, end, tieSouth), south);
  return {
    outer: connect(outer, floor(a[1], b[1]), 3.35, 3.35),
    inner: connect(inner, floor(a[2], b[2]), 6.72, 4.39),
  };
}

export function promenadeLevels(v: Vertex, width: number, terrain: Pick<Collision['terrain'], 'heightAt' | 'waterLevelAt'>) {
  const wl = terrain.waterLevelAt(v.x - v.nx * 5, v.z - v.nz * 5);
  const { front, smichov } = quayProfile(v, width);
  // Mřížka DMR je u paty kolmá jen přibližně. Spára nad její interpolací nesmí blikat.
  const h = (d: number) => terrain.heightAt(v.x + v.nx * d, v.z + v.nz * d);
  const outer = Math.max(wl + 0.9, h(-1) + 0.14);
  const foot = Math.max(wl + 1, h(front) + 0.16);
  // U Jiráskova mostu končí dolní pás u paty svislé zdi. DMR na hraně
  // už obsahuje nájezd; jeho výškou se dlažba dolního pásu nesmí řídit.
  const jirasek = width === RASIN_WIDTH && v.x > -560 && v.x < -535
    ? Math.max(0, Math.min(1, (v.z - 1249) / 15, (1310 - v.z) / 12)) : 0;
  const inner = lerp(foot, Math.min(foot, outer + 0.28), jirasek);
  if (smichov) return {
    wl,
    outer: outer + (Math.max(outer, smichov.outer) - outer) * smichov.blend,
    inner: inner + (Math.max(inner, smichov.inner) - inner) * smichov.blend,
  };
  if (width !== RASIN_WIDTH) return { wl, outer, inner };
  if (rasinLowerReach(v.x, v.z)) return { wl, ...rasinLowerLevel(v.z, wl, outer, inner) };
  return { wl, ...masarykLowerRoad(v.x, v.z, outer, inner) };
}

export function addPromenade(
  s: Span,
  col: Collision,
  upperA: number,
  upperB: number,
  quad: (q: Quad, color: Color, uv?: number[], detail?: boolean, setts?: boolean) => void,
  floor: (t: [P, P, P]) => void,
  walls: Seg[]
) {
  const { a, b } = s,
    w = s.width ?? 0;
  if (!w && !s.island) return;
  const A = promenadeLevels(a, w, col.terrain),
    B = promenadeLevels(b, w, col.terrain),
    len = b.s - a.s;
  const frontA = quayProfile(a, w).front,
    frontB = quayProfile(b, w).front;
  const surveyFace = w === RASIN_WIDTH && Math.min(a.z, b.z) < 1800 && Math.max(a.z, b.z) > 1625;
  const point = (t: number, d: number, y: number): P => {
    const v = between(a, b, t);
    if (d > 0 && w) {
      if (surveyFace) return [
        v.x + (d / w) * lerp(a.nx * frontA, b.nx * frontB, t), y,
        v.z + (d / w) * lerp(a.nz * frontA, b.nz * frontB, t),
      ];
      d *= lerp(frontA, frontB, t) / w;
    }
    return [v.x + v.nx * d, y, v.z + v.nz * d];
  };
  const low = (t: number, d: number) =>
    lerp(lerp(A.outer, A.inner, (d + 1) / (w + 1)), lerp(B.outer, B.inner, (d + 1) / (w + 1)), t);
  const bed = (t: number) => lerp(A.wl, B.wl, t) - 0.65;
  const surface = (q: Quad, color: Color, uv: number[], setts: boolean) => {
    quad(q, color, uv, false, setts);
    floor([q[0], q[1], q[2]]);
    floor([q[0], q[2], q[3]]);
  };
  const bank = s.island;
  const edge = (t: number) =>
    bank ? Math.max(bed(t) + 1.55, col.terrain.heightAt(...xz(t, 2)) + 0.12) : low(t, -1);
  function xz(t: number, d: number): [number, number] {
    const p = point(t, d, 0);
    return [p[0], p[2]];
  }
  quad([point(0, -1, bed(0)), point(1, -1, bed(1)), point(1, -1, edge(1)), point(0, -1, edge(0))], stone, [
    a.s / 4,
    bed(0),
    b.s / 4,
    bed(1),
    b.s / 4,
    edge(1),
    a.s / 4,
    edge(0),
  ]);
  const rasinRamp = w === RASIN_WIDTH && s.access?.steps === 0;
  const band = (
    l: number,
    r: number,
    d: number,
    e: number,
    y: (t: number, d: number) => number,
    color: Color,
    scale: number
  ) => {
    const u = (t: number) => (a.s + len * t) / scale;
    const setts = color === rampSetts || color === lowerSetts;
    const across = setts ? scale / 2 : scale;
    surface([point(l, d, y(l, d)), point(r, d, y(r, d)), point(r, e, y(r, e)), point(l, e, y(l, e))], color, [
      u(l),
      d / across,
      u(r),
      d / across,
      u(r),
      e / across,
      u(l),
      e / across,
    ], setts);
  };
  band(0, 1, -1, bank ? 0.8 : -0.55, bank ? edge : low, kerb, 2.4);
  if (bank) return;
  const smichov = smichovQuayProfile((a.z + b.z) / 2, w);
  const pathColor = rasinRamp ? lowerSetts : w === RASIN_WIDTH ? greySetts : smichov ? smichovSetts : paving;
  if (w === RASIN_WIDTH) mooredBoat(a, b, A.wl, quad, walls);
  const inner = w - Math.min(w * 0.55, s.access?.steps === 0 ? 4.6 : 2.2);
  const paverScale = smichov || rasinRamp ? 0.62 : 0.95;
  band(0, 1, -0.55, inner, low, pathColor, paverScale);
  if (!s.access) band(0, 1, inner, w, low, pathColor, paverScale);
  else {
    const { toe, head, steps } = s.access;
    const frac = (t: number) => Math.max(0, Math.min(1, (a.s + len * t - toe) / (head - toe)));
    const cuts = [0, 1];
    for (let i = 1; i < steps; i++) {
      const t = (toe + ((head - toe) * i) / steps - a.s) / len;
      if (t > 0 && t < 1) cuts.push(t);
    }
    cuts.sort((x, y) => x - y);
    for (let i = 1; i < cuts.length; i++) {
      const l = cuts[i - 1],
        r = cuts[i],
        f = frac((l + r) / 2);
      const h = (t: number, d: number) =>
        lerp(low(t, d), lerp(upperA, upperB, t), steps ? Math.floor(f * steps) / steps : frac(t));
      if (rasinRamp) {
        band(l, r, inner, w, h, rampSetts, paverScale);
        // Fotografie od paty sjezdu ukazuje zábradlí na hraně rampy, nikoli u hladiny.
        // https://commons.wikimedia.org/wiki/File:Praha_-_Rašínovo_nábřeží_-_View_North.jpg
        const at = (t: number, y: number) => point(t, inner, h(t, inner) + y);
        const a0 = at(l, 0), b0 = at(r, 0);
        const strip = (t: number, u: number, y: number, z: number, thickness: number, near = false) =>
          quad([at(t, y), at(u, z), at(u, z + thickness), at(t, y + thickness)], rampIron, undefined, near);
        strip(l, r, 0.96, 0.96, 0.065);
        strip(l, r, 0.16, 0.16, 0.045);
        const length = Math.hypot(b0[0] - a0[0], b0[2] - a0[2]);
        const panels = Math.ceil(length / 1.6);
        for (let j = 0; j < panels; j++) {
          const t = lerp(l, r, j / panels), u = lerp(l, r, (j + 1) / panels);
          strip(t, Math.min(u, t + (r - l) * 0.065 / length), 0, 0, 1.04);
          strip(t, u, 0.19, 0.92, 0.04, true);
          strip(t, u, 0.92, 0.19, 0.04, true);
        }
        // Poslední sloupek na konci celé řady (ostatní patří začátku dalšího dílu).
        if (length && Math.min(Math.abs(b.s - toe), Math.abs(b.s - (head + Math.sign(head - toe) * 3))) < 0.001)
          strip(Math.max(l, r - 0.065 / length), r, 0, 0, 1.04);
        walls.push({ ax: a0[0], az: a0[2], bx: b0[0], bz: b0[2],
          base: low(l, inner), endBase: low(r, inner), top: a0[1] + 1.025, topB: b0[1] + 1.025, slopedGuard: true, id: -1 });
      } else band(l, r, inner, w, h, kerb, 1.3);
      const u = (t: number) => (a.s + len * t) / 3.15;
      quad(
        [
          point(l, inner, low(l, inner)),
          point(r, inner, low(r, inner)),
          point(r, inner, h(r, inner)),
          point(l, inner, h(l, inner)),
        ],
        smichov ? smichovSetts : stone,
        smichov ? [u(l), low(l, inner), u(r), low(r, inner), u(r), h(r, inner), u(l), h(l, inner)] : undefined
      );
      if (steps && f > 0 && f < 1) {
        const t = head > toe ? r : l;
        const next = (d: number) => lerp(low(t, d), lerp(upperA, upperB, t), (Math.floor(f * steps) + 1) / steps);
        quad(
          [point(t, inner, h(t, inner)), point(t, w, h(t, w)), point(t, w, next(w)), point(t, inner, next(inner))],
          stone
        );
      }
    }
  }
  // Litinový kruh v líci a nízké vázací pachole na koruně, oba jen v blízkém rozsahu indexu.
  // U Masarykova nábřeží jsou díly kratší než odstup od konců (1 m) a pacholata by v nich vypadla.
  const margin = a.x > -575 && a.x < -495 && a.z > 1169 && a.z < 1232 ? 0 : 1;
  for (let n = Math.ceil((a.s + margin) / 24) * 24; n < b.s - margin; n += 24) {
    const t = (n - a.s) / len,
      y = low(t, -1),
      top = low(t, -0.22), // koruna od líce stoupá, patka má stát na dlažbě
      ring = (angle: number, r: number) =>
        point(t + (Math.cos(angle) * r) / len, -1.035, y - 0.35 + Math.sin(angle) * r);
    const post = (angle: number, h: number, r: number) =>
      point(t + (Math.cos(angle) * r) / len, -0.22 + Math.sin(angle) * r, top + h);
    for (let i = 0; i < 8; i++) {
      const j = (i * Math.PI) / 4,
        k = ((i + 1) * Math.PI) / 4;
      quad([ring(j, 0.19), ring(k, 0.19), ring(k, 0.135), ring(j, 0.135)], iron, undefined, true);
      for (let m = 1; m < BOLLARD.length; m++) {
        const [h0, r0] = BOLLARD[m - 1], [h1, r1] = BOLLARD[m];
        quad([post(j, h0, r0), post(k, h0, r0), post(k, h1, r1), post(j, h1, r1)], iron, undefined, true);
      }
    }
  }
}

// Obrys litinového pacholete (výška, poloměr): patka, úzký dřík, širší hlava s vypouklým vrškem.
const BOLLARD = [[0, 0.17], [0.05, 0.16], [0.08, 0.095], [0.27, 0.085], [0.32, 0.15], [0.37, 0.155], [0.42, 0.1], [0.44, 0]] as const;

// Tři vstupy mezi mostem a prvním sjezdem. Staničení v ose z je převod uzlů
// OSM 8893041925, 8893041924 a 8893041923; šířka ostění je podle fotografie.
// Druhý údaj je dosavadní viditelná výška otvoru, měřená od dlažby v ose klenby.
const vaults = [[1635.96, 7.10], [1687.66, 4.51], [1732.37, 2.28]] as const;

/** Líc z ortofota ČÚZK [z, x]. Poslední bod prodlužuje směr u ústí sjezdu do stávající zdi. */
const RASIN_FACE = [[1625, -536.55], [1660, -533.79], [1700, -530.60],
  [1720, -529.17], [1760, -526.17], [1780, -524.82], [1800, -523.47]] as const;

function rasinFaceOffset(v: Vertex, original: number): number {
  const z = v.z + v.nz * original;
  const weight = smoothstep(1625, 1633, z) * (1 - smoothstep(1785, 1800, z));
  if (!weight) return original;
  const i = RASIN_FACE.findIndex(([station]) => station > z);
  const [[za, xa], [zb, xb]] = [RASIN_FACE[i - 1], RASIN_FACE[i]];
  const slope = (xb - xa) / (zb - za);
  const distance = (xa + (v.z - za) * slope - v.x) / (v.nx - slope * v.nz);
  return lerp(original, distance, weight);
}

export function quayProfile(v: Vertex, width: number) {
  const smichov = smichovQuayProfile(v.z, width);
  if (smichov) return { front: smichov.front, back: smichov.back, rise: 0, smichov };
  // DMR vyhlazuje téměř svislou stěnu. Líc patří k patě svahu, zadní
  // hrana koruny k ulici; konce úseku plynule navazují na starý profil.
  // Náběh musí začít až jižně od předmostí Palackého mostu (z ≥ 1626), jinak
  // zvýšená říční stěna i hrana koruny prorůstají vozovkou a kolejemi.
  const blend = width === RASIN_WIDTH ? Math.max(0, Math.min(1, (v.z - 1626) / 6.5, (1767 - v.z) / 20)) : 0;
  // U Masarykova nábřeží (OSM 203160833, w = 4,2 m) zasahovalo zábradlí i zeď až 1,33 m do vozovky.
  // Plynulé odsazení k řece drží po celé délce z ≈ 1146–1216 odstup od osy alespoň w/2 + 0,3 = 2,4 m.
  const masaryk = width === RASIN_WIDTH ? Math.max(0, Math.min(1.75, (1216 - v.z) / 17)) : 0;
  // Na úzkém poloostrově Novotného lávky (šířka 7,7–11,2 m) se protější koruny překryjí při hloubce 6,2 m.
  const back = !width && v.x > -616 && v.x < -594 && v.z >= 138 && v.z < 199 ? 6.2 : width + 7;
  const bridgeWall = width === RASIN_WIDTH && masarykBridgeWall(v)
    ? Math.max(0, Math.min(1, (v.z - 1264) / 8, (1288 - v.z) / 8)) : 0;
  // Pod větví nájezdu se líc vyhne její desce směrem k vodě.
  const originalFront = width - blend - masaryk - 3.8 * bridgeWall;
  const front = width === RASIN_WIDTH ? rasinFaceOffset(v, originalFront) : originalFront;
  const walk = width === RASIN_WIDTH && masarykSidewalk(v);
  if (walk) {
    // Asi 3 m od obrubníku k líci. Přesná šířka kamenné koruny není zaměřená.
    const widening = Math.max(0, 1 - Math.abs(v.z - 1232) / 9);
    const inset = (3.1 + 1.3 * widening) / Math.hypot(v.nx, v.nz);
    const faceBlend = Math.min(walk.blend, Math.max(0, (1272 - v.z) / 14));
    return { front: lerp(front, Math.max(0, walk.kerb - inset), faceBlend),
      back: lerp(back, walk.kerb, walk.blend), rise: 0, smichov };
  }
  return { front, back, rise: 1.8 * blend, smichov };
}

type Paint = (q: Quad, color: Color, uv?: number[]) => void;
const sandstone = new Color(0x9f8464),
  trim = new Color(0xb5a080),
  reveal = new Color(0x60564a),
  door = new Color(0x293736);

// V pásu otvoru je namísto rovné stěny nadpraží, ostění a ustoupená
// tmavá výplň. Profil se řeže i ve spoji sousedních dílů (OSM i dlaždice).
export function vaultWall(
  a: Vertex,
  b: Vertex,
  point: (t: number, d: number, h: number) => P,
  baseA: number,
  baseB: number,
  pavingA: number,
  pavingB: number,
  paint: Paint
) {
  const z = (t: number) => a.z + (b.z - a.z) * t;
  const station = (t: number) => a.s + (b.s - a.s) * t;
  const vault = vaults.find(([c]) => Math.min(a.z, b.z) < c + 2.8 && Math.max(a.z, b.z) > c - 2.8);
  const center = vault?.[0];
  const cuts = [0, 1];
  if (center !== undefined)
    for (let i = 0; i <= 8; i++) {
      const t = (center - 2.8 * Math.cos((i * Math.PI) / 8) - a.z) / (b.z - a.z);
      if (t > 0 && t < 1) cuts.push(t);
    }
  cuts.sort((l, r) => l - r);
  for (let i = 1; i < cuts.length; i++) {
    const l = cuts[i - 1],
      r = cuts[i];
    const foot = (t: number, d: number): P => {
      const p = point(t, d, 0);
      p[1] = baseA + (baseB - baseA) * t;
      return p;
    };
    const arch = (t: number) => {
      const top = Math.min(-0.52, lerp(pavingA, pavingB, t) + vault![1] - point(t, 0, 0)[1]);
      return top - 1.53 * (1 - Math.sqrt(Math.max(0, 1 - ((z(t) - center!) / 2.8) ** 2)));
    };
    const inside = center !== undefined && Math.abs(z((l + r) / 2) - center) < 2.8;
    const L = inside ? point(l, 0, arch(l)) : foot(l, 0),
      R = inside ? point(r, 0, arch(r)) : foot(r, 0);
    const topL = point(l, 0, -0.24),
      topR = point(r, 0, -0.24);
    paint([L, R, topR, topL], sandstone, [
      station(l) / 3,
      L[1],
      station(r) / 3,
      R[1],
      station(r) / 3,
      topR[1],
      station(l) / 3,
      topL[1],
    ]);
    if (!inside) continue;
    const innerL = point(l, 0.24, arch(l) - 0.22),
      innerR = point(r, 0.24, arch(r) - 0.22);
    paint([L, R, point(r, -0.09, arch(r) - 0.22), point(l, -0.09, arch(l) - 0.22)], trim);
    paint([point(l, -0.09, arch(l) - 0.22), point(r, -0.09, arch(r) - 0.22), innerR, innerL], reveal);
    paint([foot(l, 0.24), foot(r, 0.24), innerR, innerL], door);
    for (const t of [l, r])
      if (Math.abs(Math.abs(z(t) - center!) - 2.8) < 0.001)
        paint([foot(t, 0), foot(t, 0.24), point(t, 0.24, arch(t)), point(t, 0, arch(t))], reveal);
  }
}

// Vyvázaná kajutová loď u uzlu OSM 3625372993. Jedna sekce vlastní
// celé plavidlo; levobok i pravobok jsou na vodní straně obruby (d = -1).
function mooredBoat(a: Vertex, b: Vertex, level: number, paint: Paint, walls: Seg[]) {
  const z = 1649.21;
  if (!(a.z <= z && z < b.z)) return;
  const v = between(a, b, (z - a.z) / (b.z - a.z)),
    len = Math.hypot(b.x - a.x, b.z - a.z);
  const dx = (b.x - a.x) / len,
    dz = (b.z - a.z) / len;
  const p = (s: number, d: number, h: number): P => [v.x + dx * s + dz * d, level + h, v.z + dz * s - dx * d];
  const roof = new Color(0xb7b5a7);
  const hull = new Color(0x333e46),
    deck = new Color(0x9c8170),
    cabin = new Color(0xe4ddca),
    glass = new Color(0x455b60);
  const outline = [
    [-15, -4.9],
    [-11, -2.0],
    [11, -2.0],
    [14, -3.3],
    [14, -6.5],
    [11, -7.8],
    [-11, -7.8],
  ];
  // Dvě krátká úvazová lana od vazáků k nábřežní hraně.
  for (const sign of [-1, 1]) {
    const s = sign * 10,
      t = sign * 13;
    paint([p(s, -2.05, 1.17), p(t, -0.6, 1.24), p(t + 0.07, -0.6, 1.24), p(s + 0.07, -2.05, 1.17)], hull);
  }
  for (let i = 0; i < outline.length; i++) {
    const [s, d] = outline[i],
      [u, e] = outline[(i + 1) % outline.length];
    const [ax, , az] = p(s, d, 0), [bx, , bz] = p(u, e, 0);
    walls.push({ ax, az, bx, bz, base: level - 0.25, top: level + 1.15, id: -1 });
    paint([p(s * 0.96, d * 0.9 - 0.49, -0.25), p(u * 0.96, e * 0.9 - 0.49, -0.25), p(u, e, 1.15), p(s, d, 1.15)], hull);
  }
  for (const [s, u, d, e] of [
    [-15, -11, 0, 2.9],
    [-11, 11, 2.9, 2.9],
    [11, 14, 2.9, 1.6],
  ])
    paint([p(s, -4.9 - d, 1.15), p(u, -4.9 - e, 1.15), p(u, -4.9 + e, 1.15), p(s, -4.9 + d, 1.15)], deck);
  for (const d of [-7.3, -2.5]) {
    paint([p(-9, d, 1.15), p(10, d, 1.15), p(10, d, 3.15), p(-9, d, 3.15)], cabin);
    for (let s = -8; s < 9; s += 3) {
      const e = d === -7.3 ? d - 0.02 : d + 0.02;
      paint([p(s, e, 1.85), p(s + 2.55, e, 1.85), p(s + 2.55, e, 2.85), p(s, e, 2.85)], glass);
    }
  }
  for (const s of [-9, 10]) paint([p(s, -7.3, 1.15), p(s, -2.5, 1.15), p(s, -2.5, 3.15), p(s, -7.3, 3.15)], cabin);
  // Čelní okna kormidelny a dva nízké světlíky čitelné shora z mostu.
  for (const s of [-9.02, 10.02])
    for (const d of [-7, -4.8]) paint([p(s, d, 1.9), p(s, d + 2, 1.9), p(s, d + 2, 2.85), p(s, d, 2.85)], glass);
  for (const s of [-5, 2]) {
    const top = 3.48;
    paint([p(s, -6, 3.16), p(s + 3, -6, 3.16), p(s + 3, -5, top), p(s, -5, top)], glass);
    paint([p(s, -5, top), p(s + 3, -5, top), p(s + 3, -4, 3.16), p(s, -4, 3.16)], roof);
    for (const u of [s, s + 3]) paint([p(u, -6, 3.16), p(u, -4, 3.16), p(u, -5, top), p(u, -5, top)], cabin);
  }
  paint([p(-9.25, -7.55, 3.16), p(10.25, -7.55, 3.16), p(10.25, -2.25, 3.16), p(-9.25, -2.25, 3.16)], roof);
}

/** Průsečík lávky s hranou nábřeží; `wall` = přímo na hraně stojí zeď se zábradlím, ne dlažba náplavky. */
export interface QuayEdge { t: number; y: number; wall: boolean; /** sinus úhlu mezi lávkou a zdí, kolmo = 1 */ cross: number }

/** Normála uzlu obrysu z obou přilehlých stran, bez určení strany. */
function corner(p: ArrayLike<number>, i: number): { x: number; z: number } {
  const n = p.length, unit = (step: number) => {
    let a = i, b = i;
    // Uzavřený obrys opakuje první uzel, nulovou stranu přeskočí.
    do { if (step > 0) b = (b + 2) % n; else a = (a + n - 2) % n; } while (p[a] === p[b] && p[a + 1] === p[b + 1] && a !== b);
    const dx = p[b] - p[a], dz = p[b + 1] - p[a + 1], l = Math.hypot(dx, dz) || 1;
    return { x: dz / l, z: -dx / l };
  };
  const prev = unit(-1), next = unit(1), k = Math.max(0.8, 1 + prev.x * next.x + prev.z * next.z);
  return { x: (prev.x + next.x) / k, z: (prev.z + next.z) / k };
}

/** Průchod v zábradlí na koruně zdi, kde začíná přístavní můstek. */
export interface QuayGate { x: number; z: number; half: number; /** výška desky můstku na hraně zdi */ y: number }

/** Vodorovná dlažba před průchodem do hloubky (m) a délka náběhu koruny po obou jeho stranách (m). */
export const GATE_RAMP = 3.8, GATE_ROWS = [1.6, 3, 4.4, 5.7];
const GATE_STEP = 1.2;
/** Od středu průchodu je koruna rovná o kousek dál než jeho okraj, na lomu břehu leží okraj dál od středu. */
const gateFlat = (g: QuayGate) => g.half + 1.7;

/** Výška koruny v bodě u průchodu: u něj přesně podle desky můstku, dál plynulý náběh. Závisí jen na vzdálenosti, aby pásy
 * dlažby překrývající se v lomu břehu splynuly. */
export function gateLevel(v: { x: number; z: number }, y: number, gates: readonly QuayGate[]): number {
  for (const g of gates) {
    const d = Math.hypot(v.x - g.x, v.z - g.z), flat = gateFlat(g);
    if (d < flat + GATE_RAMP) return lerp(g.y, y, Math.max(0, (d - flat) / GATE_RAMP));
  }
  return y;
}

/** Vodorovná soustava vzoru dlažby: počátek na břehu, směr podél něj a poloha počátku ve staničení břehu. */
export interface PavingFrame { x: number; z: number; tx: number; tz: number; s: number }
export function pavingFrame({ a, b }: Pick<Span, 'a' | 'b'>, x = a.x, z = a.z): PavingFrame {
  const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), t = ((x - a.x) * dx + (z - a.z) * dz) / (len * len);
  return { x: a.x + dx * t, z: a.z + dz * t, tx: dx / len, tz: dz / len, s: a.s + t * len };
}
/** Celé okolí průchodu má vzor podle břehu přímo u něj: na uskočeném krátkém dílu zdi by se jinak spáry lámaly. */
export function gateFrames(spans: Iterable<Span[]>, gates: readonly QuayGate[]): PavingFrame[] {
  const best = gates.map(() => ({ d: Infinity, span: null as Span | null }));
  for (const list of spans) for (const s of list) {
    if (s.access || s.island || s.width) continue;
    gates.forEach((g, i) => {
      const { d } = projection(g.x, g.z, s.a.x, s.a.z, s.b.x, s.b.z);
      if (d < best[i].d) best[i] = { d, span: s };
    });
  }
  return best.map(({ span }, i) => (span ? pavingFrame(span, gates[i].x, gates[i].z) : { x: gates[i].x, z: gates[i].z, tx: 1, tz: 0, s: 0 }));
}

/** Vyřízne z úseků zdi průchody: v průchodu zůstane koruna, zábradlí ne. */
export function cutGates(spans: Span[], gates: readonly QuayGate[]): Span[] {
  return spans.flatMap(s => {
    if (s.access || s.island || s.width) return [s];
    const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, len = Math.hypot(dx, dz);
    const near = 0.05 / len; // kratší zbytek zdi se připojí k průchodu
    const cuts = gates.flatMap(g => {
      const t = ((g.x - s.a.x) * dx + (g.z - s.a.z) * dz) / (len * len), l = t - g.half / len, r = t + g.half / len;
      const from = l < near ? 0 : l, to = r > 1 - near ? 1 : r;
      return to - from > near && Math.abs((g.x - s.a.x) * dz - (g.z - s.a.z) * dx) / len < 1
        // Průchod přes uzel břehu tvoří víc dílů, sloupek patří jen na jeho okraje.
        ? [{ from, to, gate: { postA: l > -near, postB: r < 1 + near } }] : [];
    }).sort((p, q) => p.from - q.from);
    // Náběh koruny má krátké díly, jinak by se roztáhl na celý desetimetrový úsek.
    const ends = gates.flatMap(g => {
      const px = s.a.x - g.x, pz = s.a.z - g.z, half = (px * dx + pz * dz) / (len * len), r = gateFlat(g);
      const root = half * half - (px * px + pz * pz - r * r) / (len * len);
      return root > 0 ? [-half - Math.sqrt(root), -half + Math.sqrt(root)].filter(t => t > near && t < 1 - near) : [];
    });
    // Rozhoduje celý pás dlažby, v lomu břehu k průchodu dosáhne i zadní hrana vzdálenějšího úseku.
    const rim = [s.a, s.b, ...[s.b, s.a].map(v => { const { back } = quayProfile(v, 0); return { x: v.x + v.nx * back, z: v.z + v.nz * back }; })];
    const beside = gates.some(g => rim.some((v, i) => projection(g.x, g.z, v.x, v.z, rim[(i + 1) % 4].x, rim[(i + 1) % 4].z).d < gateFlat(g) + GATE_RAMP));
    if (!beside) return [s];
    const parts: Span[] = [];
    const add = (from: number, to: number, gate?: Span['gate']): void => {
      const cut = gate ? undefined : ends.find(t => t > from + near && t < to - near);
      if (cut !== undefined) { add(from, cut); add(cut, to); return; }
      if (!gate && (to - from) * len > GATE_STEP) { add(from, (from + to) / 2); add((from + to) / 2, to); return; }
      if (to - from < 1e-6) return;
      const a = between(s.a, s.b, from), b = between(s.a, s.b, to);
      const fenced = gates.some(g => projection(g.x, g.z, a.x, a.z, b.x, b.z).d < g.half + 1);
      parts.push({ ...s, a, b, fenced, apron: true, ...(gate && { opening: true, gate }) });
    };
    let end = 0;
    for (const c of cuts) {
      add(end, c.from);
      add(Math.max(end, c.from), c.to, c.gate);
      end = Math.max(end, c.to);
    }
    add(end, 1);
    return parts;
  });
}

/**
 * Hrana nábřeží, kterou protne lávka vedená z vody: bod, kde začíná dlažba náplavky nebo stojí zeď, a výška pochozí
 * plochy v něm. null u přirozeného břehu. Nábřeží stojí nad terénem DMR, výška terénu tu proto nestačí.
 */
export function quayCrossing(river: { p: ArrayLike<number>; holes?: ArrayLike<number>[] }, terrain: Collision['terrain'],
  ax: number, az: number, bx: number, bz: number): QuayEdge | null {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  let best: QuayEdge | null = null;
  for (const [k, p] of [river.p, ...(river.holes ?? [])].entries()) for (let i = 0; i < p.length; i += 2) {
    const x = p[i], z = p[i + 1], ex = p[(i + 2) % p.length] - x, ez = p[(i + 3) % p.length] - z;
    const det = dx * ez - dz * ex, edge = Math.hypot(ex, ez);
    if (Math.abs(det) < 1e-9 || !edge) continue;
    const t = ((x - ax) * ez - (z - az) * ex) / det, u = ((x - ax) * dz - (z - az) * dx) / det;
    if (t < 0 || t > 1 || u < 0 || u > 1 || (best && best.t <= t)) continue;
    const cx = ax + dx * t, cz = az + dz * t;
    if (k ? !reinforced(cx, cz) : !quayed(cx, cz, selected)) continue;
    const side = Math.sign(dx * ez - dz * ex);
    // Normála plynule mezi uzly jako u úseků zdi (shoreSpans): v lomu břehu na ní závisí výška koruny.
    const from = corner(p, i), to = corner(p, (i + 2) % p.length);
    const v: Vertex = { x: cx, z: cz, nx: side * lerp(from.x, to.x, u), nz: side * lerp(from.z, to.z, u), s: 0 };
    // Šířka platí pro celý díl břehu podle jeho středu, stejně jako v shoreSpans a promenadeTiles.
    const parts = Math.ceil(edge / 10), m = (Math.min(parts - 1, Math.floor(u * parts)) + 0.5) / parts;
    const w = k ? 0 : width(x + ex * m, z + ez * m), island = k > 0 || reinforced(cx, cz), wl = terrain.waterLevelAt(cx - v.nx * 5, cz - v.nz * 5);
    // Dlažba náplavky i obruba ostrova začínají metr před břehovou čárou.
    const paved = w > 0 || island;
    const y = w ? promenadeLevels(v, w, terrain).outer
      : island ? Math.max(wl + 0.9, terrain.heightAt(cx + v.nx * 2, cz + v.nz * 2) + 0.12)
      : Math.max(wl + 1.35, terrain.heightAt(cx + v.nx * quayProfile(v, w).back, cz + v.nz * quayProfile(v, w).back) + 0.08) + quayProfile(v, w).rise;
    best = { t: Math.max(0, t - (paved ? 1 / len : 0)), y, wall: !paved, cross: Math.abs(det) / (len * edge) };
  }
  return best;
}
