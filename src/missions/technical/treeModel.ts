import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { mulberry32 } from '../../core/util';
import { leafState } from '../../world/seasons';
import { paint } from './props';

const BARK = 0x5d4a39, TWIG = 0x54473a, WOOD = 0xc9a878;
const STRIPES = [1.04, 0.9, 1.0, 1.09, 0.94, 1.06, 0.89, 0.98, 1.08, 0.92, 1.02];
const UP = new Vector3(0, 1, 0), GROUND = 0.04;

/** Válec mezi dvěma body. `cut` = které konce (a, b) mají světlou barvu řezu; druhý konec s čelem zůstane v barvě kůry. */
function limb(a: Vector3, b: Vector3, ra: number, rb: number, sides: number, hex = BARK, cut?: readonly [boolean, boolean]): BufferGeometry {
  const d = b.clone().sub(a), l = d.length();
  const side = paint(new CylinderGeometry(rb, ra, l, sides, 1, !cut), hex);
  // Kůra: podélné pruhy, každý díl pláště (6 vrcholů) má trochu jiný odstín.
  if (hex === BARK) {
    const col = side.attributes.color as BufferAttribute, c = new Color(hex);
    for (let i = 0; i < sides * 6; i++) { const k = STRIPES[Math.floor(i / 6) % STRIPES.length]; col.setXYZ(i, c.r * k, c.g * k, c.b * k); }
  }
  if (cut) {
    // Čela kmene jsou za pláštěm: nejdřív konec b, pak a, každé má `sides` trojúhelníků.
    const c = new Color(WOOD), col = side.attributes.color as BufferAttribute;
    for (let i = sides * 6; i < col.count; i++) if (cut[i < sides * 9 ? 1 : 0]) col.setXYZ(i, c.r, c.g, c.b);
  }
  return side.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5),
    new Quaternion().setFromUnitVectors(UP, d.divideScalar(l)), new Vector3(1, 1, 1)));
}

/** Lístky jako drobné kosočtverce, lícem nahoru; rub ukáže oboustranný materiál (`thin` výjezdu). */
function foliage(spots: Vector3[], count: number, color: Color, rand: () => number): BufferGeometry {
  const pos: number[] = [], rgb: number[] = [], normal: number[] = [];
  const u = new Vector3(), v = new Vector3(), n = new Vector3(), c = new Vector3(), k = new Color();
  for (let i = 0; i < count; i++) {
    const at = spots[Math.floor(rand() * spots.length)];
    c.set(at.x + (rand() - 0.5) * 0.6, Math.max(GROUND, at.y + (rand() - 0.5) * 0.46), at.z + (rand() - 0.5) * 0.6);
    u.set(rand() - 0.5, (rand() - 0.5) * 0.6, rand() - 0.5).normalize();
    v.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(u).normalize();
    n.crossVectors(u, v);
    if (n.y < 0) { n.negate(); v.negate(); }
    const size = 0.035 + rand() * 0.035;
    u.multiplyScalar(size * 1.35); v.multiplyScalar(size);
    const p = [c.clone().add(u), c.clone().add(v), c.clone().sub(u), c.clone().sub(v)];
    for (const q of p) q.y = Math.max(GROUND * 0.5, q.y);
    k.copy(color).multiplyScalar(0.95 + rand() * 0.45);
    for (const j of [0, 1, 2, 0, 2, 3]) {
      pos.push(p[j].x, p[j].y, p[j].z); normal.push(n.x * 0.5, 0.86, n.z * 0.5); rgb.push(k.r, k.g, k.b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(rgb), 3));
  return g;
}

/** Větev s vidlicemi; konce větví dostanou listí. */
function branch(parts: BufferGeometry[], tips: Vector3[], from: Vector3, dir: Vector3, length: number, radius: number, depth: number, rand: () => number, sawn = false): void {
  const to = from.clone().addScaledVector(dir, length);
  to.y = Math.max(GROUND + radius, to.y);
  parts.push(limb(from, to, radius, radius * 0.6, depth ? 5 : 3, depth ? BARK : TWIG, sawn ? [true, false] : undefined));
  if (depth < 2) tips.push(to, from.clone().lerp(to, 0.6));
  if (!depth) return;
  for (let i = 0; i < 3; i++) {
    const turn = new Vector3(dir.x + (rand() - 0.5) * 0.9, dir.y * 0.6 + (rand() - 0.45) * 0.8, dir.z + (rand() - 0.5) * 1.3).normalize();
    branch(parts, tips, from.clone().lerp(to, 0.55 + 0.22 * i), turn, length * (0.5 + rand() * 0.2), radius * 0.5, depth - 1, rand);
  }
}

/** Kmen lípy: střed a poloměr v místě x, `half` = vzdálenost paty od středu ulice. */
export const trunkHalf = (width: number): number => Math.max(1.5, Math.min(3.5, (width - 3) / 2));
export const trunkRadius = (x: number, half: number): number => 0.2 + 0.1 * (x + half) / (2 * half);
/** Model stojí 7 cm nad terénem a dlažba asi 5 cm: kmen na ní leží celou délkou, i když se zužuje. */
const REST = 0.025;
export const trunkAt = (x: number, half: number): Vector3 => new Vector3(x, trunkRadius(x, half) - REST, 0.12 * Math.sin(x * 1.1));

/** Tři díly kmene od paty; rozřezané jsou odvalené od sebe. */
export function trunkPieces(half: number, sawn: boolean): { a: Vector3; b: Vector3; ra: number; rb: number }[] {
  const cuts = [half, half / 3, -half / 3, -half];
  return [0, 1, 2].map(i => {
    const a = trunkAt(cuts[i], half), b = trunkAt(cuts[i + 1], half);
    if (sawn) {
      const move = new Vector3((1 - i) * 0.12, 0, (i - 1) * 0.35), middle = a.clone().lerp(b, 0.5);
      for (const p of [a, b]) p.sub(middle).applyAxisAngle(UP, (i - 1) * 0.16).multiplyScalar(0.9).add(middle).add(move);
      // Zkrácením se konce posunou k ose středu, každý musí znovu dosednout.
      a.y = trunkRadius(cuts[i], half) - REST; b.y = trunkRadius(cuts[i + 1], half) - REST;
    }
    return { a, b, ra: trunkRadius(cuts[i], half), rb: trunkRadius(cuts[i + 1], half) };
  });
}

/** Zastínění dlažby pod kmenem: pod osou nejtmavší, do stran a za konci mizí. Funguje i bez stínů a pod mrakem. */
export function trunkShade(half: number, sawn: boolean): BufferGeometry {
  const pos: number[] = [], rgba: number[] = [], index: number[] = [];
  const ACROSS = [[-1.55, 0], [-0.75, 0.5], [0, 0.8], [0.75, 0.5], [1.55, 0]], END = 0.12;
  const pieces = trunkPieces(half, sawn), at = (p: Vector3, r: number) => ({ p, r });
  // Celý kmen má jeden souvislý pás přes spoje dílů, každý špalek vlastní.
  const chains = sawn ? pieces.map(({ a, b, ra, rb }) => [at(a, ra), at(b, rb)])
    : [[at(pieces[0].a, pieces[0].ra), ...pieces.map(({ b, rb }) => at(b, rb))]];
  for (const chain of chains) {
    const first = pos.length / 3, last = chain.length - 1;
    const row = (k: number, along: number, dark: number): void => {
      const { p, r } = chain[k], d = chain[Math.min(last, k + 1)].p.clone().sub(chain[Math.max(0, k - 1)].p).setY(0).normalize();
      for (const [u, alpha] of ACROSS) {
        pos.push(p.x + d.x * along - d.z * r * u, -0.012, p.z + d.z * along + d.x * r * u);
        rgba.push(0, 0, 0, alpha * dark);
      }
    };
    row(0, -END, 0);
    row(0, 0.06, 1);
    for (let k = 1; k < last; k++) row(k, 0, 1);
    row(last, -0.06, 1);
    row(last, END, 0);
    for (let j = 0; j < last + 2; j++) for (let i = 0; i < 4; i++) { const p = first + j * 5 + i; index.push(p, p + 1, p + 5, p + 1, p + 6, p + 5); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(rgba), 4));
  g.setIndex(index);
  return g;
}

export const LIMBS = 8;
/** Pata, směr a délka hlavní větve; odřezané větve leží na hromadě u krajnice. */
export function limbRoot(i: number, half: number, sawn: boolean, rand: () => number): { from: Vector3; dir: Vector3; length: number } {
  const side = i % 2 ? 1 : -1, from = trunkAt(-half * (0.15 + 0.85 * i / 7), half);
  const dir = new Vector3(-0.75, 0.12 + rand() * 0.5, side * (0.45 + rand() * 0.5)).normalize();
  if (sawn) { from.set(-half * 0.55 + rand() * 0.8, 0.1 + rand() * 0.3, 1.15 + rand() * 0.6); dir.set(-0.9, rand() * 0.12, (rand() - 0.5) * 0.8).normalize(); }
  return { from, dir, length: (sawn ? 0.75 : 1) * (0.95 + rand() * 0.45) };
}

/** Třísky na zemi kolem lomu: konce a tloušťka. */
export function treeChips(half: number): { a: Vector3; b: Vector3; r: number }[] {
  const rand = mulberry32(431);
  return Array.from({ length: 22 }, () => {
    const x = half + 0.05 + 1.1 * rand() ** 1.6, z = (rand() - 0.5) * 1.5, turn = (rand() - 0.5) * 2.4, l = 0.05 + 0.2 * rand() ** 2, r = 0.006 + rand() * 0.012;
    const a = new Vector3(x, r - 0.03, z);
    return { a, b: new Vector3(x + Math.cos(turn) * l, r * 0.6 - 0.03 + rand() * 0.012, z + Math.sin(turn) * l), r };
  });
}

/** Místa, kde pila řezala: piliny zůstanou, i když se špalky odvalí. */
export const sawSpots = (half: number): Vector3[] => [half / 3, -half / 3, -half].map(x => new Vector3(x, 0, trunkAt(x, half).z));

/**
 * Lípa vyvrácená přes ulici: kmen podél X, koruna na záporné straně. Po rozřezání zbudou špalky a hromada větví.
 * `day` je den v roce, podle něj má strom listí.
 */
export function fallenTree(width: number, sawn: boolean, day: number): BufferGeometry[] {
  const rand = mulberry32(719), parts: BufferGeometry[] = [], tips: Vector3[] = [];
  const half = trunkHalf(width);
  trunkPieces(half, sawn).forEach(({ a, b, ra, rb }, i) => parts.push(limb(a, b, ra, rb, 20, BARK, [sawn || i === 0, sawn || i === 2])));
  // Roztřepený lom u paty.
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2, foot = trunkAt(half, half), r = 0.2 * (0.5 + rand() * 0.6);
    foot.y += Math.sin(a) * r; foot.z += Math.cos(a) * r;
    parts.push(limb(foot, foot.clone().add(new Vector3(0.12 + rand() * 0.3, 0.02, 0)), 0.05, 0.006, 3, WOOD));
  }
  for (const { a, b, r } of treeChips(half)) parts.push(limb(a, b, r, r * 0.3, 3, WOOD));
  for (let i = 0; i < LIMBS; i++) {
    const { from, dir, length } = limbRoot(i, half, sawn, rand);
    branch(parts, tips, from, dir, length, 0.075, 2, rand, sawn);
  }
  const state = leafState('lipa', day);
  const leaves = Math.round(1240 * state.leaf);
  if (leaves) parts.push(foliage(tips, leaves, new Color(...state.color), rand));
  return parts;
}
