// Pata košů a kontejnerů z OSM na nerovné zemi: stojí svisle a nikde nevisí ve vzduchu.
import * as THREE from 'three';
import type { AreaRec, RoadRec } from '../data/types';
import { AREA_COLORS, GROUND_COLOR } from '../world/groundPaint';
import { groundSurfaceStyle, GROUND_SURFACE_COLORS } from '../world/groundSurface';
import { box } from '../physics/propModels';
import { FURN_FOOT, PLINTH_MAX, PLINTH_OVER, plinthGround } from './furnitureFoot';
import type { FurnKind, FurnMesh } from './furnitureModels';
import { walkLift } from './walkLift';

/** patka sloupku koše v modelu: posun od středu dozadu a polovina strany (m) */
const POST = { back: 0.31, half: 0.08 };
/** podesta kontejnerů: zapuštění pod nejnižší roh, převýšení, od kterého se staví, a šířka obrubníku kolem dlažby (m) */
const PLINTH = { sunk: 0.1, from: 0.15, rim: 0.1 };
/** přístřešek: o kolik smí zem vystoupit nad podlahu a od jaké mezery pod ní se prodlouží sloupky (m) */
const SHELTER_FIT = { up: 0.15, down: 0.05 };

/**
 * Výška, na které kus stojí, nejnižší zem pod ním a výška podesty pod kontejnery nebo sloupku pod košem (0 = bez ní). `lift` = o kolik je
 * povrch nad terénem (`walkLift`): kontejnery stojí na chodníku, a kde ho ulice nemá, na podestě stejné výšky. `ground` = zem
 * přímo v bodě, bez dosahu na sousední chodník (pro přístřešek).
 */
export function furnitureBase(kind: FurnKind, x: number, z: number, h: number, height: (x: number, z: number) => number, lift?: (x: number, z: number) => number, ground = height): { y: number; low: number; plinth: number; hidden?: boolean } {
  const y = height(x, z);
  if (kind === 'shelter') {
    // podlahu přístřešek nemá: zem smí kousek vystoupit mezi sloupky. Na prudším svahu se zvedne, aby lavička neutonula, a kde
    // je zem níž, dolů pokračují sloupky a nohy lavičky.
    const { top, low } = plinthGround(x, z, h, ground, 0, kind), floor = Math.max(y, top - SHELTER_FIT.up);
    return { y: floor, low: Math.min(y, low), plinth: floor - low > SHELTER_FIT.down ? Math.ceil((floor - low + PLINTH.sunk) * 20) / 20 : 0 };
  }
  if (kind === 'waste_basket') {
    // koš visí na sloupku: patka zapuštěná až pod svůj nejnižší roh
    const { back, half } = POST, c = Math.cos(h), s = Math.sin(h), at = (u: number, v: number) => height(x + u * c + v * s, z - u * s + v * c);
    const low = Math.min(y, at(-half, -back - half), at(half, -back - half), at(-half, -back + half), at(half, -back + half));
    // na chodníku o kus výš a sloupek pokračuje k terénu, kdyby tu ulice chodník neměla
    const up = lift?.(x, z) ?? 0;
    return { y: low + up, low, plinth: up && Math.ceil((up + PLINTH.sunk) * 20) / 20 };
  }
  if (kind === 'recycling') {
    const surface = lift ? (px: number, pz: number) => height(px, pz) + lift(px, pz) : height, walk = plinthGround(x, z, h, surface, 0);
    const flat = walk.top - walk.low <= PLINTH.from, over = flat ? 0 : PLINTH_OVER, { low } = plinthGround(x, z, h, height, over);
    // téměř na rovině stojí přímo na povrchu; jinak hrana nejvýš PLINTH_MAX a na prudším svahu je podesta horní stranou v zemi
    const top = flat ? walk.low : Math.min(walk.top, plinthGround(x, z, h, surface, over).low + PLINTH_MAX);
    // na rovném chodníku podesta není: jen skrytý sokl pod nádobami, kdyby ulice na té straně chodník neměla
    if (!flat || top - low > 0.05) return { y: top, low, plinth: Math.ceil((top - low + PLINTH.sunk) * 20) / 20, hidden: flat };
    return { y: top, low, plinth: 0 };
  }
  return { y, low: y, plinth: 0 };
}

/** barva chodníku (`roads/roadGeometry.ts`); na zeleni a hřbitově je podesta z betonu */
const WALK_COLOR = '#a29c93', CONCRETE = '#96938b';
const GREEN = new Set<AreaRec['k']>(['park', 'grass', 'forest', 'cemetery', 'orchard', 'scrub', 'vineyard', 'allotments', 'flowerbed']);

function inside(p: ArrayLike<number>, x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  }
  return hit;
}

/** barva povrchu, na kterém podesta leží: chodník, dlažba náměstí, parkoviště nebo holá zem */
export function plinthColor(areas: readonly AreaRec[], roads: readonly RoadRec[], x: number, z: number): string {
  if (walkLift(roads, x, z)) return WALK_COLOR;
  const here = areas.filter((a) => inside(a.p, x, z) && !a.holes?.some((o) => inside(o, x, z)));
  if (here.some((a) => GREEN.has(a.k))) return CONCRETE;
  // celé náměstí (plaza) je jen podklad konkrétnějších ploch
  const a = here.find((q) => q.k !== 'plaza') ?? here[0], style = a && groundSurfaceStyle(a);
  return style ? (style === 'grass' ? CONCRETE : GROUND_SURFACE_COLORS[style]) : (a && AREA_COLORS[a.k]) || GROUND_COLOR;
}

/** pokračování sloupku koše pod povrch */
const posts = new Map<number, FurnMesh>();
export function postMesh(depth: number): FurnMesh {
  let m = posts.get(depth);
  if (!m) {
    const g = box(POST.half, depth, POST.half, 0, -depth / 2, -POST.back, '#1d2621'), a = (n: string) => g.getAttribute(n).array as Float32Array;
    posts.set(depth, m = { pos: a('position'), nrm: a('normal'), col: a('color'), verts: g.getAttribute('position').count, glass: null });
  }
  return m;
}

/** sloupky přístřešku a nohy jeho lavičky (furnitureModels) pokračující pod podlahu: [x, z, šířka, hloubka] */
const SHELTER_LEGS = [[-1.95, -0.68, 0.07, 0.07], [0, -0.68, 0.07, 0.07], [1.95, -0.68, 0.07, 0.07], [-1.95, 0.62, 0.07, 0.07], [1.95, 0.62, 0.07, 0.07],
  [-1.4, -0.48, 0.05, 0.3], [0.4, -0.48, 0.05, 0.3]] as const;
/** hrubý model z dálky nemá sloupky ani lavičku: opory jen v rozích a sahají do jeho stěn (panel začíná 20 cm nad zemí) */
const SHELTER_FAR_LEGS = [[-1.95, -0.68, 0.07, 0.07], [1.95, -0.6, 0.07, 0.07], [-1.95, 0.6, 0.07, 0.07], [1.95, 0.54, 0.07, 0.07]] as const;
const FAR_TOP = 0.25;

function legBoxes(list: readonly (readonly [number, number, number, number])[], depth: number, top: number): FurnMesh {
  const parts = list.map(([x, z, w, d]) => box(w, depth + top, d, x, (top - depth) / 2, z, '#26292c'));
  const a = (n: string) => Float32Array.from(parts.flatMap((g) => [...(g.getAttribute(n).array as Float32Array)]));
  return { pos: a('position'), nrm: a('normal'), col: a('color'), verts: parts.reduce((sum, g) => sum + g.getAttribute('position').count, 0), glass: null };
}

const legs = new Map<number, FurnMesh>(), farLegs = new WeakMap<FurnMesh, FurnMesh>();
export function legsMesh(depth: number): FurnMesh {
  let m = legs.get(depth);
  if (!m) {
    legs.set(depth, m = legBoxes(SHELTER_LEGS, depth, 0));
    farLegs.set(m, legBoxes(SHELTER_FAR_LEGS, depth, FAR_TOP));
  }
  return m;
}
/** podklad kusu pod hrubým modelem: prodloužené sloupky mají svou podobu, ostatní podesty zůstávají */
export const farPlinth = (m: FurnMesh): FurnMesh => farLegs.get(m) ?? m;

const plinths = new Map<string, FurnMesh>();
/** podesta s horní plochou v y = 0, výška po 5 cm (sdílené modely): dlažba v barvě okolí a kolem ní o něco tmavší obrubník */
export function plinthMesh(depth: number, color: string, hidden = false): FurnMesh {
  const key = depth + color + hidden, over = hidden ? -0.05 : PLINTH_OVER;
  let m = plinths.get(key);
  if (!m) {
    const X = FURN_FOOT.recycling[0] + over, Z = FURN_FOOT.recycling[1] + over, x = X - PLINTH.rim, z = Z - PLINTH.rim;
    const top = new THREE.Color(color), rim = top.clone().multiplyScalar(0.78), pos: number[] = [], nrm: number[] = [], col: number[] = [];
    const quad = (n: number[], c: THREE.Color, ...p: number[][]) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...p[i]); nrm.push(...n); col.push(c.r, c.g, c.b); } };
    const up = [0, 1, 0], out = [[-X, Z], [X, Z], [X, -Z], [-X, -Z]], inn = [[-x, z], [x, z], [x, -z], [-x, -z]], at = ([a, b]: number[], y = 0) => [a, y, b];
    quad(up, top, ...inn.map((p) => at(p)));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(up, rim, at(out[i]), at(out[j]), at(inn[j]), at(inn[i]));
      quad([[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]][i], rim, at(out[i], -depth), at(out[j], -depth), at(out[j]), at(out[i]));
    }
    plinths.set(key, m = { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), verts: pos.length / 3, glass: null });
  }
  return m;
}
