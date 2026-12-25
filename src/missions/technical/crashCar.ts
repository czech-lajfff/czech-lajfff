import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Vector3 } from 'three';
import { BODY_SPECS } from '../../vehicles/carSpecs';
import { carBodyGeometry } from '../../vehicles/carGeometry';
import { assembled, paint } from './props';

/** Nabouraný sedan: čelní náraz do vozu před ním. Čistá geometrie bez DOM, stejné atributy jako díly z `props.ts`. */
export const SPEC = BODY_SPECS.sedan;
const PAINT = '#7f9aa8', LINING = 0x26292c;
type Point = [x: number, y: number, z: number];
type Tri = { p: Point[]; c: Color; wheel: boolean };

/** Obrys dveří řidiče (levý bok, +x) v rovině z, y proti směru hodin; mezi sloupkem B a předním kolem. */
const DOOR: readonly (readonly [number, number])[] = [[-0.24, 0.4], [0.93, 0.4], [0.93, 0.99], [0.34, 1.38], [-0.24, 1.38]];
/** Střed dveří odložených na zem. */
const DOOR_ON_GROUND = { x: 2.1, z: -1.9 };

/** Příď se zmáčkne až o 38 cm, víc na straně nárazu, a kapota se zvedne. */
function crumple([x, y, z]: Point): Point {
  const from = SPEC.length / 2 - 0.6, k = Math.max(0, Math.min(1, (z - from) / 0.6));
  if (!k) return [x, y, z];
  const push = k * (0.29 + 0.1 * x);
  return [x * (1 - 0.05 * k), y + (y > 0.75 ? 0.13 * Math.sin(k * Math.PI) + 0.04 * k : 0), z - push];
}

function triangles(g: BufferGeometry): Tri[] {
  const pos = g.attributes.position, col = g.attributes.color, wheel = g.attributes.aWheel, out: Tri[] = [];
  const at = (i: number) => g.index ? g.index.getX(i) : i, n = g.index?.count ?? pos.count;
  for (let i = 0; i < n; i += 3) {
    const ids = [at(i), at(i + 1), at(i + 2)], isWheel = !!wheel && wheel.getY(ids[0]) > 0;
    out.push({ p: ids.map(k => [pos.getX(k), pos.getY(k), pos.getZ(k)]), c: new Color().fromBufferAttribute(col, ids[0]), wheel: isWheel });
  }
  return out;
}

/** Rozřízne konvexní mnohoúhelník plochou, kde je `side` nulové; první část má `side` ≥ 0. */
function cut(poly: Point[], side: (p: Point) => number): [Point[], Point[]] {
  const inner: Point[] = [], outer: Point[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
    if (sp >= 0) inner.push(p);
    if (sp <= 0) outer.push(p);
    if (sp * sq < 0) {
      const t = sp / (sp - sq), m: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      inner.push(m); outer.push(m);
    }
  });
  return [inner, outer];
}

const fan = (poly: Point[], c: Color): Tri[] => poly.length < 3 ? []
  : poly.slice(2).map((p, i) => ({ p: [poly[0], poly[i + 1], p], c, wheel: false }));

/** Strany `sides` ohraničí hranol; vrátí část mnohoúhelníku uvnitř a zbytek venku. */
function carve(poly: Point[], sides: ((p: Point) => number)[]): { inside: Point[]; outside: Point[][] } {
  const outside: Point[][] = [];
  let inside = poly;
  for (const side of sides) {
    const [inner, outer] = cut(inside, side);
    if (outer.length > 2) outside.push(outer);
    inside = inner;
    if (inside.length < 3) return { inside: [], outside: [poly] };
  }
  return { inside, outside };
}

const V = (p: Point) => new Vector3(...p);
/** Otvory v plechu za skly: přesně podle obrysu skla, sloupky kabiny zůstanou. */
function openWindows(body: Tri[], glass: Tri[]): Tri[] {
  const panes = glass.map(({ p }) => {
    const [a, b, c] = p.map(V), n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    return { a, n, sides: [[a, b], [b, c], [c, a]].map(([from, to]) => {
      const inward = n.clone().cross(to.clone().sub(from));
      return (q: Point) => inward.dot(V(q).sub(from));
    }) };
  });
  return body.flatMap(t => {
    if (t.wheel) return [t];
    const [a, b, c] = t.p.map(V), n = b.sub(a).cross(c.sub(a)).normalize();
    let pieces = [t.p];
    for (const pane of panes) if (Math.abs(n.dot(pane.n)) > 0.85 && t.p.every(p => Math.abs(V(p).sub(pane.a).dot(pane.n)) < 0.18))
      pieces = pieces.flatMap(p => carve(p, pane.sides).outside);
    return pieces.flatMap(p => fan(p, t.c));
  });
}

const DOOR_SIDES = DOOR.map((a, i) => {
  const b = DOOR[(i + 1) % DOOR.length];
  return (p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[2] - a[0]);
});
/** Oddělí dveře řidiče od karoserie. */
function splitDoor(tris: Tri[]): { shell: Tri[]; door: Tri[] } {
  const shell: Tri[] = [], door: Tri[] = [];
  for (const t of tris) {
    if (t.wheel || t.p.some(p => p[0] < 0.6)) { shell.push(t); continue; }
    const { inside, outside } = carve(t.p, DOOR_SIDES);
    shell.push(...outside.flatMap(p => fan(p, t.c)));
    door.push(...fan(inside, t.c));
  }
  return { shell, door };
}

/** Neindexovaná geometrie s plochými normálami; `lining` přidá rub plechu, aby nebylo vidět skrz vůz. */
function build(tris: Tri[], map: (p: Point) => Point, lining = false): BufferGeometry {
  const pos: number[] = [], col: number[] = [], inside = new Color(LINING);
  for (const t of tris) {
    const [a, b, c] = t.p.map(map);
    pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) col.push(t.c.r, t.c.g, t.c.b);
    if (!lining || t.wheel) continue;
    pos.push(...a, ...c, ...b);
    for (let i = 0; i < 3; i++) col.push(inside.r, inside.g, inside.b);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeVertexNormals();
  return g;
}

let source: { shell: Tri[]; door: Tri[]; glass: Tri[] } | null = null;
function parts() {
  if (source) return source;
  const raw = carBodyGeometry(SPEC, 0, PAINT), all = triangles(raw), glass = all.filter(t => t.c.r < 0);
  source = { ...splitDoor(openWindows(all.filter(t => t.c.r >= 0), glass)), glass };
  raw.dispose();
  return source;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, rx = 0) =>
  paint(new BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), color);

/** Vůz s vnitřkem; `open` = bez dveří řidiče, ty leží vedle vozu. */
export function crashedCar(open: boolean): BufferGeometry {
  const { shell, door } = parts(), { driverX, seatZ } = SPEC.cockpit;
  const out = [build(shell, crumple, true),
    box(1.5, 0.05, 2.2, 0, 0.33, 0, 0x1d1f21), box(1.45, 0.3, 0.22, 0, 0.8, 0.86, 0x2b2e31)];
  for (const x of [driverX, -driverX]) out.push(box(0.48, 0.12, 0.5, x, 0.47, seatZ + 0.05, 0x3b4046),
    box(0.46, 0.6, 0.12, x, 0.78, seatZ - 0.26, 0x3b4046, -0.2));
  out.push(build(door, open
    // Dveře leží vnější stranou nahoru, spodní hranou od vozu.
    ? ([x, y, z]) => [DOOR_ON_GROUND.x - (y - 0.89), 0.02 + Math.max(0, x - 0.7) * 0.6, DOOR_ON_GROUND.z + z - 0.35]
    : crumple, true));
  return assembled(out);
}

/** Skla, která se kreslí průhledně zvlášť, dokud je hasič neodstraní. */
export function crashedGlass(): BufferGeometry {
  const color = new Color(0x1c2733);
  return build(parts().glass.map(t => ({ ...t, c: color })), crumple);
}

/** Klíny a špalky pod prahy, které vůz ustaví. */
export function chocks(): BufferGeometry[] {
  return [-1, 1].flatMap(x => [-0.75, 0.75].map(z => box(0.34, 0.24, 0.26, x * 0.85, 0.12, z, 0xd8b13c)))
    .concat([-1, 1].map(x => box(0.24, 0.16, 0.2, x * 0.78, 0.08, -SPEC.axleZ - 0.4, 0x2f3336)));
}

/** Přenosný hasicí přístroj připravený u vozu. */
export function extinguisher(): BufferGeometry[] {
  return [paint(new CylinderGeometry(0.085, 0.085, 0.46, 10).translate(-1.6, 0.23, 1.5), 0xb3202a),
    box(0.05, 0.1, 0.14, -1.6, 0.51, 1.5, 0x202326)];
}

/** Hydraulický rozpínák odložený u dveří. */
export function spreader(): BufferGeometry[] {
  return [box(0.16, 0.17, 0.5, 1.75, 0.1, 1.35, 0xd97a26), box(0.05, 0.06, 0.36, 1.69, 0.08, 1.75, 0x9ba1a5),
    box(0.05, 0.06, 0.36, 1.81, 0.08, 1.75, 0x9ba1a5), box(0.24, 0.03, 0.04, 1.75, 0.22, 1.3, 0x202326)];
}

/** Střepy a úlomky světel před přídí a u dveří. */
export function debris(count: number): BufferGeometry[] {
  return Array.from({ length: count }, (_, i) => {
    const a = i * 2.4, r = Math.sqrt((i + 0.5) / count), side = i % 3 === 0;
    const x = side ? 1.25 + Math.cos(a) * r * 0.3 : Math.cos(a) * r * 1.2, z = side ? 0.3 + Math.sin(a) * r * 0.8 : 2.35 + Math.sin(a) * r * 0.5;
    const s = 0.04 + 0.05 * ((i * 7) % 5) / 5;
    return paint(new BoxGeometry(s, 0.012, s * 1.4).rotateY(a).translate(x, 0.012, z), [0xb9d0d3, 0xd9e2e2, 0x2a2d30, 0xc26a2a][i % 4]);
  });
}
