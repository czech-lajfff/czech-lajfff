import { BufferGeometry, Float32BufferAttribute } from 'three';
import { cross, triangulate } from '../roads/platformProfile';
import { stefanikAxis, stefanikPlan as plan, type stefanikProfile } from './stefanikProfile';
import { stefanikLanding } from './stefanikLanding';

// Herní tloušťka jako u obecných mostů, nikoli plášť ani klenby IPR.
export const STEFANIK_THICKNESS = 1.4;

// Rezerva do 2 cm pro chybu mezi vzorky a převod do Float32.
const TOLERANCE = 0.015;
type Point = { s: number; u: number };
type Vertex = Point & { x: number; y: number; z: number };
type Triangle = [number, number, number];

function mix(a: Point, b: Point, t: number): Point {
  return { s: a.s + (b.s - a.s) * t, u: a.u + (b.u - a.u) * t };
}

// Rozdělení konvexních polí v přesném zlomu profilu. Společný řez
// oběma sousedy (i tam, kde je na jedné straně jen část hrany).
function cut(fields: Point[][], distance: (p: Point) => number) {
  return fields.flatMap(poly => {
    const low: Point[] = [], high: Point[] = [];
    let a = poly.at(-1)!;
    for (const b of poly) {
      const da = distance(a), db = distance(b);
      if (Math.min(da, db) < -1e-8 && Math.max(da, db) > 1e-8) {
        const p = mix(a, b, da / (da - db));
        low.push(p);
        high.push(p);
      }
      if (db <= 1e-8) low.push(b);
      if (db >= -1e-8) high.push(b);
      a = b;
    }
    return [low, high].filter(part => part.length >= 3);
  });
}

function footprint() {
  const { south, southFull, widen, wide, halfWidth, headWidth, bank, northFull, north, skew, side, sideFull } = plan;
  // Po směru hodinových ručiček v (s, u) = normála nahoru v herním prostoru.
  const strip = (a: number, b: number, left: number, right = left) => [
    { s: a, u: -left }, { s: a, u: left }, { s: b, u: right }, { s: b, u: -right },
  ];
  const outside = ({ s, u }: Point) => u - halfWidth - (s - widen) / (wide - widen) * (headWidth - halfWidth);
  const landing = triangulate(stefanikLanding).flatMap(points => {
    // Líc čeká pravotočivé pořadí staničení a příčného odsazení.
    if (cross(points[0], points[1], points[2]) > 0) points.reverse();
    const stations = points.map(([x, z]) => ({ s: stefanikAxis.station(x, z), u: stefanikAxis.lateral(x, z) }));
    return cut([stations], outside).filter(p => p.every(v => outside(v) >= -1e-8));
  });
  let approach = [strip(widen, wide, halfWidth, headWidth), ...landing];
  // Společné vrcholy na líci podesty a desky. Vnitřní hrana pak nedostane bok.
  const seams = landing.flat().filter(p => Math.abs(outside(p)) < 1e-8).map(p => p.s);
  for (const seam of new Set(seams)) approach = cut(approach, p => p.s - seam);
  const fields = [strip(south, southFull, halfWidth), strip(southFull, widen, halfWidth), ...approach];
  // Na západě omezuje nástup s = wide, na východě až r = bank.
  const head: Point[][] = [];
  const columns = [-side, -sideFull, -headWidth, headWidth, sideFull, side];
  for (let i = 1; i < columns.length; i++) {
    const a = columns[i - 1], b = columns[i];
    const start = (u: number) => ({ s: a >= headWidth ? bank + skew * u : wide, u });
    const end = (u: number) => ({ s: north + skew * u, u });
    head.push([start(a), start(b), end(b), end(a)]);
  }
  // Také vloží společný vrchol v místě, kde začíná východní rameno.
  let all = fields.concat(head);
  for (const r of [bank, northFull]) all = cut(all, p => p.s - skew * p.u - r);
  for (const [s] of plan.knots) all = cut(all, p => p.s - s);
  // Bilineární DMR má zlomy na hranách buněk (terrain.bin: 10 m,
  // počátek v násobcích 10 m). Neprokládat je jediným trojúhelníkem.
  const corners = all.flat().map(({ s, u }) => stefanikAxis.point(s, u));
  for (const axis of [0, 1]) {
    const coords = corners.map(xz => xz[axis]);
    const end = Math.max(...coords);
    for (let v = 10 * Math.ceil(Math.min(...coords) / 10); v < end; v += 10) {
      all = cut(all, p => stefanikAxis.point(p.s, p.u)[axis] - v);
    }
  }
  return all;
}

const edge = (a: number, b: number) => a < b ? a + ':' + b : b + ':' + a;

/** Uzavřená deska pro dávku Bridges. Předat týž profil jako pro deckAt.
 * Bez asfaltu, kolejnic, zábradlí a podpěr. Viz docs/IPR-STEFANIK-DESKA.md. */
export function stefanikDeck({ deckAt }: ReturnType<typeof stefanikProfile>): BufferGeometry {
  function sample({ s, u }: Point): Vertex {
    const [x, z] = stefanikAxis.point(s, u);
    const y = deckAt(x, z);
    if (y === null || !Number.isFinite(y)) throw Error('Neplatná výška desky Štefánikova mostu.');
    return { s, u, x, y, z };
  }

  const vertices: Vertex[] = [];
  const ids = new Map<string, number>();
  function vertex(p: Point) {
    const key = Math.round(p.s * 1e7) + ':' + Math.round(p.u * 1e7);
    if (!ids.has(key)) ids.set(key, vertices.push(sample(p)) - 1);
    return ids.get(key)!;
  }

  let pending: Triangle[] = [];
  for (const poly of footprint()) {
    const ring = poly.map(vertex);
    for (let i = 2; i < ring.length; i++) pending.push([ring[0], ring[i - 1], ring[i]]);
  }

  // O jedné hraně rozhodnout vždy společně pro oba sousedy, jinak
  // by vznikaly T-spoje. Nepřesný vnitřek půlit ve všech třech směrech.
  const errors = new Map<string, number>();
  function error(i: number, j: number) {
    const key = edge(i, j);
    const cached = errors.get(key);
    if (cached !== undefined) return cached;
    const v = vertices[i], w = vertices[j];
    let high = 0;
    for (const t of [0.25, 0.5, 0.75]) {
      high = Math.max(high, Math.abs(sample(mix(v, w, t)).y - v.y - (w.y - v.y) * t));
    }
    errors.set(key, high);
    return high;
  }

  for (let pass = 0; pass <= 16; pass++) {
    const splits = new Map<string, number>();
    function split(i: number, j: number) {
      const key = edge(i, j);
      if (!splits.has(key)) splits.set(key, vertex(mix(vertices[i], vertices[j], 0.5)));
    }
    for (const [a, b, c] of pending) {
      const ab = error(a, b), bc = error(b, c), ca = error(c, a);
      if (Math.max(ab, bc, ca) <= TOLERANCE) {
        const x = vertices[a], y = vertices[b], z = vertices[c];
        const center = mix(mix(x, y, 0.5), z, 1 / 3);
        if (Math.abs(sample(center).y - (x.y + y.y + z.y) / 3) <= TOLERANCE) continue;
      } else if (pass < 6) {
        if (ab > TOLERANCE) split(a, b);
        if (bc > TOLERANCE) split(b, c);
        if (ca > TOLERANCE) split(c, a);
        continue;
      }
      // Po šesti průchodech také u úzkých trojúhelníků se zbytkovou
      // chybou zaručit zmenšení průměru na polovinu.
      split(a, b);
      split(b, c);
      split(c, a);
    }
    if (!splits.size) return shell(vertices, pending);

    const next: Triangle[] = [];
    const midpoint = (i: number, j: number) => splits.get(edge(i, j)) ?? -1;
    for (const [a, b, c] of pending) {
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      if (ab < 0 && bc < 0 && ca < 0) {
        next.push([a, b, c]);
      } else if (ab >= 0 && bc >= 0 && ca >= 0) {
        next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      } else {
        // Otočit na dělenou ij a nedělenou ki. Hrana jk může být obojí.
        const [i, j, k, m, n] = ab >= 0 && ca < 0 ? [a, b, c, ab, bc] : bc >= 0 && ab < 0 ? [b, c, a, bc, ca] : [c, a, b, ca, ab];
        next.push([i, m, k]);
        if (n < 0) next.push([m, j, k]);
        else next.push([m, j, n], [m, n, k]);
      }
    }
    pending = next;
  }

  throw Error('Nelze zpřesnit desku Štefánikova mostu.');
}

function shell(vertices: Vertex[], top: Triangle[]) {
  // Každá vnitřní hrana se vyruší se svou opačnou polovinou.
  const rim = new Map<string, [number, number]>();
  const index: number[] = [];
  const n = vertices.length;
  for (const [a, b, c] of top) {
    index.push(a, b, c, a + n, c + n, b + n);
    for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      const key = edge(i, j);
      if (!rim.delete(key)) rim.set(key, [i, j]);
    }
  }

  const positions: number[] = [];
  const add = ({ x, y, z }: Vertex, depth: number) => positions.push(x, y - depth, z);
  for (const depth of [0, STEFANIK_THICKNESS]) for (const v of vertices) add(v, depth);
  // Oddělit normály boků od líce a podhledu; stejné souřadnice i na rozích.
  for (const [i, j] of rim.values()) {
    const base = positions.length / 3;
    for (const depth of [0, STEFANIK_THICKNESS]) {
      add(vertices[i], depth);
      add(vertices[j], depth);
    }
    index.push(base + 1, base, base + 2, base + 1, base + 2, base + 3);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}
