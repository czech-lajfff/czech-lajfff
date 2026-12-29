// Podloubí v Ultra: historické domy mají křížovou klenbu v každém poli a kamenný pilíř na nároží, ostatní rovný strop; lucerny na řetězu mají všechny.
// Stejně jako u průjezdů (passageVaults.ts) jde o doplněk pod stropem základní sítě; otvory, kolize i ostatní úrovně zůstávají.
import * as THREE from 'three';
import { ringArea } from '../../core/util';
import { ARCADE_H, ARCADE_T, arcadeBays, arcadeFloorAt, arcadeOpenings, type ArcadeEnds, type ArcadeSpan } from '../arcades';
import type { BuildingInfo } from '../Buildings';
import { bayCount, DOOR_GROUP, doorAxisInGroup, wallRuns } from '../facade';
import { addLantern, addPassages, CROWN_TILT, historical, houseColor, Mesh, PASSAGE_SURFACE, PLASTER, STONE } from './passageVaults';

type P2 = readonly [number, number];
type P3 = readonly [number, number, number];
export interface VaultLight { x: number; z: number; y: number }

/** vrchol klenby pod stropem základní sítě a její vzepětí: pata je nad okny i výklady zadní stěny */
const DROP = 0.03, RISE = 0.6;
/** rovné stropy dvou podloubí téhož domu se v rohu překrývají: každý další je o kousek níž, aby spolu neblikaly */
const CEILING_STEP = 0.004;
/** dílků oblouku od osy k patě */
const HALF = 4;
/** lucerna: hloubka od čela, aby se vyhnula značkám dveří 0,9 m od fasády, a nejmenší odstup od zadní stěny */
const LANTERN_D = 1.65, LANTERN_WALL = 0.5;
/** nárožní pilíř: nejmenší šířka zdi od rohu, výška, vyložení jádra a kvádrů, výška kvádru */
const POST = 0.5, POST_H = 3.18, CORE = 0.1, BLOCK = 0.14, COURSE = 0.42;
/** přízemní okno a domovní dveře s ostěním od osy (facadeShader.ts) */
const WINDOW = 0.68, DOOR = 0.9;

const isDoorAxis = (i: number, count: number): boolean => { const group = Math.floor(i / DOOR_GROUP) * DOOR_GROUP; return i - group === doorAxisInGroup(Math.min(DOOR_GROUP, count - group)); };
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Křížová klenba nad čtyřúhelníkem `q` (u0 čelo, u1 čelo, u1 zadní stěna, u0 zadní stěna): dva valené průniky, v diagonálách hrana. */
function addGroin(m: Mesh, q: readonly [P2, P2, P2, P2], crown: number): void {
  const at = (s: number, t: number): P2 => {
    const f = (s + 1) / 2, g = (t + 1) / 2;
    return [lerp(lerp(q[0][0], q[1][0], f), lerp(q[3][0], q[2][0], f), g), lerp(lerp(q[0][1], q[1][1], f), lerp(q[3][1], q[2][1], f), g)];
  };
  const axis = (a: P2, b: P2): { x: number; z: number; half: number } => { const x = b[0] - a[0], z = b[1] - a[1], l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l, half: l / 2 }; };
  const across = [axis(at(-1, 0), at(1, 0)), axis(at(0, -1), at(0, 1))];
  for (const dir of [0, 1] as const) {
    const a = across[dir], b = across[1 - dir];
    for (const side of [-1, 1]) {
      // výseč mezi diagonálami: oblouk běží napříč (s), povrchové přímky k okraji pole (t od |s| do 1)
      let arc = 0, last: P2 | null = null;
      const rows = Array.from({ length: 2 * HALF + 1 }, (_, i) => {
        const w = (i - HALF) / HALF * Math.PI / 2, s = Math.sin(w), c = Math.cos(w), y = crown - RISE * (1 - c), x = s * a.half;
        if (last) arc += Math.hypot(x - last[0], y - last[1]);
        last = [x, y];
        const nx = -RISE * s / a.half, l = Math.hypot(nx, c), k = Math.hypot(1, CROWN_TILT), tilt = -side * CROWN_TILT;
        const n: P3 = [(a.x * nx / l + b.x * tilt) / k, -c / l / k, (a.z * nx / l + b.z * tilt) / k], len = Math.hypot(...n), nn: P3 = [n[0] / len, n[1] / len, n[2] / len];
        return [Math.abs(s), 1].map((t) => { const p = dir ? at(side * t, s) : at(s, side * t); return m.vert([p[0], y, p[1]], nn, arc, t * b.half); });
      });
      for (let i = 1; i < rows.length; i++) { m.tri(rows[i - 1][0], rows[i][0], rows[i][1]); m.tri(rows[i - 1][0], rows[i][1], rows[i - 1][1]); }
    }
  }
}

/**
 * Čelo klenby na konci podloubí: zeď od oblouku ke stropu `top`, `a` u průčelí a `b` u zadní stěny, `n` = ven z chodby.
 * Bez něj by z ulice i od souseda byl vidět volný okraj klenby a mezera nad ním.
 */
function addEndWall(m: Mesh, a: P2, b: P2, n: P2, crown: number, top: number): void {
  const w = Math.hypot(b[0] - a[0], b[1] - a[1]), at = Array.from({ length: 2 * HALF + 1 }, (_, i) => {
    const s = Math.sin((i - HALF) / HALF * Math.PI / 2), g = (s + 1) / 2;
    return { p: [lerp(a[0], b[0], g), lerp(a[1], b[1], g)] as P2, y: crown - RISE * (1 - Math.sqrt(1 - s * s)), u: g * w };
  });
  for (let i = 1; i < at.length; i++) {
    const c = at[i - 1], d = at[i];
    m.quad([[c.p[0], c.y, c.p[1]], [d.p[0], d.y, d.p[1]], [d.p[0], top, d.p[1]], [c.p[0], top, c.p[1]]], [n[0], 0, n[1]], [[c.u, c.y], [d.u, d.y], [d.u, top], [c.u, top]]);
  }
}

/** Rovný strop nad čtyřúhelníkem `q` (pořadí jako addGroin) a pásek od něj k hornímu okraji otvoru `top` na koncích chodby. Strop základní sítě světlo lamp nedostává. */
function addCeiling(m: Mesh, q: readonly [P2, P2, P2, P2], y: number, top: number, ends: readonly [P2 | undefined, P2 | undefined], origin: P2): void {
  const o = q[0], w = Math.hypot(q[1][0] - o[0], q[1][1] - o[1]) || 1, e: P2 = [(q[1][0] - o[0]) / w, (q[1][1] - o[1]) / w];
  // mírný náklon podél chodby: podle vodorovné složky normály se čte světlo lamp (lampLight.ts) a nesmí to být za zadní stěnou
  const t = Math.hypot(1, CROWN_TILT), n: P3 = [e[0] * CROWN_TILT / t, -1 / t, e[1] * CROWN_TILT / t];
  const v = ([x, z]: P2, h: number): P3 => [x, h, z], at = ([x, z]: P2): P2 => [x - origin[0], z - origin[1]], uv = [at(q[0]), at(q[1]), at(q[2]), at(q[3])] as const;
  m.quad([v(q[0], y), v(q[1], y), v(q[2], y), v(q[3], y)], n, uv); // omítka podle polohy od prvního rohu domu: navazující stropy mají stejnou a čísla zůstanou malá
  for (const [a, b, out] of [[q[0], q[3], ends[0]], [q[1], q[2], ends[1]]] as const) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (out) m.quad([v(a, y), v(b, y), v(b, top), v(a, top)], [out[0], 0, out[1]], [[0, y], [l, y], [l, top], [0, top]]);
  }
}

/** Kvádrový pás zdi od rohu `o` ve směru `e` do vzdálenosti `w`, `n` = ven ze zdi; `back` = přesah za roh. */
function addPost(m: Mesh, o: P2, e: P2, n: P2, w: number, back: number, y0: number, y1: number): void {
  const P = (u: number, y: number, d: number): P3 => [o[0] + e[0] * u + n[0] * d, y, o[1] + e[1] * u + n[1] * d];
  const box = (u0: number, u1: number, a: number, b: number, d: number) => {
    m.quad([P(u0, a, d), P(u1, a, d), P(u1, b, d), P(u0, b, d)], [n[0], 0, n[1]], [[u0, a], [u1, a], [u1, b], [u0, b]]);
    for (const [u, s] of [[u0, -1], [u1, 1]] as const) m.quad([P(u, a, 0), P(u, a, d), P(u, b, d), P(u, b, 0)], [e[0] * s, 0, e[1] * s], [[0, a], [d, a], [d, b], [0, b]]);
    for (const [y, s] of [[a, -1], [b, 1]] as const) m.quad([P(u0, y, 0), P(u1, y, 0), P(u1, y, d), P(u0, y, d)], [0, s, 0], [[u0, 0], [u1, 0], [u1, d], [u0, d]]);
  };
  m.paint(STONE, PASSAGE_SURFACE.stone, 0.62);
  box(-back, w, y0, y1, CORE);
  const rows = Math.round((y1 - y0) / COURSE), h = (y1 - y0) / rows;
  for (let i = 0; i < rows; i++) {
    m.paint(STONE, PASSAGE_SURFACE.stone, 0.92 + 0.12 * Math.abs(Math.sin(i * 7.31 + o[0])));
    box(-back - (back ? BLOCK - CORE : 0), w - (i % 2 ? 0.12 : 0), y0 + i * h + 0.02, y0 + (i + 1) * h - 0.01, BLOCK);
  }
}

/** Kolik zdi od konce podloubí `c` (m od začátku úseku stěn, směr `o`) zakryje pilíř, aby neuřízl okno ani dveře; 0 = nevejde se. */
export function postWidth(len: number, c: number, o: 1 | -1, room: number): number {
  const count = bayCount(len), bay = len / count;
  let w = POST;
  for (let k = 0; k < count; k++) {
    const at = ((k + 0.5) * bay - c) * o; // osa od rohu
    if (isDoorAxis(k, count)) { if (at > -DOOR && at - DOOR < w) w = Math.min(w, at - DOOR); }
    else if (at > -WINDOW && at - WINDOW < POST) w = Math.max(w, at + WINDOW);
  }
  return w < 0.2 || w > room ? 0 : w;
}

/** Nároží, kde podloubí končí volnou boční stěnou: pilíř na ní i na zadní stěně, výklad a okno se u rohu nedotýkají. */
function addCorner(m: Mesh, ring: ArrayLike<number>, runs: ReturnType<typeof wallRuns>, spans: Map<number, [number, number][]>, a: ArcadeSpan, ends: ArcadeEnds, close: 'start' | 'end', base: number): void {
  if (ends[close] || a.through || a.halls?.[close]) return;
  const n = ring.length / 2, o = close === 'end' ? 1 : -1, sign = ringArea(ring) > 0 ? 1 : -1;
  const edge = (e: number) => { const j = (e + 1) % n, x = ring[j * 2] - ring[e * 2], z = ring[j * 2 + 1] - ring[e * 2 + 1], len = Math.hypot(x, z) || 1; return { x: x / len, z: z / len, len }; };
  const e = (a.edge + o + n) % n, side = edge(e), front = edge(a.edge), cut = spans.get(e);
  // jen boční stěna přímo u rohu, zhruba kolmá; jinak na konec navazuje další podloubí nebo pilíř
  if (cut?.length !== 1 || Math.abs(side.x * front.x + side.z * front.z) > 0.7) return;
  const [u0, u1] = cut[0], c = o > 0 ? u1 : u0, room = o > 0 ? side.len - u1 : u0;
  if (o > 0 ? u0 > 0.02 : u1 < side.len - 0.02) return;
  const w = postWidth(runs.len[e], runs.start[e] + c, o, room);
  if (!w) return;
  const at: P2 = [ring[e * 2] + side.x * c, ring[e * 2 + 1] + side.z * c], along: P2 = [side.x * o, side.z * o], inward: P2 = [-front.x * o, -front.z * o];
  addPost(m, at, along, [side.z * sign, -side.x * sign], w, BLOCK, base - 0.4, base + POST_H);
  addPost(m, at, inward, [front.z * sign, -front.x * sign], POST, 0, base - 0.4, base + POST_H);
}

/** Klenby nebo rovné stropy, lucerny a nárožní pilíře podloubí; vrací světla luceren (`y` = dlažba pod nimi). */
export function addArcades(m: Mesh, infos: readonly BuildingInfo[]): VaultLight[] {
  const lights: VaultLight[] = [];
  for (const b of infos) {
    if (!b.arcades?.length) continue;
    const vaulted = historical(b);
    const p = b.rec.p, n = p.length / 2, sign = ringArea(p) > 0 ? 1 : -1, { spans, walls } = arcadeOpenings(p, b.arcades), runs = wallRuns(p);
    const lime = new THREE.Color(PLASTER).lerp(houseColor(b), 0.35);
    b.arcades.forEach((s, k) => {
      const i = s.edge, j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dz = p[j * 2 + 1] - p[i * 2 + 1], len = Math.hypot(dx, dz), ex = dx / len, ez = dz / len, ix = -ez * sign, iz = ex * sign;
      const P = (u: number, d: number): P2 => [p[i * 2] + ex * (s.t0 + u) + ix * d, p[i * 2 + 1] + ez * (s.t0 + u) + iz * d];
      const L = s.t1 - s.t0, D = s.depth, { centers } = arcadeBays(L), bounds = [0, ...centers.slice(0, -1).map((c, q) => (c + centers[q + 1]) / 2), L], last = bounds.length - 2;
      for (let q = 0; q <= last; q++) {
        const [a, c] = [q ? undefined : walls[k].skew?.start, q < last ? undefined : walls[k].skew?.end], u0 = bounds[q], u1 = bounds[q + 1];
        m.paint(lime, PASSAGE_SURFACE.plaster);
        // společná chodba úzkého křídla: každé podloubí klene svou polovinu, uprostřed se potkají ve stejné výšce
        const bay = [P(u0 - (a?.[0] ?? 0), ARCADE_T), P(u1 + (c?.[0] ?? 0), ARCADE_T), P(u1 + (c?.[1] ?? 0), D), P(u0 - (a?.[1] ?? 0), D)] as const;
        const floor = arcadeFloorAt(p, s, centers[q], b.base, b.streetHeight), crown = floor + ARCADE_H - DROP, top = floor + ARCADE_H;
        if (vaulted) addGroin(m, bay, crown); else addCeiling(m, bay, crown - k % 8 * CEILING_STEP, top, [q ? undefined : [-ex, -ez], q < last ? undefined : [ex, ez]], [p[0], p[1]]);
        if (vaulted && !q) addEndWall(m, P(-(a?.[0] ?? 0), ARCADE_T), P(-(a?.[1] ?? 0), D), [-ex, -ez], crown, top);
        if (vaulted && q === last) addEndWall(m, P(L + (c?.[0] ?? 0), ARCADE_T), P(L + (c?.[1] ?? 0), D), [ex, ez], crown, top);
        if ((last - q) % 2 || (s.through && k % 2)) continue;
        const d = Math.max(ARCADE_T + 0.4, Math.min(D - LANTERN_WALL, Math.max((ARCADE_T + D) / 2, LANTERN_D))), [x, z] = P((u0 + u1) / 2, d);
        addLantern(m, x, z, floor, crown);
        lights.push({ x, z, y: b.base });
      }
      if (vaulted) for (const close of ['start', 'end'] as const) addCorner(m, p, runs, spans, s, walls[k], close, arcadeFloorAt(p, s, close === 'start' ? 0 : L, b.base, b.streetHeight));
    });
  }
  return lights;
}

/** Průjezdy i podloubí jedné dlaždice v jedné geometrii; null = nic. */
export function ultraVaults(infos: readonly BuildingInfo[]): { geo: THREE.BufferGeometry; lights: VaultLight[] } | null {
  const m = new Mesh();
  addPassages(m, infos);
  const lights = addArcades(m, infos);
  return m.index.length ? { geo: m.build(), lights } : null;
}
