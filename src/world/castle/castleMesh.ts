// Trojúhelníky Hradu z castlePlan.ts pro dlaždice (LOD0), vzdálené bloky (LOD1) i pochozí střechy.
import { Color, ShapeUtils, Vector2 } from 'three';
import { STYLE_FLAG } from '../facade';
import { PROFILE_FLAG } from '../modernFacadeProfile';
import { DAY_BACK, passageMark } from '../passageDay';
import { PASSAGE_FIXTURE, PASSAGE_H, PASSAGE_SIDE } from '../passageShape';
import { COVER } from '../roofDetails';
import { BARE_WALL, CASTLE_CODE, CASTLE_DATUM, CASTLE_FAR, CASTLE_STREET_SCALE } from './castleFacade';
import { CASTLE_PASSAGES, castleHalls, gateSlab, hallFaces, hallFloor, hallFronts, hallHalf, hallLights, hallOutline, hallPortals, openRanges, type Hall, type Passage, type Portal } from './castlePassages';
import { CATHEDRAL_PARTS } from './cathedralPlan';
import { EAST_GATE, EAST_PASSAGES } from './blackTowerPlan';
import { PORTICO, PORTICO_BACK, porticoBack, porticoSolids } from './porticoPlan';
import { LOBKOWICZ, LOBKOWICZ_PASSAGES } from './lobkowiczPlan';
import { BALCONY, balconyCollision, CASTLE_COVERED, PALACE_PARTS, FRAME, FRONT, GATE, type Block, type CastlePart, type Plate, type P2, type P3, type Recess, type Slab, type Slope, type Wall } from './castlePlan';

/** Trojúhelník ve světě s normálou a atributy aFac po vrcholech; `eave` = okap pro odtávání sněhu (jen střechy). */
export interface CastleTri { eastGate?: true; p: number[]; n: [number, number, number]; /** normály po vrcholech u oblých ploch */ ns?: number[]; e: number[]; color: string; eave?: number }

/** Části Hradu podle budovy OSM, která geometrii nese; obrys v rámci `FRAME` potřebují jen stany kaplí. */
export const CASTLE_PARTS: ReadonlyMap<number, (ring: readonly P2[]) => CastlePart> = new Map([...PALACE_PARTS, ...CATHEDRAL_PARTS]);

const C = Math.cos(FRAME.a), S = Math.sin(FRAME.a);
export const toWorld = (u: number, v: number): [number, number] => [FRAME.x + u * C - v * S, FRAME.z + u * S + v * C];
const toFrame = (x: number, z: number): P2 => [(x - FRAME.x) * C + (z - FRAME.z) * S, -(x - FRAME.x) * S + (z - FRAME.z) * C];
/** běžná rozteč os jižního křídla: 22 os na 73 m mezi okapovými svody */
const AXIS = 3.3;
function quad(out: CastleTri[], pts: P3[], uv: number[][], color: string, eave?: number, up = false, normals?: readonly P3[]): void {
  const w = pts.map(([u, v, y]) => { const [x, z] = toWorld(u, v); return [x, y, z]; });
  for (const idx of pts.length === 3 ? [[0, 1, 2]] : [[0, 1, 2], [0, 2, 3]]) {
    const [a, b, c] = idx.map((i) => w[i]);
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n: [number, number, number] = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const l = Math.hypot(...n);
    if (l < 1e-3) continue;
    const flip = up && n[1] < 0;
    n = n.map((x) => (flip ? -x : x) / l) as [number, number, number];
    const order = flip ? [idx[0], idx[2], idx[1]] : idx;
    const ns = normals && order.flatMap((i) => { const [u, v, y] = normals[i]; return [u * C - v * S, y, u * S + v * C]; });
    out.push({ p: order.flatMap((i) => w[i]), n, ns, e: order.flatMap((i) => uv[i]), color, eave });
  }
}

/**
 * Stěna s výklenkem: otvor po obvodu oblouku a za ním poloviční válec s čtvrtkoulí. `at` = bod v metrech podél stěny
 * od jejího středu, ve výšce a před lícem; `uv` = atributy líce.
 */
function recessed(out: CastleTri[], r: Recess, half: number, low: number, top: number, color: string, at: (x: number, y: number, z: number) => P3, uv: (x: number, y: number) => number[]): void {
  const N = 6, ROWS = N / 2, { hw, y0, spring, depth } = r;
  const face = (...q: P2[]) => quad(out, q.map(([x, y]) => at(x, y, 0)), q.map(([x, y]) => uv(x, y)), color);
  const cos = (i: number) => (i * 2 === N ? 0 : Math.cos(Math.PI * (1 - i / N))), sin = (i: number) => (i % N ? Math.sin((Math.PI * i) / N) : 0);
  face([-half, low], [-hw, low], [-hw, top], [-half, top]); face([hw, low], [half, low], [half, top], [hw, top]); face([-hw, low], [hw, low], [hw, y0], [-hw, y0]);
  // spodní řádka je válec, další klenou konchu ve stejných úhlech jako obvod otvoru (jinak zůstane štěrbina); poslední končí ve vrcholu
  const row = (j: number): [number, number] => (j < 1 ? [1, y0] : j > ROWS ? [0, spring + hw] : [Math.cos(((j - 1) / ROWS) * Math.PI / 2), spring + hw * Math.sin(((j - 1) / ROWS) * Math.PI / 2)]);
  const inner = (i: number, j: number): P3 => { const [k, y] = row(j); return at(hw * k * cos(i), y, -depth * k * sin(i)); };
  for (let i = 0; i < N; i++) {
    const [a, b] = [i, i + 1].map((t): P2 => [hw * cos(t), spring + hw * sin(t)]);
    face(a, b, [b[0], top], [a[0], top]);
    for (let j = 0; j <= ROWS; j++) {
      const lo = bare(row(j)[1]), hi = bare(row(j + 1)[1]);
      if (j < ROWS) quad(out, [inner(i, j), inner(i + 1, j), inner(i + 1, j + 1), inner(i, j + 1)], [lo, lo, hi, hi], r.color);
      else quad(out, [inner(i, j), inner(i + 1, j), inner(i, j + 1)], [lo, lo, hi], r.color);
    }
    if (i) quad(out, [inner(0, 0), inner(i, 0), inner(i + 1, 0)], [bare(y0), bare(y0), bare(y0)], r.color, undefined, true);
  }
}

/** Hmota Nového paláce nese i otvory a chodby průchodů. */
const PALACE = 3367557;
const PASSAGES: ReadonlyMap<number, readonly Passage[]> = new Map([[PALACE, CASTLE_PASSAGES], [LOBKOWICZ, LOBKOWICZ_PASSAGES], [EAST_GATE, EAST_PASSAGES]]);
const halls = new Map<number, Hall[]>();
/** chodby budovy; severní křídlo II. nádvoří a ostatní části žádné vlastní nemají */
function hallsOf(id: number): Hall[] {
  const ways = PASSAGES.get(id);
  if (!ways) return [];
  let list = halls.get(id);
  if (!list) halls.set(id, (list = castleHalls(PALACE_PARTS.get(id)!().walls, ways)));
  return list;
}
export const palaceHalls = (): Hall[] => hallsOf(PALACE);
export const palacePortals = (): Portal[] => palaceHalls().flatMap(hallPortals);
export const lobkowiczPortals = (): Portal[] => hallsOf(LOBKOWICZ).flatMap(hallPortals);
export const eastGatePortals = (): Portal[] => hallsOf(EAST_GATE).flatMap(hallPortals);

/** Vnitřek průchodů: omítka se světlem lamp a svítidla svítící v noci jako v ostatních domech. */
export const HALL_COLOR = { wall: '#aba084', vault: '#aba084', plinth: '#8d8370', lamp: '#9d8567', floor: '#8f8b84', ceiling: '#c6c1b3' } as const;
const HALL_SIDE = Object.fromEntries(Object.entries(HALL_COLOR).map(([k, c]) => [k, `#${new Color(c).multiplyScalar(PASSAGE_SIDE.tone).getHexString()}`])) as Record<keyof typeof HALL_COLOR, string>;
function hall(out: CastleTri[], h: Hall, fine = false): void {
  const [f, g] = h.ends.map((e) => e.at), du = g[0] - f[0], dv = g[1] - f[1];
  // výška nad dlažbou + 1: podle ní má omítka v Ultra špínu u soklu (ultra/passagePlaster.ts), domy tu mají nulu
  const along = ([u, v]: readonly number[]): number => ((u - f[0]) * du + (v - f[1]) * dv) / (du * du + dv * dv), len = Math.hypot(du, dv);
  const rise = (q: readonly number[]): number => q[2] - hallFloor(h, along(q)) + 1;
  for (const { p, tone, toward: c, n: round, side, back } of hallFaces(h, fine)) {
    const [a, b, d] = p, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    // rámec (u, v, výška) má proti světu prohozené osy, normála míří opačně než vektorový součin
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], inward = n[0] * (c[0] - a[0]) + n[1] * (c[1] - a[1]) + n[2] * (c[2] - a[2]) < 0;
    const dark = side && !fine;
    // denní světlo od obou ústí (passageDay.ts); koncová zeď je k vlastnímu ústí zády
    const mark = (q: readonly number[]): [number, number] => (tone === 'lamp' ? PASSAGE_FIXTURE : passageMark(back === 0 ? DAY_BACK : along(q) * len, back === 1 ? DAY_BACK : (1 - along(q)) * len));
    const face = inward ? p : [...p].reverse();
    quad(out, face as P3[], face.map((q) => [...mark(q), dark ? PASSAGE_SIDE.mark : 0, rise(q)]), dark ? HALL_SIDE[tone] : HALL_COLOR[tone], undefined, false, round && (inward ? round : [...round].reverse()));
  }
}
/** Stěny chodeb pro kolize ve světových souřadnicích, [ax, az, bx, bz, dlažba]. */
export const castleHallWalls = (id: number): number[][] => (hallsOf(id).flatMap((h) => [...hallOutline(h), ...hallFronts(h)].map(([a, b]) => [...toWorld(...a), ...toWorld(...b), Math.max(...h.floor)])));

/** Deska Matyášovy brány nad průchodem ve světě [ax, az, bx, bz, spodek, vršek]: pro kameru, dron a letadla, chodci projdou pod ní. */
export const castleGateSlab = (id: number): number[][] => (hallsOf(id).flatMap((h) => gateSlab(h, Math.max(...h.floor) + PASSAGE_H).map(([a, b, y0, y1]) => [...toWorld(...a), ...toWorld(...b), y0, y1])));

/** Severní křídlo II. nádvoří: kreslí ho hmota paláce, kolize má z vlastního obrysu OSM. */
const NORTH_WING = 1052956887;
/** Matyášova brána je v OSM i samostatný hranol; v kolizích ho nahrazují líce brány z hallFronts. */
export const GATE_BLOCK = 479512076;
/** Osy chodeb ve světě [ax, az, bx, bz], dlažba u konců a poloviční šířka: podle nich jsou v kolizích otvory v průčelích i volné místo uvnitř. */
export const castleHallAxes = (id: number): { line: number[]; floor: readonly [number, number]; half: number }[] => (hallsOf(id === NORTH_WING ? PALACE : id).map((h) => ({ line: h.ends.flatMap((e) => toWorld(...e.at)), floor: h.floor, half: hallHalf(h) })));

/** Svítidla chodeb pro mapu světla lamp: poloha ve světě a dlažba pod nimi; nízké `h` dá pod svítidlem kruh světla a mezi svítidly tmu. */
export const castleHallLights = (id: number): { x: number; z: number; y: number; h: number; power: number }[] => (hallsOf(id).flatMap((hall) => hallLights(hall).map(({ t, off }) => {
  const [a, b] = hall.ends, du = b.at[0] - a.at[0], dv = b.at[1] - a.at[1], k = off / Math.hypot(du, dv), [x, z] = toWorld(a.at[0] + du * t - dv * k, a.at[1] + dv * t + du * k);
  return { x, z, y: hallFloor(hall, t), h: 1.3, power: 1.15 };
})));

/** Pole stěny s otvorem: holá omítka, zbytek průčelí kreslí shader. */
function opening(out: CastleTri[], x0: number, x1: number, low: number, { u, half, crest, row: top }: Portal, color: string, at: (x: number, y: number) => P3): void {
  const face = (...q: P2[]) => quad(out, q.map(([x, y]) => at(x, y)), q.map(([, y]) => bare(y)), color);
  face([x0, low], [u - half, low], [u - half, top], [x0, top]); face([u + half, low], [x1, low], [x1, top], [u + half, top]);
  for (let i = 0; i + 1 < crest.length; i++) { const [[a, y0], [b, y1]] = [crest[i], crest[i + 1]]; face([u + a, y0], [u + b, y1], [u + b, top], [u + a, top]); }
}

function wall(out: CastleTri[], { p, top, low, front, color, axes, recess }: Wall, portals: readonly Portal[] = []): void {
  for (let i = 0; i + 1 < p.length; i++) {
    const [a, b] = [p[i], p[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.05) continue;
    const n = axes?.[i] || Math.max(1, Math.round(len / AXIS));
    // u se měří v násobcích zaokrouhlené rozteče, ať osy sednou na délku; pole sálu nad 7,99 m tím okna o čtvrtinu rozšíří
    const bay = Math.min(799, Math.round((len / n) * 100));
    const z = Math.round(len * 20) / 20 + CASTLE_CODE * PROFILE_FLAG, w = front * STYLE_FLAG + bay;
    if (recess) {
      const du = (b[0] - a[0]) / len, dv = (b[1] - a[1]) / len, mu = (a[0] + b[0]) / 2, mv = (a[1] + b[1]) / 2;
      recessed(out, recess, len / 2, low, top, color, (x, y, d) => [mu + du * x - dv * d, mv + dv * x + du * d, y], (x, y) => [(x / len + 0.5) * ((n * bay) / 100), y - CASTLE_DATUM, z, w]);
      continue;
    }
    const y0 = low - CASTLE_DATUM, y1 = top - CASTLE_DATUM, end = (n * bay) / 100;
    const open = openRanges(portals.filter((q) => q.seg === i), len / n, len);
    if (open.length) {
      const at = (x: number, y: number): P3 => [a[0] + (b[0] - a[0]) * x / len, a[1] + (b[1] - a[1]) * x / len, y];
      const part = (x0: number, x1: number, lo: number, hi: number) => { if (x1 - x0 > 0.01) quad(out, [at(x0, lo), at(x1, lo), at(x1, hi), at(x0, hi)], [[x0, lo], [x1, lo], [x1, hi], [x0, hi]].map(([x, y]) => [x / len * end, y - CASTLE_DATUM, z, w]), color); };
      let x = 0;
      for (const { x0, x1, portal } of open) { part(x, x0, low, top); opening(out, x0, x1, low, portal, portal.gate ? GATE : color, at); x = x1;
        // nad nízkým vchodem pokračují okna, jen pole vysokého oblouku vedle zůstane až po jeho horní mez hladké, ať okno nepřeřízne
        const tall = open.find((q) => q.portal.row > portal.row && q.full[0] < x1 && q.full[1] > x0), a0 = tall ? Math.max(x0, tall.full[0]) : x1, a1 = tall ? Math.min(x1, tall.full[1]) : x1;
        part(x0, a0, portal.row, top);
        if (tall && a1 - a0 > 0.01) { const row = tall.portal.row; quad(out, [at(a0, portal.row), at(a1, portal.row), at(a1, row), at(a0, row)], [portal.row, portal.row, row, row].map(bare), color); part(a0, a1, row, top); part(a1, x1, portal.row, top); }
      }
      part(x, len, low, top);
      continue;
    }
    quad(out, [[...a, low], [...b, low], [...b, top], [...a, top]] as P3[], [[0, y0, z, w], [end, y0, z, w], [end, y1, z, w], [0, y1, z, w]], color);
  }
}

/** aFac holé zdi bez kresby: výška nad datem se skrývá v x (BARE_WALL), aby noční nasvícení sláblo jako na průčelí. */
const bare = (y: number): number[] => [BARE_WALL + Math.max(0, y - CASTLE_DATUM), -1, 0, 0];

/** Pás mezi okapem a hřebenem: body obou čar se střídají podle poměrné délky, jeden bod hřebene dává valbu. */
function slope(out: CastleTri[], { eave: lower, ridge: upper, color, tile, copper, gable, front }: Slope): void {
  const share = (p: readonly P3[]) => {
    const s = [0];
    for (let i = 1; i < p.length; i++) s.push(s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    return s.map((x) => x / (s[s.length - 1] || 1));
  };
  const sl = share(lower), su = share(upper), mark = copper ? COVER.copper : tile ? COVER.tile : COVER.slate;
  const base = Math.min(...lower.map((p) => p[2]));
  const tri = (pts: P3[]) => {
    if (gable && front) {
      // kreslený štít: u od okraje okapu, rozteč = polovina šířky, takže střed štítu leží v u = bay
      const [a, b] = lower, len = Math.hypot(b[0] - a[0], b[1] - a[1]), bay = Math.round(len * 50);
      const z = Math.round(len * 20) / 20 + CASTLE_CODE * PROFILE_FLAG;
      return quad(out, pts, pts.map((p) => [(((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)) * bay / 50, p[2] - CASTLE_DATUM, z, front * STYLE_FLAG + bay]), color);
    }
    if (gable) return quad(out, pts, pts.map(([, , y]) => bare(y)), color);
    const [a, b, c] = pts;
    // krytina: metry podél okapu a po spádu (záporné v odlišuje stěny)
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const nu = e[1] * f[2] - e[2] * f[1], nv = e[2] * f[0] - e[0] * f[2], ny = e[0] * f[1] - e[1] * f[0];
    const h = Math.hypot(nu, nv) || 1, l = Math.hypot(h, ny) || 1;
    const uv = pts.map(([u, v, y]) => [(u * -nv + v * nu) / h, -1 - Math.max(0, (y - base) * l / h), mark, 0]);
    quad(out, pts, uv, color, base, true);
  };
  if (!upper.length) return ShapeUtils.triangulateShape(lower.map(([u, v]) => new Vector2(u, v)), []).forEach((t) => tri(t.map((i) => lower[i])));
  let i = 0, j = 0;
  while (i < lower.length - 1 || j < upper.length - 1) {
    const stepLow = j >= upper.length - 1 || (i < lower.length - 1 && sl[i + 1] <= su[j + 1]);
    if (stepLow) { tri([lower[i], lower[i + 1], upper[j]]); i++; } else { tri([lower[i], upper[j + 1], upper[j]]); j++; }
  }
}

function blockRing(b: Block): P2[] {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  const at = (x: number, z: number): P2 => [b.c[0] + x * c - z * s, b.c[1] + x * s + z * c];
  return [at(-b.w / 2, b.d / 2), at(b.w / 2, b.d / 2), at(b.w / 2, -b.d / 2), at(-b.w / 2, -b.d / 2)];
}

export function blockSolid(b: Block) {
  return { p: blockRing(b).flatMap(([u,v]) => toWorld(u,v)), base: b.y0, top: b.y1 };
}

function block(out: CastleTri[], b: Block): void {
  const ring = blockRing(b);
  const low = bare(b.y0), top = bare(b.y1);
  for (let i = 0; i < 4; i++) {
    const p = ring[i], q = ring[(i + 1) % 4];
    quad(out, [[...p, b.y0], [...q, b.y0], [...q, b.y1], [...p, b.y1]] as P3[], [low, low, top, top], b.color);
  }
  quad(out, ring.map((p) => [...p, b.y1] as P3), [top, top, top, top], b.cap ?? b.color, undefined, true);
}

function plate(out: CastleTri[], { c, a, pts, z0, z1, color }: Plate): void {
  const cos = Math.cos(a), sin = Math.sin(a);
  const at = ([x, y]: P2, z: number): P3 => [c[0] + x * cos - z * sin, c[1] + x * sin + z * cos, y];
  for (const t of ShapeUtils.triangulateShape(pts.map(([x, y]) => new Vector2(x, y)), [])) quad(out, t.map((i) => at(pts[i], z1)), t.map((i) => bare(pts[i][1])), color);
  if (z0 === undefined) return;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], lo = bare(p[1]), hi = bare(q[1]);
    quad(out, [at(p, z0), at(q, z0), at(q, z1), at(p, z1)], [lo, hi, hi, lo], color);
  }
}

function slab(out: CastleTri[], { pts, y0, y1, color, shape }: Slab): void {
  const lo = bare(y0), hi = bare(y1), up = (y: number) => ([u, v]: P2): P3 => [u, v, y];
  const side = (p: P2, q: P2) => quad(out, [[...p, y0], [...q, y0], [...q, y1], [...p, y1]], [lo, lo, hi, hi], color);
  if (shape === 'rail') return pts.slice(1).forEach((q, i) => { side(pts[i], q); side(q, pts[i]); });
  // boky míří ven, když obrys běží proti směru hodin při pohledu shora
  const area = pts.reduce((sum, [u, v], i) => { const [p, q] = pts[(i + 1) % pts.length]; return sum + u * q - p * v; }, 0), ring = area < 0 ? pts : [...pts].reverse();
  ring.forEach((p, i) => side(p, ring[(i + 1) % ring.length]));
  if (shape === 'rim') return;
  for (const t of ShapeUtils.triangulateShape(ring.map(([u, v]) => new Vector2(u, v)), [])) {
    const f = t.map((i) => ring[i]), turn = (f[1][0] - f[0][0]) * (f[2][1] - f[0][1]) - (f[1][1] - f[0][1]) * (f[2][0] - f[0][0]);
    const down = turn > 0 ? f : [f[0], f[2], f[1]];
    quad(out, down.map(up(y0)), [lo, lo, lo], color);
    quad(out, down.map(up(y1)), [hi, hi, hi], color, undefined, true);
  }
}

export const castlePlates = (list: readonly Plate[]): CastleTri[] => { const out: CastleTri[] = []; for (const p of list) plate(out, p); return out; };

type Round = { x: number; y: number; z: number; tris: CastleTri[] };
const rounds = new Map<number, Round[]>();
/** Jemné pasy a ústí kleneb pro Ultra po chodbách, se středem chodby pro výběr podle vzdálenosti. */
export function castleRounds(id: number): Round[] {
  const ready = rounds.get(id);
  if (ready) return ready;
  const list = hallsOf(id).filter((h) => !h.doors.length).map((h) => {
    const tris: CastleTri[] = [], [a, b] = h.ends, [x, z] = toWorld((a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2);
    hall(tris, h, true);
    return { x, y: hallFloor(h, 0.5) + 2, z, tris };
  });
  if (list.length) rounds.set(id, list);
  return list;
}

const cache = new Map<string, CastleTri[]>();
/** Geometrie Hradu nesená budovou OSM `id`, nebo undefined u ostatních budov. */
export function castleTriangles(id: number, far: boolean, ring: ArrayLike<number>): readonly CastleTri[] | undefined {
  const part = CASTLE_PARTS.get(id);
  if (!part) return undefined;
  const key = `${id}|${far}`;
  let list = cache.get(key);
  if (!list) {
    const near = part(Array.from({ length: ring.length / 2 }, (_, i) => toFrame(ring[i * 2], ring[i * 2 + 1]))), { walls, slopes } = far ? near.far : near, out: CastleTri[] = [];
    const passages = far ? [] : hallsOf(id), portals = passages.flatMap(hallPortals);
    walls.forEach((w, i) => wall(out, w, portals.filter((q) => q.wall === i)));
    if (far && id === EAST_GATE) for (const tri of out) tri.eastGate = true;
    for (const h of passages) hall(out, h);
    for (const s of slopes) slope(out, s);
    if (!far) {
      for (const b of near.blocks) block(out, b);
      out.push(...castlePlates(near.plates ?? []));
      for (const b of near.slabs ?? []) slab(out, b);
    }
    cache.set(key, (list = out));
  }
  return list;
}

/** Zapisovač geometrie budov (Builder v buildingGeometry.ts). */
interface Sink {
  v: number;
  setColor(c: Color): void;
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, e0: number, e1: number, e2: number, e3?: number): number;
  tri(a: number, b: number, c: number): void;
  supportTriangle(a: number, b: number, c: number): void;
  roofSnow(start: number, eave: number): void;
}
const tint = new Color();

/** Budovy OSM pod balkonem na III. nádvoří: místo plné kolize jen deska a sokly sloupů, které nese první z nich. */
const BALCONY_IDS = [479465454, 1175378493, 1175378494];
export interface BalconySolids { deck: { p: Float32Array; y: number; underside: number } | null; posts: { p: Float32Array; base: number; top: number }[] }
export function castleBalconySolids(id: number): BalconySolids | undefined {
  if (id === PORTICO || id === PORTICO_BACK) {
    const { deck, posts, ground, under, eave } = porticoSolids();
    const ring = (p: readonly P2[]) => Float32Array.from(p.flatMap(([u, v]) => toWorld(u, v)));
    if (id === PORTICO_BACK) return { deck: null, posts: [{ p: ring(porticoBack()), base: ground, top: under }] };
    return { deck: { p: ring(deck), y: eave, underside: under }, posts: posts.map(p => ({ p: ring(p), base: ground, top: under })) };
  }
  if (!BALCONY_IDS.includes(id)) return undefined;
  if (id !== BALCONY_IDS[0]) return { deck: null, posts: [] };
  const { deck, posts } = balconyCollision(), ring = (p: readonly P2[]) => Float32Array.from(p.flatMap(([u, v]) => toWorld(u, v)));
  return { deck: { p: ring(deck), y: BALCONY.top, underside: BALCONY.under }, posts: posts.map((p) => ({ p: ring(p), base: BALCONY.ground, top: BALCONY.under })) };
}

/** Patří budova k Hradu kreslenému podle castlePlan.ts? */
export const isCastle = (id: number): boolean => CASTLE_PARTS.has(id) || CASTLE_COVERED.has(id);

/** Zapíše část Hradu do dlaždice; s `tile` vzdálený blok LOD1, s `support` jen nosné trojúhelníky střech. */
export function addCastle(gb: Sink, { id, p: ring }: { id: number; p: ArrayLike<number> }, tile?: readonly [number, number], support = false, streetHeight?: (x: number, z: number) => number): void {
  writeCastle(gb, castleTriangles(id, !!tile, ring) ?? [], tile, support, streetHeight);
}
export function writeCastle(gb: Sink, list: readonly CastleTri[], tile?: readonly [number, number], support = false, streetHeight?: (x: number, z: number) => number): void {
  for (const { p, n, ns, e, color, eave, eastGate } of list) {
    if (support && eave === undefined) continue;
    gb.setColor(tint.set(color).multiplyScalar(tile && eave === undefined ? 0.92 : 1));
    const start = gb.v;
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = p.slice(i * 3, i * 3 + 3);
      // Kód 240 je vyhrazený pro plnou zeď východní brány s malovaným průjezdem.
      if (tile && eastGate) {
        gb.vert(x, y, z, ...n, tile[0], tile[1], 0, CASTLE_FAR);
        continue;
      }
      // strmá krytina a plné zdi mají v bloku LOD1 příznak 1: bez nočních oken
      const front = Math.floor(e[i * 4 + 3] / STYLE_FLAG), blind = eave === undefined ? !front || front === FRONT.gable : n[1] < 0.3;
      const farFront = front === FRONT.ladiesStreet || front === FRONT.ladiesGrilled ? FRONT.ladies : Math.min(front, FRONT.lobkowicz);
      if (tile) gb.vert(x, y, z, ...n, tile[0], tile[1], Number(blind), eave === undefined && front ? CASTLE_FAR + farFront : 0);
      else {
        const street = streetHeight && Math.floor(e[i * 4 + 2] / PROFILE_FLAG) === CASTLE_CODE
          ? Math.round(streetHeight(x, z) * 8) / (8 * CASTLE_STREET_SCALE) : 0;
        gb.vert(x, y, z, ns?.[i * 3] ?? n[0], ns?.[i * 3 + 1] ?? n[1], ns?.[i * 3 + 2] ?? n[2], e[i * 4], e[i * 4 + 1], e[i * 4 + 2], e[i * 4 + 3] + street);
      }
    }
    gb.tri(start, start + 1, start + 2);
    if (support) gb.supportTriangle(start, start + 1, start + 2);
    if (eave !== undefined) gb.roofSnow(start, eave);
  }
}
