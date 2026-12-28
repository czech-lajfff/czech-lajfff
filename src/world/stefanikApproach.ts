// Napojení ověřených horních pásů (#667, e7d0f9f7). Datový podklad © IPR Praha, viz docs/IPR-STEFANIK-PROFIL.md.
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { GridIndex } from '../city/spatial';
import { bounds, cross, intersects, partition, type Bounds, type Point } from '../roads/platformProfile';
import { Buf, KIND, RAIL_BED_ONLY, RAIL_HEAD, type RoadGeo } from '../roads/roadGeometry';
import { stefanikAxis as axis, stefanikPlan as plan } from './stefanikProfile';

const { south, halfWidth, wide, side, skew, bank, north } = plan;
const eps = 0.00006; // obálka Float32 v místních souřadnicích
const end = (u: number) => axis.point(north + skew * u, u);
const seams = [
  [axis.point(south, -halfWidth), axis.point(south, halfWidth)],
  [end(-side), end(side)],
  [axis.point(wide, -side), end(-side)],
  [axis.point(bank + skew * side, side), end(side)],
].map(([[x, z], [a, b]]) => {
  const length = Math.hypot(a - x, b - z);
  const dx = (a - x) / length, dz = (b - z) / length;
  function project(p: Point) {
    const t = Math.min(length, Math.max(0, (p[0] - x) * dx + (p[1] - z) * dz));
    const q: Point = [x + t * dx, z + t * dz];
    return { t, q, d: Math.hypot(p[0] - q[0], p[1] - q[1]) };
  }
  return { project, length };
});

// Zlomy skutečné hrany krytu (již +4 cm), nikoli další vzorky profilu.
function contours(cover: Float32Array) {
  return seams.map(({ project, length }) => {
    const points = new Map<number, number>();
    for (let i = 0; i < cover.length; i += 3) {
      const { d, t } = project([cover[i], cover[i + 2]]);
      if (d > eps) continue;
      const y = cover[i + 1];
      if (!Number.isFinite(y) || (points.has(t) && points.get(t) !== y)) throw Error('Nejednoznačná výška krytu.');
      points.set(t, y);
    }
    const knots = [...points.keys()].sort((a, b) => a - b);
    if (knots.length < 2 || knots[0] > eps || knots.at(-1)! < length - eps) throw Error('Chybí hrana krytu.');
    function height(t: number) {
      const j = knots.findIndex(k => k >= t);
      if (j <= 0) return points.get(j === 0 ? knots[0] : knots.at(-1)!)!;
      const a = knots[j - 1], b = knots[j];
      return points.get(a)! + (points.get(b)! - points.get(a)!) * (t - a) / (b - a);
    }
    return { project, height, knots };
  });
}

type Vertex = { p: Point; y: number; u: number; s: number; mask: number };
function mix(a: Vertex, b: Vertex, t: number): Vertex {
  const f = (a: number, b: number) => a + (b - a) * t;
  return { p: [f(a.p[0], b.p[0]), f(a.p[1], b.p[1])], y: f(a.y, b.y),
    u: f(a.u, b.u), s: f(a.s, b.s), mask: f(a.mask, b.mask) };
}
const point = (v: Vertex) => v.p;

/** Pouze oříznuté horní pásy z ověřeného výběru #656, nikdy celá dlaždice.
 * join je neškálovaná síť #654. Vše v metrech hry. */
export function stefanikApproach(join: BufferGeometry, cover: Float32Array, cut: (RoadGeo | null)[], deckAt?: (x: number, z: number) => number | null) {
  const edges = contours(cover);
  function withKnots(p: Vertex[]) {
    // Hrana workeru může překlenout několik úseček líce. Vložit
    // všechny zlomy a vějíř začít naproti dělené hraně.
    for (const { project, knots } of edges) {
      for (let j = 0; j < p.length; j++) {
        const a = p[j], b = p[(j + 1) % p.length];
        const u = project(a.p), v = project(b.p);
        if (Math.max(u.d, v.d) > eps) continue;
        const ts = knots.map(t => (t - u.t) / (v.t - u.t)).filter(t => t > 0 && t < 1).sort((a, b) => a-b);
        if (!ts.length) continue;
        const ring = p.slice(j).concat(p.slice(0, j));
        p = [ring.pop()!, a, ...ts.map(t => mix(a, b, t)), ...ring.slice(1)];
        break;
      }
    }
    return p;
  }
  const pos = join.getAttribute('position');
  if (!pos || !join.index) throw Error('Chybí síť terénu.');
  // Před průniky srovnat obě zaokrouhlení téže řezné přímky.
  function snap(p: Point) {
    for (const { project } of seams) {
      const { q, d } = project(p);
      if (d <= eps) return q;
    }
    return p;
  }
  const nodes = Array.from({ length: pos.count }, (_, i) => {
    const p = snap([pos.getX(i), pos.getZ(i)]);
    const y = pos.getY(i);
    const d = Math.min(...seams.map(f => f.project(p).d));
    // Váhy v uzlech: plná do 2 m, od 4 m opět původní pás.
    // Vyrovnat i milimetrový rozdíl mezi hranou pásu a interpolací
    // skutečné hlavy na mostě. Sousední trojúhelníky sdílejí stejné uzly.
    const rail = seams[3].project(p).d <= eps ? deckAt?.(...p) : null;
    return { p, y, rise: rail == null ? 0 : rail - y, weight: Math.min(1, Math.max(0, (4 - d) / 2)) };
  });
  // Při návratu dlaždice hledat jen trojúhelníky okolních buněk DMR,
  // neprocházet celou záplatu pro každý trojúhelník vozovky.
  type Field = { active: boolean; tri: Point[]; box: Bounds; height: (v: Vertex, head?: boolean) => number };
  const fields = new GridIndex<Field>(10);
  let hasSeam = false;
  for (let i = 0; i < join.index.count; i += 3) {
    const v = [0, 1, 2].map(j => nodes[join.index!.getX(i + j)]);
    const active = v.some(n => n.weight);
    const tri = v.map(n => n.p);
    const [a, b, c] = tri, area = cross(a, b, c);
    if (!(area < 0)) throw Error('Obrácený terén.');
    const height = ({ p, y }: Vertex, head = false) => {
      const w = [cross(p, b, c) / area, cross(a, p, c) / area, cross(a, b, p) / area];
      const land = w.reduce((s, f, j) => s + f * v[j].y, 0);
      // dolní silnice pod nábřežím na ulici nahoře nenavazuje
      if (land - y > 1) return y;
      const weight = w.reduce((s, f, j) => s + f * v[j].weight, 0);
      for (const edge of edges) {
        const { d, t } = edge.project(p);
        if (d > eps) continue;
        const h = edge.height(t);
        if (!(h > land + 0.04 && h < land + 0.06)) throw Error('Odstup líce mimo 0–20 mm.');
        if (head && edge === edges[3]) {
          const deck = deckAt?.(...edge.project(p).q);
          if (deck != null) return deck + 0.04;
        }
        return h;
      }
      const rise = head ? w.reduce((s, f, j) => s + f * v[j].rise, 0) : 0;
      return Math.max(land + 0.015, y + weight * (land + 0.04 - y)) + rise;
    };
    const box = bounds(tri);
    fields.add('join', { active, tri, box, height }, box.x0, box.z0, box.x1, box.z1);
    hasSeam ||= active;
  }
  if (!hasSeam) throw Error('Chybí styk terénu s deskou.');

  // Úplné obdélníky #654. Vně zůstává původní rovina pásu.
  const rectangles: Point[][] = [
    [[400, -650], [400, -580], [450, -580], [450, -650]],
    [[290, -930], [290, -850], [480, -850], [480, -930]],
  ];
  const heights = new Map<string, number>();
  const shared: [Buf, number, string][] = [];
  function connect(g: RoadGeo) {
    const out = new Buf();
    for (let i = 0; i < g.index.length; i += 3) {
      const first = g.index[i], code = g.road[first * 4 + 3], k = code >> 8;
      const adapt = k === KIND.carriage || k === KIND.nonAsphalt || k === KIND.tram
        || k === KIND.zebra || k === KIND.stopline || k === KIND.arrow;
      const poly = [0, 1, 2].map((j): Vertex => {
        const a = g.index[i + j], p: Point = [g.position[3*a], g.position[3*a+2]];
        // Svislý bok horní vozovky vede pod deskou i přes přechod.
        // Zachovat patu zdi, horní hranu schovat pod skutečný líc.
        const u = g.road[4*a];
        const lid = k === KIND.curb && (code & 8) && u === -9 && g.road[4*a+2] === 5 ? deckAt?.(...p) : null;
        const y = g.position[3*a+1];
        return { p: adapt ? snap(p) : p, y: lid == null ? y : Math.min(y, lid - 0.08), u, s: g.road[4*a+1], mask: g.mask[a] };
      });
      const emit = (p: Vertex[], height?: (v: Vertex, head?: boolean) => number, head = false, surface = code) => {
        if (height) p = withKnots(p);
        const ids = p.map(v => {
          const x = Math.fround(v.p[0]), z = Math.fround(v.p[1]);
          const y = (height ? height(v, head) : v.y) + (head ? RAIL_HEAD.lift * Math.max(0, 1 - seams[3].project(v.p).d / 3) : 0);
          if (adapt && !head) {
            const key = x + ':' + z;
            heights.set(key, Math.max(y, heights.get(key) ?? -Infinity));
            shared.push([out, out.pos.length + 1, key]);
          }
          return out.v(x, y, z, [g.color[3*first], g.color[3*first+1], g.color[3*first+2]],
            v.u, v.s, g.road[4*first+2], surface, v.mask / 255, g.lane[first]);
        });
        // Po převodu na Float32 mohou dva průsečíky splynout.
        const xz = (j: number): Point => [out.pos[3*j], out.pos[3*j+2]];
        for (let j = 2; j < ids.length; j++) {
          const a = ids[0], b = ids[j-1], c = ids[j];
          const det = cross(xz(a), xz(b), xz(c));
          if (det === 0 && adapt) continue;
          if (adapt && det > 0) out.idx.push(a, c, b);
          else out.idx.push(a, b, c);
        }
      };
      const box = bounds(poly.map(point));
      const radius = Math.max(box.x1 - box.x0, box.z1 - box.z0) / 2 + eps;
      const candidates = adapt ? fields.query((box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, radius)
        .filter(f => intersects(f.box, box)) : [];
      if (!candidates.some(f => f.active)) {
        emit(poly);
        continue;
      }
      const rect = rectangles.find(r => intersects(bounds(r), box))!;
      const { inside, outside } = partition(poly, rect, point, mix);
      for (const p of outside) emit(p);
      const area = (p: Vertex[]) => p.slice(2).reduce((s, v, j) => s + cross(p[0].p, p[j+1].p, v.p), 0);
      let missing = area(inside);
      for (const field of candidates) {
        const part = partition(inside, field.tri, point, mix).inside;
        // Pouhý dotyk po hraně není plocha. Po zaokrouhlení tří
        // kolineárních bodů na Float32 by z něj vznikla falešná jehla.
        if (Math.abs(area(part)) < 1e-10) continue;
        missing -= area(part);
        // Na východě končí hlava z desky 3 cm nad pásem. Ve styku se všechny pásy
        // srovnají do jedné roviny a asfalt může ocel zakrýt. Spusť ji plynule
        // na stejnou osu v souřadnicích pásu, bez posunu asfaltu a žlábku.
        if (k === KIND.tram && part.some(v => seams[3].project(v.p).d < 3)
            && poly.some(v => Math.abs(v.u) >= g.road[4*first+2] - eps)) {
          // Oddělit lože ve stejném řezu jako hlavy. Při šikmém pohledu by
          // původní malba pod zvýšenou hlavou vytvořila druhou kolejnici.
          const uv = (v: Vertex): Point => [v.u, seams[3].project(v.p).d];
          const hw = g.road[4*first+2] + eps;
          const bed = partition(part, [[-hw, -1], [hw, -1], [hw, 3], [-hw, 3]], uv, mix);
          for (const outside of bed.outside) emit(outside, field.height);
          if (bed.inside.length) emit(bed.inside, field.height, false, code | RAIL_BED_ONLY);
          for (const sign of [-1, 1]) {
            const a = sign * RAIL_HEAD.from, b = sign * RAIL_HEAD.to;
            const head = partition(part, [[a, -1], [b, -1], [b, 3], [a, 3]],
              uv, mix).inside;
            if (head.length && Math.abs(area(head)) > 1e-10) emit(head, field.height, true);
          }
        } else emit(part, field.height);
      }
      if (Math.abs(missing) > 1e-6) throw Error('Neúplné napojení na terén.');
    }
    return out;
  }

  const buffers = cut.map(g => g && connect(g));
  // Nezaměnit atributy různých pásů; v témže XZ ale jediná výška
  // i přes hranici kvadrantů. Horní obálka zachovává odstup.
  for (const [out, i, key] of shared) out.pos[i] = heights.get(key)!;
  return buffers.map((out): RoadGeo | null => out && ({
    position: new Float32Array(out.pos), color: new Uint8Array(out.col), road: new Float32Array(out.road),
    mask: new Uint8Array(out.mask), lane: new Uint16Array(out.lane), index: new Uint32Array(out.idx),
  }));
}

/** Ještě mimo obě záplaty #654: držet jemný krok nad pokračováním
 * vybraných pásů až k jejich konci, ne měnit výšku těchto cest při SNAP.
 * Obálky na mřížce DMR, odvozené z trojúhelníků po ořezu #656. */
export const STEFANIK_APPROACH_BOX = { x0: 160, x1: 520, z0: -920, z1: -480 } as const;

export function refineStefanikApproach(x: number, z: number, size: number) {
  if (size <= 10) return false;
  const overlaps = (a: number, b: number, c: number, d: number) =>
    x < c && x + size > a && z < d && z + size > b;
  return overlaps(480, -920, 520, -900) || overlaps(480, -900, 500, -880)
    || overlaps(200, -880, 280, -860) || overlaps(160, -860, 240, -840)
    || overlaps(160, -840, 200, -820) || overlaps(420, -580, 440, -520) || overlaps(440, -560, 460, -480);
}

/**
 * Východní konec typového chodníku mezi tratěmi (jen ověřený výběr #656).
 * Příčné řezy mají shodnou podélnou souřadnici aRoad.y. V každém z nich
 * sevřít původní pás do mezery okolo jeho středu; nepřesouvat žádnou kolej.
 * Obrubník jede s vnitřní hranou. Zachovat i původní příčný sklon a schod.
 */
export function stefanikRefuge(g: RoadGeo, rails: readonly Point[][]): RoadGeo {
  const pos = g.position;
  const xy = (i: number): Point => [pos[3*i], pos[3*i+2]];
  const sections = new Map<number, number[]>();
  for (let i = 0; i < pos.length / 3; i++) {
    const k = g.road[4*i+3] >> 8;
    if (k !== KIND.sidewalk && k !== KIND.curb) continue;
    if (k === KIND.curb && g.road[4*i+3] & 8) continue; // opěrná zeď, ne obruba
    const p = xy(i), u = axis.lateral(...p), r = axis.station(...p) - skew*u;
    if (u < 48 || u > 94 || r < 274 || r > 279 || g.road[4*i] >= 0) continue;
    const s = g.road[4*i+1];
    if (!sections.has(s)) sections.set(s, []);
    sections.get(s)!.push(i);
  }
  if (!sections.size) return g;
  const position = pos.slice();
  for (const ids of sections.values()) {
    const walk = ids.filter(i => g.road[4*i+3] >> 8 === KIND.sidewalk);
    const left = walk.find(i => g.road[4*i] < -7);
    const right = walk.find(i => g.road[4*i] === -5);
    if (left === undefined || right === undefined) throw Error('Neúplný řez chodníku.');
    const a = xy(left), b = xy(right);
    const width = Math.hypot(a[0] - b[0], a[1] - b[1]);
    let lo = 0, hi = 1;
    for (const rail of rails) for (let j = 1; j < rail.length; j++) {
      const c = rail[j-1], d = rail[j];
      if (cross(a, b, c) * cross(a, b, d) > 0) continue;
      const t = cross(c, d, a) / (cross(c, d, a) - cross(c, d, b));
      if (t < 0.5) lo = Math.max(lo, t + 0.18/width);
      else if (t >= 0.5) hi = Math.min(hi, t - 0.18/width);
    }
    if (!((hi-lo)*width > 0.9)) throw Error('Nedostatek místa mezi kolejnicemi.');
    for (const i of ids) {
      const outer = g.road[4*i] < -7;
      const v = outer ? left : right;
      if (xy(i).some((n, k) => n !== xy(v)[k])) throw Error('Neshoda obruby.');
      const t = outer ? lo : hi;
      for (let k = 0; k < 3; k++) {
        const a = pos[3*left+k], b = pos[3*right+k];
        position[3*i+k] = a + t*(b-a) + (pos[3*i+k] - pos[3*v+k]);
      }
    }
  }
  return { ...g, position };
}

/** Původní řezy #654 procházejí i skoro rovinnými částmi uvnitř buněk
 * DMR. Přetriangulovat jejich vějíře bez dalšího dělení až do dálky.
 * Zachovat uzly DMR i obě čela, nezměnit půdorys ani neotevřít okraj. */
export function stefanikGround(join: BufferGeometry, simplifyInterior?: (x:number,z:number) => boolean) {
  const pos = join.getAttribute('position'), index = join.getIndex();
  if (!pos || !index) throw Error('Chybí síť terénu.');
  const points = Array.from({ length: pos.count }, (_, i): Point => [pos.getX(i), pos.getZ(i)]);
  const faces = Array.from({ length: index.count / 3 }, (_, i) => [0, 1, 2].map(j => index.getX(3*i+j)));
  const fans = points.map(() => new Set<number[]>());
  for (const f of faces) for (const i of f) fans[i].add(f);
  const y = (i: number) => pos.getY(i);
  for (const [i, p] of points.entries()) {
    if ((p[0] % 10 === 0 && p[1] % 10 === 0 && !simplifyInterior?.(p[0],p[1])) || seams.some(s => s.project(p).d <= eps)) continue;
    // Okolí vrcholu tvoří disk, na obvodu půldisk (vstup #654).
    const fan = [...fans[i]];
    const count = (j: number) => fan.filter(f => f.includes(j)).length;
    const adjacent = [...new Set(fan.flat())].filter(j => j !== i);
    const boundary = adjacent.filter(j => count(j) === 1);
    // Na okraji jen dělicí bod přímého úseku.
    if (boundary.length && (boundary.length !== 2 || cross(p, points[boundary[0]], points[boundary[1]]) !== 0)) continue;
    let best = 0.00005, target = -1;
    for (const j of boundary.length ? boundary : adjacent) {
      let error = 0;
      for (const f of fan) {
        if (f.includes(j)) continue;
        const [u, v, w] = f.map(k => points[k === i ? j : k]);
        if (cross(u, v, w) >= -1e-8) { error = Infinity; break; }
        // Zbývající dva body nemění polohu. V novém vrcholu musí
        // výška ležet v původní rovině s místní tolerancí (0,05 mm).
        const [a, b, c] = f.map(k => points[k]);
        const h = (y(f[0])*cross(points[j], b, c) + y(f[1])*cross(a, points[j], c)
          + y(f[2])*cross(a, b, points[j])) / cross(a, b, c);
        error = Math.max(error, Math.abs(h - y(j)));
      }
      if (error < best) { best = error; target = j; }
    }
    if (target < 0) continue;
    for (const f of fan) {
      if (f.includes(target)) {
        for (const k of f) fans[k].delete(f);
        f.length = 0;
      } else {
        f[f.indexOf(i)] = target;
        fans[target].add(f);
      }
    }
  }
  const geo = new BufferGeometry();
  const used = [...new Set(faces.flat())];
  const ids = new Map(used.map((j, i) => [j, i]));
  const xyz = used.flatMap(i => [pos.getX(i), y(i), pos.getZ(i)]);
  geo.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  geo.setIndex(faces.flat().map(j => ids.get(j)!));
  geo.computeVertexNormals();
  return geo;
}

/** Hrubý čtverec u jemné sítě. Krátké úhlopříčky místo nového
 * středu; vnější obvod včetně všech dělicích bodů musí zůstat celý. */
export function stefanikFan(ring: number[], x: (i: number) => number, z: (i: number) => number, index: number[]) {
  const area = (i: number, j: number, k: number) => (x(j) - x(i)) * (z(k) - z(i)) - (x(k) - x(i)) * (z(j) - z(i));
  while (ring.length > 3) {
    let best = Infinity, at = -1;
    for (const [i, j] of ring.entries()) {
      const a = ring.at(i-1)!, b = ring[(i+1)%ring.length];
      if (area(a, j, b) >= 0 || !ring.some(k => area(a, b, k) < 0)) continue;
      const d = (x(a)-x(b))**2 + (z(a)-z(b))**2;
      if (d < best) { at = i; best = d; }
    }
    if (at < 0) throw Error('Neplatný okraj clipmapy.');
    index.push(ring.at(at-1)!, ring[at], ring[(at+1)%ring.length]);
    ring.splice(at, 1);
  }
  index.push(...ring);
}
