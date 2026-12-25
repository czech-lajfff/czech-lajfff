import type * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MergeMesh } from '../city/StreetFurniture';
import { box, cyl } from '../physics/propModels';
import { DECK_STEP, SCAFFOLD_BAY, SCAFFOLD_DEPTH, SCAFFOLD_GAP, type Climbable } from './climbPlan';
import { RUNG, RUNG_Z } from './ladderMotion';

const ZINC = '#8a9294', COPPER = '#6b4e3d', IRON = '#4b4f51', STEEL = '#a9afb1', PLANK = '#a98a5c', RAIL = '#c9a13a';

function mesh(parts: THREE.BufferGeometry[]): MergeMesh {
  const g = mergeGeometries(parts)!;
  const pos = g.getAttribute('position').array as Float32Array;
  return { pos, nrm: g.getAttribute('normal').array as Float32Array, col: g.getAttribute('color').array as Float32Array, verts: pos.length / 3 };
}

/** Příčky a svislice jako trojboký hranol bez podstav: šest trojúhelníků na kus. */
const bar = (length: number, r: number, x: number, y: number, z: number, c: string, axis: 'x' | 'y') => {
  const g = cyl(r, r, length, 3, 0, 0, 0, c);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return g;
};

function pipe(height: number, copper: boolean): MergeMesh {
  const c = copper ? COPPER : ZINC, parts = [
    // dole litinový náběh, nad ním plechová roura až pod žlab
    cyl(0.068, 0.068, 1.7, 6, 0, 0.75, 0.1, IRON), cyl(0.052, 0.052, height - 1.55, 6, 0, (height + 1.55) / 2, 0.1, c),
  ];
  for (let y = 1.6; y < height - 0.4; y += 3.6) parts.push(cyl(0.072, 0.072, 0.05, 6, 0, y, 0.1, IRON));
  return mesh(parts);
}

function ladder(parts: THREE.BufferGeometry[], height: number, from: number, z: number, x = 0): void {
  for (const side of [-0.22, 0.22]) parts.push(box(0.05, height - from + 0.9, 0.025, x + side, (height + from + 0.9) / 2, z, STEEL));
  for (let y = Math.ceil(from / RUNG) * RUNG; y < height + 0.05; y += RUNG) parts.push(bar(0.44, 0.017, x, y, z, STEEL, 'x'));
}

/** Požární žebřík s ochranným košem od 2,6 m. */
function fireLadder(height: number): MergeMesh {
  const parts: THREE.BufferGeometry[] = [];
  ladder(parts, height, 0.3, RUNG_Z);
  for (let y = 1.2; y < height; y += 2.4) for (const x of [-0.22, 0.22]) parts.push(box(0.03, 0.03, RUNG_Z, x, y, RUNG_Z / 2, STEEL));
  const hoops = [-0.36, 0.36], front = RUNG_Z + 0.74;
  if (height > 5) {
    for (let y = 2.6; y <= height + 0.8; y += 1.1) {
      for (const x of hoops) parts.push(box(0.012, 0.045, 0.7, x, y, RUNG_Z + 0.37, STEEL));
      parts.push(box(0.72, 0.045, 0.012, 0, y, front, STEEL));
    }
    for (const x of [-0.36, 0, 0.36]) parts.push(box(0.035, height - 1.8, 0.012, x, (height + 3.4) / 2, front, STEEL));
  }
  return mesh(parts);
}

/** Rámové lešení: počátek u žebříku uprostřed prvního pole na vnějším líci, +x podél zdi, −z ke zdi. */
function scaffold(c: Climbable): MergeMesh {
  const parts: THREE.BufferGeometry[] = [], length = c.length!, decks = c.decks!.map((y) => y - c.ground);
  const top = decks[decks.length - 1], start = -SCAFFOLD_BAY / 2, bays = Math.round(length / SCAFFOLD_BAY);
  const back = -SCAFFOLD_DEPTH, mid = -SCAFFOLD_DEPTH / 2;
  for (let i = 0; i <= bays; i++) for (const z of [0, back])
    parts.push(bar(top + (z ? 0.7 : 1.75), 0.028, start + i * SCAFFOLD_BAY, (top + (z ? 0 : 1.05)) / 2 - 0.35, z, STEEL, 'y'));
  for (const y of decks) {
    parts.push(box(length, 0.045, SCAFFOLD_DEPTH - 0.06, start + length / 2, y - 0.023, mid, PLANK));
    // zábradlí začíná až za polem se žebříkem, první pole má jen krajní sloupek
    const rest = length - SCAFFOLD_BAY;
    for (const h of [0.5, 1.0]) {
      parts.push(bar(rest, 0.022, start + SCAFFOLD_BAY + rest / 2, y + h, 0, RAIL, 'x'));
      for (const x of [start, start + length]) parts.push(box(0.035, 0.035, SCAFFOLD_DEPTH, x, y + h, mid, RAIL));
    }
    for (let i = 0; i <= bays; i++) parts.push(box(0.04, 0.04, SCAFFOLD_DEPTH, start + i * SCAFFOLD_BAY, y - 0.07, mid, STEEL));
  }
  // úhlopříčné ztužení po dvou patrech
  for (let i = 1; i < bays; i += 2) for (let y = decks[0]; y + DECK_STEP <= top + 0.01; y += DECK_STEP) {
    const g = bar(Math.hypot(SCAFFOLD_BAY, DECK_STEP), 0.02, 0, 0, 0, STEEL, 'y');
    g.rotateZ(Math.atan2(SCAFFOLD_BAY, DECK_STEP));
    g.translate(start + (i + 0.5) * SCAFFOLD_BAY, y + DECK_STEP / 2, 0.03);
    parts.push(g);
  }
  // kotvy do zdi
  for (let i = 0; i <= bays; i += 2) parts.push(box(0.03, 0.03, SCAFFOLD_GAP, start + i * SCAFFOLD_BAY, top - 0.9, back - SCAFFOLD_GAP / 2, STEEL));
  ladder(parts, top, 0.3, RUNG_Z);
  return mesh(parts);
}

const cache = new Map<string, MergeMesh>();
/** Model od země po okap; stejně vysoké svody a žebříky sdílejí geometrii. */
export function climbModel(c: Climbable, copper: boolean): MergeMesh {
  if (c.kind === 'scaffold') return scaffold(c);
  const height = Math.round((c.top - c.ground) * 4) / 4, key = `${c.kind}:${height}:${copper}`;
  let m = cache.get(key);
  if (!m) cache.set(key, m = c.kind === 'pipe' ? pipe(height, copper) : fireLadder(height));
  return m;
}
