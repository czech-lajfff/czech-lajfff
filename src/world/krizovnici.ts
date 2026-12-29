// Sv. František z Assisi, Křižovnické náměstí: nízká až vysoká úroveň. Rozměry v krizovniciPlan.ts sdílí s Ultra.
import * as THREE from 'three';
import { figureGeometry, MAN, SENIOR, WOMAN, statuePose } from './monumentModels';
import { quads } from './nationalTheatre';
import type { TowerKit } from './towerModels';
import {
  ANGELS, BACK_ROOF, BEND, BODY, BREAK, CAP, CORNER, CORNICE_END, CORNICE_OUT, DOME, DOOR, DRUM_WINDOW, FLANK, FOUNTAINS, FRONT, GREAT, GRILLE, HALF, LANTERN,
  NICHE, PAIR, PILASTERS, SIDE, SIDE_BAY, SIDE_WINDOWS, SMALL, STAIR, STONE_WALLS, Y, mainRoof, shell, type P3, type XZ,
} from './krizovniciPlan';

const STONE = '#9d8862', TRIM = '#ab9670', PLINTH = '#8b7859', DARK = '#6d5f49', PLASTER = '#d9cbb0', STATUE = '#4b453d', FIGURE = '#a8977a';
const DRUM = '#e2d6c2', PINK = '#cf8a6d', GREY = '#b9aeb0', GLASS = '#3f444a', RED = '#7c2f35', WOOD = '#4d3025';
const COPPER = '#83ae98', SEAM = '#66917d', GOLD = '#d0a54c';

export function krizovnici(k: TowerKit): void {
  const close = k.lod === 0, near = k.lod < 2, flat = (p: XZ[]) => p.flat();
  /** plocha s obloukem nahoře v rámci (x, z, natočení) */
  const arch = (x: number, z: number, yaw: number, y: number, w: number, h: number, rise: number, color: string, out = 0) => {
    const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(w / 2, h - rise)]);
    if (rise) s.quadraticCurveTo(0, h + rise, -w / 2, h - rise); else s.lineTo(-w / 2, h);
    s.closePath();
    k.add(new THREE.ShapeGeometry(s, close ? 3 : 2).rotateY(yaw).translate(x + Math.sin(yaw) * out, y, z + Math.cos(yaw) * out), color);
  };
  /** těleso z prstenců kolem osy kupole */
  const ring = (p: readonly (readonly [number, number])[], n: number, color: string, metal = 0, turn = Math.PI / n) => {
    const g = new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r * DOME.r, y)), n, turn).scale(1, 1, DOME.k).translate(0, 0, DOME.z);
    if (n <= 16) { const f = g.toNonIndexed(); f.computeVertexNormals(); g.dispose(); k.add(f, color, metal); } else k.add(g, color, metal);
  };
  const polys = (list: P3[][], c: string) => quads(k, list.map((q) => (q.length === 3 ? [...q[0], ...q[1], ...q[2], ...q[2]] : q.flat())), c);

  const body = near ? BODY : BODY.filter((_, i) => ![1, 4, 7, 10].includes(i));
  k.wall(flat(BODY), Y.attic);
  // vyšší jádro tamburu neblokuje dlažbu ani boky střechy
  k.wall(Array.from({ length: 8 }, (_, j) => { const a = j * Math.PI / 4; return [7.4 * Math.sin(a), DOME.z + 8.1 * Math.cos(a)]; }).flat(), DOME.top - 2);
  const stone = STONE_WALLS - (near ? 0 : 4), wall = (from: number, to: number, y0: number, y1: number, c: string) => quads(k, body.flatMap((a, i) => {
    if (i < from || i >= to) return []; const b = body[(i + 1) % body.length]; return [[a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1]]];
  }), c);
  wall(0, stone, -k.under, Y.attic, STONE); wall(stone, body.length, -k.under, Y.attic, PLASTER);

  // střecha: plášť k tamburu a valba nad závěrem
  const roof = mainRoof(close ? 24 : near ? 16 : 12);
  polys(roof.map((a, i) => { const b = roof[(i + 1) % roof.length]; return [a.low, b.low, b.high, a.high]; }), COPPER);
  polys(BACK_ROOF, COPPER);
  // okap pláště nesedí přesně na atiku a střechy se navzájem míjejí: mezery zakryje plocha pod nimi
  k.add(new THREE.ShapeGeometry(new THREE.Shape(body.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, Y.attic - 0.25, 0), COPPER);

  // hlavní římsa přerušená velkým oknem, vlys jen jako tmavší pruh
  const right: XZ[] = [[BREAK, FRONT], ...(near ? CORNER : CORNER.filter((_, i) => i !== 1 && i !== 4)), [SIDE, CORNICE_END.right]], left = right.map(([x, z], i): XZ => [-x, i === right.length - 1 ? CORNICE_END.left : z]).reverse();
  const ledge = (path: XZ[], y0: number, y1: number, d: number, c: string, slope = 0.5) => {
    const n = path.map((p, i): XZ => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [p[0] - (b[1] - a[1]) / l * d, p[1] + (b[0] - a[0]) / l * d]; }), ym = y0 + (y1 - y0) * slope;
    quads(k, path.slice(1).flatMap((b, i) => { const a = path[i], [A, B] = [n[i], n[i + 1]]; if (!near && d > 0.5) return [
      // z dálky klín: podhled a horní plocha, aby římsa nebyla shora průhledná
      [a[0], y0, a[1], b[0], y0, b[1], B[0], y1, B[1], A[0], y1, A[1]], [A[0], y1, A[1], B[0], y1, B[1], b[0], y1 + 0.12, b[1], a[0], y1 + 0.12, a[1]]]; return [
      [a[0], y0, a[1], b[0], y0, b[1], B[0], ym, B[1], A[0], ym, A[1]], [A[0], ym, A[1], B[0], ym, B[1], B[0], y1, B[1], A[0], y1, A[1]], ...(near && d > 0.5 ? [[A[0], y1, A[1], B[0], y1, B[1], b[0], y1 + 0.12, b[1], a[0], y1 + 0.12, a[1]]] : [])]; }), c);
  };
  for (const p of [right, left]) { ledge(p, Y.bed, Y.cornice - 0.12, CORNICE_OUT, TRIM); if (near) ledge(p, Y.capital + 0.35, Y.frieze, 0.1, TRIM); }
  const top: XZ[] = [...left.slice(1), ...right.slice(1)]; ledge(top, Y.attic - 0.35, Y.attic - 0.1, 0.17, TRIM);

  // štít: šikmé římsy, za nimi zvýšená atika s podstavcem anděla
  const w = HALF + CORNICE_OUT, e = Y.cornice - 0.05, t = 0.85, z1 = FRONT + CORNICE_OUT;
  for (const s of [-1, 1]) {
    const q = [[s * w, e], [0, Y.apex], [0, Y.apex - t], [s * (w - t * 2), e]] as const, f = s > 0 ? q : [...q].reverse();
    quads(k, [f.map(([x, y]) => [x, y, z1]).flat()], TRIM);
    const up = [s * w, e, z1, 0, Y.apex, z1, 0, Y.apex, FRONT - 0.35, s * w, e, FRONT - 0.35], low = [s * (w - t * 2), e, FRONT, 0, Y.apex - t, FRONT, 0, Y.apex - t, z1, s * (w - t * 2), e, z1];
    const back = (l: number[]) => [9, 6, 3, 0].flatMap((i) => l.slice(i, i + 3));
    quads(k, [s > 0 ? back(up) : up], COPPER); quads(k, [s > 0 ? back(low) : low], DARK);
  }
  k.box(0, FRONT - 0.7, 1.3, 0.75, Y.attic - 0.4, Y.apex + 0.15, TRIM);

  // schodiště a kašny stojí na skutečné dlažbě
  const street = k.ground(0, FRONT + STAIR.depth), n = close ? STAIR.n : near ? 2 : 1, rise = Y.door - street;
  for (let i = 0; i < n; i++) { const d = STAIR.depth - (STAIR.depth - STAIR.landing) * i / Math.max(1, n - 1); k.box(0, FRONT + d / 2 - 0.02, 2 * STAIR.half - (i / n) * 1.6, d, -k.under, street + rise * (i + 1) / n, PLINTH); }
  arch(0, FRONT, 0, GREAT.y - 0.5, 2.85, GREAT.h + 1.1, 0.35, TRIM, 0.12); arch(0, FRONT, 0, GREAT.y, GREAT.w, GREAT.h, GREAT.rise, GLASS, 0.16);
  arch(0, FRONT, 0, Y.door, DOOR.w, DOOR.h, DOOR.rise, RED, 0.12);
  if (near) {
    const statue = (x: number, y: number, z: number, i: number, s: number, yaw: number, color: string) =>
      k.add(figureGeometry({ arch: [MAN, WOMAN, SENIOR][i % 3], pose: statuePose({ la: [-0.18, -0.8], ra: [-0.1, -0.52], yaw: [-0.35, 0.22] }), s, x, y, z, ry: yaw }, 3), color);
    for (const [i, [x, z, yaw]] of ANGELS.entries()) {
      const y = i === 2 ? Y.apex + 0.15 : Y.attic + 0.3; if (i !== 2) k.box(x, z, 0.85, 0.75, Y.attic - 0.12, y, PLINTH);
      statue(x, y, z, i, 1.28, yaw, STATUE);
      if (close) for (const s of [-1, 1]) quads(k, [[x, y + 1.3, z - 0.2, x + s * 0.75, y + 1.2, z - 0.35, x + s * 0.68, y + 2, z - 0.4, x + s * 0.1, y + 1.95, z - 0.22], [x + s * 0.1, y + 1.95, z - 0.22, x + s * 0.68, y + 2, z - 0.4, x + s * 0.75, y + 1.2, z - 0.35, x, y + 1.3, z - 0.2]], STATUE);
    }
    // pilastry
    for (const s of [-1, 1]) for (const [a, b, d] of PILASTERS.slice(0, close ? 3 : 2)) {
      const x = s * (a + b) / 2, wd = b - a; k.box(x, FRONT, wd, 2 * d, Y.socle, close ? Y.neck : Y.capital, TRIM); if (close) k.box(x, FRONT, wd + 0.16, 2 * d + 0.2, Y.neck, Y.capital, PLINTH);
      if (close) k.box(x, FRONT, wd + 0.1, 2 * d + 0.12, -k.under, Y.socle, PLINTH);
    }
    for (const s of [-1, 1]) {
      const c = s * SIDE_BAY;
      arch(c, FRONT, 0, GRILLE.y - 0.16, GRILLE.w + 0.32, GRILLE.h + 0.32, 0, TRIM, 0.05); arch(c, FRONT, 0, GRILLE.y, GRILLE.w, GRILLE.h, 0, GLASS, 0.08);
      if (close) { arch(c, FRONT, 0, SMALL.y - 0.2, SMALL.w + 0.4, SMALL.h + 0.4, 0, TRIM, 0.05); arch(c, FRONT, 0, SMALL.y, SMALL.w, SMALL.h, 0, GLASS, 0.08); k.box(s * FOUNTAINS.x, FRONT + 0.5, FOUNTAINS.w, FOUNTAINS.d, -k.under, k.ground(s * FOUNTAINS.x, FRONT + 0.6) + FOUNTAINS.h, PLINTH); }
    }
    k.box(0, FRONT + 0.1, 4.1, 0.9, 5, 5.65, TRIM);
    // Segmentová římsa nad portálem. Podhled odděluje oblouk od zdi i bez stínů.
    const cornice: number[][] = [], segments = 4;
    const edge = (i: number, dy: number, depth: number) => {
      const t = 2 * i / segments - 1;
      return [2.05 * t, 5.65 + 0.69 * (1 - t * t) + dy, FRONT + depth];
    };
    for (let i = 0; i < segments; i++) {
      const a = edge(i, 0, 0.66), b = edge(i + 1, 0, 0.66);
      cornice.push([...a, ...b, ...edge(i + 1, 0.26, 0.66), ...edge(i, 0.26, 0.66)]);
      cornice.push([...edge(i, 0, 0), ...edge(i + 1, 0, 0), ...b, ...a]);
      cornice.push([...edge(i, 0.26, 0.66), ...edge(i + 1, 0.26, 0.66), ...edge(i + 1, 0.26, 0), ...edge(i, 0.26, 0)]);
    }
    for (const i of [0, segments]) {
      const cap = [edge(i, 0, 0), edge(i, 0, 0.66), edge(i, 0.26, 0.66), edge(i, 0.26, 0)];
      cornice.push((i === 0 ? cap : cap.reverse()).flat());
    }
    quads(k, cornice, TRIM);
    for (const s of [-1, 1]) k.box(s * 1.45, FRONT + 0.1, 0.5, 0.4, Y.door, 5, TRIM);
    const mid = (a: XZ, b: XZ): [number, number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(-(b[1] - a[1]), b[0] - a[0])];
    const niches = [[-SIDE_BAY, FRONT, 0], [0, FRONT, 0], [SIDE_BAY, FRONT, 0], mid(BODY[2], BODY[3]), mid(CORNER[2], CORNER[3])];
    for (const [i, [x, z, a]] of niches.entries()) {
      arch(x, z, a, NICHE.y - 0.25, NICHE.w + 0.5, NICHE.h + 0.5, 0.42, TRIM, 0.04); arch(x, z, a, NICHE.y, NICHE.w, NICHE.h, 0.4, DARK, 0.07);
      if (close) statue(x + Math.sin(a) * 0.2, NICHE.y, z + Math.cos(a) * 0.2, i, 1.18, a, FIGURE);
    }
    for (const s of [-1, 1]) for (const v of SIDE_WINDOWS) if (close || v.h > 2) arch(s * SIDE, v.z, s * Math.PI / 2, v.y, v.w, v.h, v.rise, GLASS, 0.05);
    if (close) for (const s of [-1, 1]) arch(s * SIDE, BEND - 0.6, s * Math.PI / 2, -k.under, 1.2, Y.attic - 0.35 + k.under, 0, STONE, 0.04);
  }

  // tambur: osm oken na osách, mezi nimi dvojice růžových sloupů, nad nimi zalomená římsa
  const { r, wall: W, foot, base, neck, bed, eave, spring } = DOME, sides = close ? 24 : near ? 16 : 8;
  ring([[W, foot - 1.5], [W, bed]], sides, DRUM, 0, 0);
  ring(close ? [[W, bed - 0.2], [W + 0.075, eave - 0.2], [W + 0.075, eave], [DOME.shell, spring]] : [[W, neck], [W + 0.07, eave], [DOME.shell, spring]], sides, PINK, 0, 0);
  const on = (a: number, q: number): XZ => [Math.sin(a) * q * r, DOME.z + Math.cos(a) * q * r * DOME.k], turn = (a: number) => Math.atan2(Math.sin(a) * DOME.k, Math.cos(a));
  const boxAt = (a: number, q: number, w0: number, d: number, y0: number, y1: number, c: string) => { const [x, z] = on(a, q); k.add(new THREE.BoxGeometry(w0, y1 - y0, d).rotateY(turn(a)).translate(x, (y0 + y1) / 2, z), c); };
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, b = a + Math.PI / 8, chord = W * (close ? 1 : Math.cos(Math.PI / (near ? 16 : 8))), [x, z] = on(a, near && !close ? W : chord);
    if (!near) { arch(...on(a + Math.PI / 8, chord), turn(a + Math.PI / 8), DRUM_WINDOW.y, 2, 3.9, 0, GLASS, 0.06); continue; }
    if (close) arch(x, z, turn(a), DRUM_WINDOW.y - 0.1, DRUM_WINDOW.w + 0.6, DRUM_WINDOW.h + 0.5, 0.5, TRIM, 0.05);
    arch(x, z, turn(a), DRUM_WINDOW.y, DRUM_WINDOW.w, DRUM_WINDOW.h, DRUM_WINDOW.rise, GLASS, 0.09);
    if (close) boxAt(b, W + 0.015, 2.1, 0.9, foot - 0.7, base, PINK); boxAt(b, W + 0.02, 2.2, 0.95, neck + 0.45, eave, PINK);
    if (!close) { boxAt(b, W, 1.7, 0.75, foot - 0.7, neck + 0.45, PINK); continue; }
    boxAt(b, W + 0.03, 1.95, 0.72, neck, neck + 0.45, GREY);
    for (const s of [-1, 1]) {
      const [cx, cz] = on(b + s * PAIR, W + 0.035); k.add(new THREE.CylinderGeometry(0.29, 0.33, neck - base, 5, 1, true).translate(cx, (neck + base) / 2, cz), PINK);
      arch(...on(b + s * FLANK, W), turn(b + s * FLANK), base, 0.55, neck + 0.4 - base, 0, GREY, 0.12);
    }
  }
  const heights = close ? [0, 2.2, 4.3, 6.1, 7.3, 7.95] : near ? [0, 2.6, 5.2, 7.2, 7.95] : [0, 3.8, 7.95];
  ring(heights.map((h) => [shell(spring + h), spring + h] as const), close ? 24 : near ? 16 : 8, COPPER, 0.3, 0);
  if (close) for (let i = 0; i < 8; i++) {
    const b = (i + 0.5) * Math.PI / 4, p = (h: number, d: number, o: number): number[] => { const q = shell(spring + h) + o, c = on(b + d, q); return [c[0], spring + h, c[1]]; };
    quads(k, heights.slice(1).flatMap((h, j) => { const g = heights[j]; return [[...p(g, -0.09, 0.013), ...p(g, 0.09, 0.013), ...p(h, 0.09, 0.013), ...p(h, -0.09, 0.013)]]; }), SEAM);
  }

  // lucerna s měděným vrchlíkem, makovicí a křížem
  const L = LANTERN; ring([[0.3, L.foot], [L.r, L.foot + 0.25], [L.r, L.wall]], 8, DRUM, 0, Math.PI / 8); ring([[L.r, L.wall - 0.1], [L.r + 0.05, L.eave - 0.1], [L.r + 0.05, L.eave]], 8, PINK, 0, Math.PI / 8);
  ring(close ? CAP : [CAP[0], CAP[3], CAP[5]], close ? 10 : 8, COPPER, 0.3, close ? 0 : Math.PI / 8);
  if (near) for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; arch(...on(a, L.r * Math.cos(Math.PI / 8)), turn(a), L.sill, 0.62, 2.1, 0.28, GLASS, 0.03); }
  k.prism(0, DOME.z, 0.12, 4, L.cap - 0.05, L.iron, '#2e2f2e', 0.05); k.prism(0, DOME.z, 0.24, 6, L.iron, L.ball + 0.24, GOLD, 0.16, 0.3);
  k.box(0, DOME.z, 0.1, 0.1, L.ball + 0.2, L.top, GOLD, 0.3); k.box(0, DOME.z, 0.7, 0.1, 45.1, 45.2, GOLD, 0.3);
}
