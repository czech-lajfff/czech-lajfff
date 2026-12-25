// Osazovací plán záhonů Ultra; bez three.js, dosah čte i shader země (groundPatch.ts).
import type { AreaRec } from '../../../data/types';
import { mulberry32, pointInRing } from '../../../core/util';
import { closeNotches } from '../../bedShape';
import { GROUND_MATERIAL } from '../../groundMaterialMask';

/** dosah rostlin od kamery (m) */
export const BED_REACH = 60;
/** rozteč rostlin (m) */
const STEP = 0.3;
/** dlaždice světa (m) a přesah, se kterým jsou v ní plochy oříznuté */
const TILE = 500, OVERLAP = 2;
/** leží hrana na řezu dlaždice? */
const cut = (a: number, b: number): boolean => a === b && Math.abs(Math.abs(a - Math.round(a / TILE) * TILE) - OVERLAP) < 0.01;

/** hranice pásů od okraje záhonu (m): nízký lem, střední pás, vyšší střed */
const BAND_TO = [0.5, 1.5, Infinity];

/** jeden pás: výška rostliny (m) a barvy květů, které se v něm střídají rostlinu po rostlině */
export interface Band { tall: number; colors: string[] }
/** osázení celého záhonu od lemu do středu */
export type Scheme = [Band, Band, Band];
const b = (tall: number, ...colors: string[]): Band => ({ tall, colors });

/** Osázení podle ročního období; barvy a výšky odpovídají běžným letničkám a dvouletkám, ne konkrétním parkům. */
export const SCHEMES: Record<'spring' | 'summer' | 'autumn', Scheme[]> = {
  // macešky a pomněnky v lemu, narcisy a tulipány uprostřed
  spring: [
    [b(0.16, '#f2c62e', '#5b3a8e'), b(0.34, '#c8202c'), b(0.4, '#f3d23a')],
    [b(0.17, '#6f8fd0'), b(0.36, '#f0a7bd', '#f4efe6'), b(0.4, '#8e3f8a')],
    [b(0.16, '#f4efe6'), b(0.34, '#f3d23a', '#f4efe6'), b(0.42, '#e2662a', '#c8202c')],
    [b(0.16, '#5b3a8e', '#f4efe6'), b(0.34, '#e58aa8'), b(0.42, '#f4efe6')],
  ],
  // begonie, šalvěje, aksamitníky, petúnie a vyšší cinie
  summer: [
    [b(0.2, '#f1eee4'), b(0.3, '#e8892a'), b(0.48, '#e06a2c')],
    [b(0.18, '#4d5cb4'), b(0.32, '#f1eee4', '#f0b9c8'), b(0.5, '#d9487a')],
    [b(0.2, '#f0b9c8', '#f1eee4'), b(0.34, '#5a4aa0'), b(0.52, '#8a5bb0', '#6f78c4')],
    [b(0.2, '#c3262b'), b(0.3, '#f0c12f'), b(0.5, '#c3262b')],
    [b(0.18, '#6f78c4', '#f1eee4'), b(0.3, '#c3262b'), b(0.5, '#f1eee4', '#f0b9c8')],
  ],
  // vřes v lemu, chryzantémy a rozchodník
  autumn: [
    [b(0.2, '#a04f86', '#efe6e2'), b(0.3, '#d99a24'), b(0.36, '#8e2f2a')],
    [b(0.2, '#efe6e2'), b(0.3, '#8f4a7c'), b(0.38, '#b35a7a')],
    [b(0.18, '#b8772a'), b(0.3, '#8e2f2a', '#c0622a'), b(0.36, '#d9a93a')],
  ],
};

/** Záhony v okruhu asi 120 m mají společné osázení, jinde jiné. `day` = den v roce. */
export function schemeFor(x: number, z: number, day: number): Scheme {
  const list = SCHEMES[day < 142 ? 'spring' : day < 263 ? 'summer' : 'autumn'];
  const h = Math.imul(Math.floor(x / 120) * 73856093 ^ Math.floor(z / 120) * 19349663, 0x9e3779b1) >>> 16;
  return list[h % list.length];
}

/** Osázení záhonu; díly rozříznuté hranicí dlaždice ho berou podle id plochy, aby se nelišily. */
export function bedScheme(a: Pick<AreaRec, 'id' | 'p'>, x: number, z: number, day: number): Scheme {
  for (let i = 0; i < a.p.length; i += 2) {
    const j = (i + 2) % a.p.length;
    if (cut(a.p[i], a.p[j]) || cut(a.p[i + 1], a.p[j + 1])) return schemeFor((Math.abs(a.id) % 4096) * 120, 0, day);
  }
  return schemeFor(x, z, day);
}

/** rostliny záhonu po čtyřech: x, z, pás, náhoda 0–1 */
export function plantBed(a: Pick<AreaRec, 'id' | 'p' | 'holes'>): Float32Array {
  const p = closeNotches(a.p), rings = [p, ...(a.holes ?? [])], rnd = mulberry32((Math.abs(a.id) % 100_003) + 7), out: number[] = [];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  // velký záhon (celý park jako jediná plocha) řidčeji
  const step = STEP * Math.max(1, Math.sqrt(((x1 - x0) * (z1 - z0)) / 400));
  for (let z = z0 + step / 2, row = 0; z < z1; z += step, row++) for (let x = x0 + (row % 2 ? step : step / 2); x < x1; x += step) {
    const px = x + (rnd() - 0.5) * step * 0.4, pz = z + (rnd() - 0.5) * step * 0.4, r = rnd();
    if (!pointInRing(px, pz, p) || a.holes?.some((h) => pointInRing(px, pz, h))) continue;
    const d = Math.min(...rings.map((q) => edgeDistance(q, px, pz)));
    if (d > 0.1) out.push(px, pz, BAND_TO.findIndex((to) => d < to), r);
  }
  return Float32Array.from(out);
}

function edgeDistance(p: ArrayLike<number>, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    // záhon rozříznutý hranicí dlaždice nemá v řezu okraj
    if (cut(p[i], p[j]) || cut(p[i + 1], p[j + 1])) continue;
    const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], l = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l));
    best = Math.min(best, Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t));
  }
  return best;
}

/**
 * Podíl záhonu v rozmazaném okraji malované země. Textura míchá značkovou fialovou s okolím a shader terénu pozná jen
 * skoro čistou, takže kolem záhonu zůstával fialový lem. Trávník: poloha na úsečce tráva – záhon; jinde převaha červené a modré.
 */
export const bedEdgeGlsl = (bed: string): string => `
float bedEdge(vec3 c) {
  const vec3 lawn = vec3(0.187, 0.366, 0.084);
  vec3 way = ${bed} - lawn, d = c - lawn;
  float t = dot(d, way) / dot(way, way);
  float onLawn = smoothstep(0.26, 0.45, t) * (1.0 - smoothstep(0.03, 0.06, length(d - way * t)));
  float purple = smoothstep(0.0, 0.05, 0.5 * (c.r + c.b) - c.g) * smoothstep(0.26, 0.34, c.b / max(c.r, 0.01));
  return max(onLawn, purple);
}
// Slabší příměs záhonu v trávníku shader nepoznal jako zeleň a kolem půdy nechal světlý obrys; tráva teď sahá až k půdě.
vec3 bedLawn(vec3 c) {
  const vec3 lawn = vec3(0.187, 0.366, 0.084);
  vec3 way = ${bed} - lawn, d = c - lawn;
  float t = dot(d, way) / dot(way, way);
  return c - way * max(t, 0.0) * (1.0 - smoothstep(0.45, 0.6, t)) * (1.0 - smoothstep(0.03, 0.06, length(d - way * t)));
}
// Sama barva nestačí: stejně vychází i okraj antuky a gumových hřišť. Rozmazání sahá asi texel (z dálky pixel) od záhonu v masce.
bool bedNear(vec2 uv, vec2 pixel) {
  vec2 at = uv * vec2(textureSize(uMaterialMask, 0)), px = clamp(pixel * vec2(textureSize(uMaterialMask, 0)), 1.0, 8.0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
    if (surfaceIdAt(clamp(ivec2(at + vec2(i, j) * px), ivec2(0), textureSize(uMaterialMask, 0) - 1)) == ${GROUND_MATERIAL.bed}) return true;
  return false;
}
`;
