// Schematická historická kaple, nikoli model Fragnerovy rekonstrukce. Viz docs/visuals/betlemska-kaple.md.
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
import type { TowerKit } from './towerModels';

const WALL = '#d7cdb5', TILE = '#985342', GLASS = '#423c38';
// Lokální rámec betlemskaKaple z landmarkRules. +x podél průčelí, +z k náměstí.
// Hlavní loď 173149696 z t_-1_0. Do dlouhé východní hrany vložíme severozápadní
// roh 179183377, jinak mezi zjednodušenými obrysy zůstane klín široký až 10 cm.
export const CHAPEL_JOIN = 4;
const NAVE: [number, number][] = [
  [-16.414, -8.873], [-15.798, -14.540], [-7.116, -15.056], [8.058, -17.392],
  [9.6873315, -9.9136565], [13.2001236, 7.7770171], [13.390, 16.731], [-15.328, 16.731], [-15.826, 7.849],
  [-15.753, -0.679], [-15.952, -0.697], [-15.925, -2.100], [-15.726, -2.082], [-15.817, -8.818],
];

export const CHAPEL_EAVES = 10.9; // výška hrubého tělesa z OSM
export const CHAPEL_RIDGE = 17.4; // schematická výška, nikoli zaměření dnešního krovu
// Dva prosté štíty: hřebeny vedou kolmo na stranu náměstí. Mezilehlé body rozdělují střechu na roviny.
const X = [-16.414, -8.6, -1.2, 6.1, 13.390];
const ROOF_Y = [CHAPEL_EAVES, CHAPEL_RIDGE, CHAPEL_EAVES, CHAPEL_RIDGE, CHAPEL_EAVES];
function roofY(x: number): number {
  const i = Math.max(0, Math.min(3, X.findIndex(v => v > x) - 1));
  if (x >= X[4]) return ROOF_Y[4];
  return ROOF_Y[i] + (ROOF_Y[i + 1] - ROOF_Y[i]) * (x - X[i]) / (X[i + 1] - X[i]);
}

type V = (p: Vector2, inset: number) => [number, number, number];
function mesh(k: TowerKit, points: number[], color: string): void {
  if (!points.length) return;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.computeVertexNormals();
  k.add(g, color);
}

/** Oříznutí jedné roviny střechy půdorysem (svislé roviny x = mez). */
function clip(p: Vector2[], x: number, sign: 1 | -1): Vector2[] {
  const out: Vector2[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const ia = (a.x - x) * sign >= 0, ib = (b.x - x) * sign >= 0;
    if (ia) out.push(a);
    if (ia !== ib && a.x !== x && b.x !== x) out.push(new Vector2(x, a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x)));
  }
  return out;
}

function roof(k: TowerKit): void {
  const ring = NAVE.map(([x, z]) => new Vector2(x, z));
  const points: number[] = [];
  // Nejdřív triangulace obrysu, aby i u zalomeného západního líce zůstal ořez po částech konvexní.
  for (const f of ShapeUtils.triangulateShape(ring, [])) {
    for (let i = 0; i < X.length - 1; i++) {
      const p = clip(clip(f.map(j => ring[j]), X[i], 1), X[i + 1], -1);
      const at = (j: number) => [p[j].x, roofY(p[j].x), p[j].y];
      for (let j = 1; j + 1 < p.length; j++) points.push(...at(0), ...at(j + 1), ...at(j));
    }
  }
  mesh(k, points, TILE);
}

/** Typový lomený otvor, od levého parapetu proti směru hodinových ručiček. Žádné převzaté kružby. */
function lancet(u: number, width: number, bottom: number, spring: number, top: number, steps: number): Vector2[] {
  const w = width / 2, h = top - spring;
  const c = (h * h - w * w) / (2 * w), r = w + c, angle = Math.atan2(h, c);
  const p = [new Vector2(u - w, bottom), new Vector2(u + w, bottom)];
  for (let j = 0; j < steps; j++) p.push(new Vector2(u - c + r * Math.cos(angle * j / steps), spring + r * Math.sin(angle * j / steps)));
  p.push(new Vector2(u, top));
  for (let j = steps - 1; j >= 0; j--) p.push(new Vector2(u + c - r * Math.cos(angle * j / steps), spring + r * Math.sin(angle * j / steps)));
  return p;
}

function fill(out: number[], contour: Vector2[], holes: Vector2[][], at: V, inset = 0): void {
  const faces = ShapeUtils.triangulateShape(contour, holes), p = contour.concat(...holes);
  // Lokální kladná plocha (u, y) míří do budovy; otočit ven.
  for (const [i, j, l] of faces) out.push(...at(p[i], inset), ...at(p[l], inset), ...at(p[j], inset));
}

export function betlemskaKaple(k: TowerKit): void {
  const walls: number[] = [], glazing: number[] = [];
  NAVE.forEach(([ax, az], i) => {
    const [bx, bz] = NAVE[(i + 1) % NAVE.length];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
    const at: V = ({ x, y }, inset) => [ax + x * ux - inset * uz, y, az + x * uz + inset * ux];
    const end = (t: number) => new Vector2(t, roofY(ax + t * ux));
    const breaks = X.slice(1, -1).map(x => (x - ax) / ux).filter(t => t > 0 && t < len).sort((a, b) => b - a);
    const corners = (y: number) => [new Vector2(0, y), new Vector2(len, y)];
    // Na styku stačí líc nad nižší z obou střech souseda (IPR a náhradní OSM).
    // Výšky od paty kaple, kontrolované proti oběma LOD v betlemskaKaple.test.ts.
    const bottom = i === CHAPEL_JOIN ? [new Vector2(0, 8.68), new Vector2(len, 8.40)] : corners(-k.under);
    const wall = [...bottom, end(len), ...breaks.map(end), end(0)];
    // Hergetovo zaměření (1785, popsané Kibicem) dokládá tři jižní otvory v každé polovině.
    // Pozice a rozměry jsou schematické; bez soklu, ostění a kružeb. Na dálku zůstává jen hmota.
    const holes = i === 6 && k.lod < 2
      ? [1, 2, 3, 5, 6, 7].map(n => lancet(n * len / 8, 1.65, 2.8, 7.4, 9.15, k.lod === 0 ? 4 : 1))
      : [];
    fill(walls, wall, holes, at);
    for (const p of holes) {
      const depth = k.lod === 0 ? 0.42 : 0.13;
      fill(glazing, p, [], at, depth);
      for (let j = 0; j < p.length; j++) {
        const a = p[j], b = p[(j + 1) % p.length];
        walls.push(...at(a, 0), ...at(a, depth), ...at(b, depth), ...at(a, 0), ...at(b, depth), ...at(b, 0));
      }
    }
  });
  mesh(k, walls, WALL);
  mesh(k, glazing, GLASS);
  roof(k);
  k.wall(NAVE.flat(), CHAPEL_EAVES);
}
