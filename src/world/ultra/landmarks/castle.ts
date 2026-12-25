// Jižní průčelí Pražského hradu v Ultra (#1411, docs/ultra-hrad.md, krok 3): plášť s okny, šambránami, římsami, sgrafitem
// a hrázděním. Stojí 0,34 m před hmotou z castlePlan.ts, která pod ním zůstává: drží kolize, střechy, sníh i noční zóny
// a při přechodu do dálky se nic nevyměňuje, plášť se jen rozplyne.
//
// Rámec úseku: x = u − střed, z = v − střed (castlePlan.FRAME), y = výška nad hladinou. Bez znaků a vlajek; stavby
// z 20. století (terasy pod sálem, sloupový pavilon) tu nejsou.
import * as THREE from 'three';
import { CASTLE_ULTRA, FRONT, PALACE_PARTS, type P2 as Plan } from '../../castle/castlePlan';
import { COPPER, IRON, quoins, window as gothicWindow } from './gothic';
import { KIND, LAYER, PASSAGE, area, at, ellipse, jambs, rect, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, leaf, lettering, turned } from './ornament';
import { doorCrest, HALF, openRanges, type Portal } from '../../castle/castlePassages';
import { HALL_COLOR, palacePortals } from '../../castle/castleMesh';
import { trophies } from './courtyardGate';
import type { Statues } from './statues';

/** líc pláště před hmotou a hloubka skla */
const D = 0.34, G = 0.1;
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const tr = (f: THREE.Matrix4, x: number, y: number, z = 0) => f.clone().multiply(at(x, y, z));
export const stucco = (color: string, kind: number = KIND.plain, soot = 0): Stone => ({ color, layer: LAYER.stucco, kind, soot, rough: 0.9 });
export const paint = (color: string, rough = 0.5): Stone => ({ color, kind: KIND.paint, rough });
const SASH = paint('#eceae2'), DARK_SASH = paint('#5a4334'), TIMBER = paint('#2c241d', 0.8), ZINC: Stone = { color: '#6d8f83', layer: LAYER.copper, rough: 0.6 };
const PIPE = paint('#4c5654');
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
/** sklo: většinou tmavé, někde závěs; desetina v noci svítí */
export const pane = (a: number, b: number): Stone => { const h = hash(a, b); return { color: h > 0.72 ? '#767d80' : h > 0.4 ? '#2c343b' : '#20272d', kind: KIND.pane, rough: 0.07, soot: hash(b, a + 3) > 0.9 ? 0.9 : 0 }; };

/** úsek průčelí: rámec v patě výchozího bodu (x podél zdi, z ven), délka a přesah líce v nárožích */
export interface Run { f: THREE.Matrix4; len: number; x0: number; x1: number }
export function runs(p: readonly P2[], d = D): Run[] {
  const dir = p.slice(1).map((b, i): P2 => { const l = Math.hypot(b[0] - p[i][0], b[1] - p[i][1]); return [(b[0] - p[i][0]) / l, (b[1] - p[i][1]) / l]; });
  /** o kolik pokos v nároží prodlouží líc úseku a k sousedovi b (záporné v koutu) */
  const grow = (a: P2, b: P2) => d * (a[0] * -b[1] + a[1] * b[0]) / Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
  return dir.map((q, i) => {
    const len = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
    return { f: at(p[i][0], 0, p[i][1], Math.atan2(-q[1], q[0])), len, x0: i ? grow(q, dir[i - 1]) : 0, x1: len + (i + 1 < dir.length ? grow(q, dir[i + 1]) : 0) };
  });
}
/** obdélník v rovině stěny */
export const box2 = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
export function face(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, z: number, s: Stone): void {
  if (x1 - x0 < 1e-3 || y1 - y0 < 1e-3) return;
  const p = box2(x0, x1, y0, y1).map(([x, y]) => V(x, y, z).applyMatrix4(f));
  m.quad(p[0], p[1], p[2], p[3], s);
}
/** pole stěny s obdélníkovým otvorem */
export function field(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, h: P2[] | null, s: Stone, z = D): void {
  if (!h) { face(m, f, x0, x1, y0, y1, z, s); return; }
  if (h.length > 4) { m.wall(f, box2(x0, x1, y0, y1), [h], s, z); return; }
  const [a, , c] = h;
  face(m, f, x0, a[0], y0, y1, z, s); face(m, f, c[0], x1, y0, y1, z, s);
  face(m, f, a[0], c[0], y0, a[1], z, s); face(m, f, a[0], c[0], c[1], y1, z, s);
}
/** vystouplá deska: líc a boky */
export function raise(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, s: Stone): void {
  face(m, f, x0, x1, y0, y1, z1, s);
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f);
  m.quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), s); m.quad(P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), s);
  m.quad(P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0), s); m.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), s);
}
/** mělká deska: líc je vidět i z dálky, boky jen zblízka */
function flat(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, z1: number, s: Stone): void {
  face(m, f, x0, x1, y0, y1, z1, s);
  m.fine(() => {
    const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f);
    m.quad(P(x0, y0, D), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, D), s); m.quad(P(x1, y0, z1), P(x1, y0, D), P(x1, y1, D), P(x1, y1, z1), s);
    m.quad(P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, D), P(x0, y1, D), s); m.quad(P(x0, y0, D), P(x1, y0, D), P(x1, y0, z1), P(x0, y0, z1), s);
  });
}
/** římsa podél čáry vedené jako stěny hmot (vnějšek jižní zdi při chůzi k východu) */
export const band = (m: Mason, path: P2[], p: Profile, y: number, s: Stone): void => m.course([...path].reverse(), p, y, s, false);
/** profil o kus před hmotou */
export const proud = (p: Profile, d = D): Profile => p.map(([o, h]) => [o + d, h]);
/** římsa jen nad oknem nebo pilastrem */
export const ledge = (m: Mason, f: THREE.Matrix4, x0: number, x1: number, y: number, p: Profile, s: Stone, z = D) => {
  const plan = ([[x0, z - 0.02], [x0, z], [x1, z], [x1, z - 0.02]] as P2[]).map(([x, d]): P2 => { const v = V(x, 0, d).applyMatrix4(f); return [v.x, v.z]; });
  band(m, plan, p, y, s);
};

interface SashOptions { frame?: Stone; bars?: number; cross?: number; surround?: Profile | null; trim?: Stone; sill?: boolean }
/** dřevěné okno ve špaletě: rám, poutec, sloupek, příčky a sklo; otvor vrací pro `field` */
export function sash(m: Mason, f: THREE.Matrix4, x: number, y: number, hw: number, hh: number, wall: Stone, o: SashOptions = {}, arch = 0): P2[] {
  const hole = arch ? shift(roundArch(hw * 2, hh * 2 - hw * arch, 6, arch), x, y - hh) : box2(x - hw, x + hw, y - hh, y + hh), s = o.frame ?? SASH, t = 0.075, z = G + 0.05;
  m.reveal(f, hole, D, G, wall);
  const seed = Math.round(f.elements[12] * 3 + x * 7);
  const glass = pane(seed, y);
  // z dálky splyne rám s příčkami a šambrána do jedné plochy: světlejší sklo místo desítek plošek
  m.far(() => { const c = { ...glass, color: '#' + new THREE.Color(glass.color).lerp(new THREE.Color(s.color), 0.24).getHexString() }; if (arch) m.panel(f, hole, G, c); else face(m, f, x - hw, x + hw, y - hh, y + hh, G, c); });
  m.fine(() => {
    if (arch) m.panel(f, hole, G, glass); else face(m, f, x - hw, x + hw, y - hh, y + hh, G, glass);
    face(m, f, x - hw, x - hw + t, y - hh, y + hh, z, s); face(m, f, x + hw - t, x + hw, y - hh, y + hh, z, s);
    face(m, f, x - hw + t, x + hw - t, y - hh, y - hh + t, z, s); face(m, f, x - hw + t, x + hw - t, y + hh - t, y + hh, z, s);
    const ty = y - hh + hh * 2 * (o.cross ?? 0.62), n = o.bars ?? Math.max(1, Math.round(hh * 2 / 0.62) - 1);
    face(m, f, x - 0.05, x + 0.05, y - hh + t, y + hh - t, z + 0.015, s); face(m, f, x - hw + t, x + hw - t, ty - 0.05, ty + 0.05, z + 0.02, s);
    for (let i = 1; i <= n; i++) { const v = y - hh + hh * 2 * i / (n + 1); if (Math.abs(v - ty) > 0.12) face(m, f, x - hw + t, x + hw - t, v - 0.016, v + 0.016, z - 0.01, s); }
    if (o.sill !== false) raise(m, f, x - hw - 0.1, x + hw + 0.1, y - hh - 0.1, y - hh, D, D + 0.11, o.trim ?? wall);
    if (o.surround !== null) m.trim(f, arch ? jambs(hole) : hole, (o.surround ?? [[0, D], [0.01, D + 0.05], [0.13, D + 0.05], [0.17, D]]), o.trim ?? wall, !arch);
  });
  return hole;
}

// ---- Nový královský palác: západní pavilon a jižní křídlo ----------------------------------------------------------
interface Palette { wall: Stone; light: Stone; band: Stone; low: Stone; frame?: Stone }
const palette = (wall: string, light: string, low: string): Palette => ({ wall: stucco(wall), light: stucco(light), band: stucco(light, KIND.banded), low: stucco(low, KIND.banded, 0.04) });
const SOUTH = palette('#ddd4c3', '#f3eee3', '#d5ccbb'), YELLOW: Palette = { ...palette('#ecdfb8', '#f5f0e2', '#eadfc0'), frame: paint('#6b4632') };
/** korunní římsa s podstřeším a plechem až k okapu hmoty */
const CROWN: Profile = [[0, -0.62], [0.05, -0.6], [0.05, -0.42], [0.12, -0.36], [0.3, -0.3], [0.34, -0.22], [0.62, -0.18], [0.64, -0.02], [0.72, 0.05]];
/** oblouková nadokenní římsa: vyložení nahoru a před líc */
const HOOD: Profile = [[0, D], [0, D + 0.16], [0.07, D + 0.26], [0.16, D + 0.3], [0.2, D + 0.3], [0.24, D]];

/** bod na úseku k čáry, d metrů od jeho začátku */
const along = (p: readonly P2[], k: number, d: number): P2 => {
  const [a, b] = [p[k], p[k + 1]], t = d / Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
};
/** ostění průjezdů: omítka chodby, ve stínu otvoru (reflektory na průčelí do něj nemíří) */
const PASSAGE_JAMB: Stone = { ...stucco(HALL_COLOR.wall), ao: 0.55 };
/** skutečný otvor průjezdu na nádvoří: ostění až k hmotě, za kterou začíná chodba (castle/castlePassages.ts), hladká šambrána a patníky */
export function archway(m: Mason, f: THREE.Matrix4, { u: x, floor: ground, crown, half, door }: Portal, c: Palette): P2[] {
  if (door) {
    // vchod vedle oblouku: rovný překlad se zaoblenými vykrojenými rohy jako u výklenků na I. nádvoří
    const y = ground - 0.5, hole = shift([[-half, y], [half, y], ...doorCrest(half, crown, 8).reverse().map(([a, b]): P2 => [a, b])], x, 0);
    m.reveal(f, hole, D + 0.05, -0.05, PASSAGE_JAMB); m.trim(f, jambs(hole), [[0, D + 0.05], [0.18, D + 0.05], [0.21, D]], c.light);
    return hole;
  }
  const y = ground - 0.5, w = PASSAGE.width, hole = shift(roundArch(w, crown + 0.1 - y - w / 2, 12), x, y);
  m.reveal(f, hole, D + 0.07, -0.05, PASSAGE_JAMB);
  m.trim(f, jambs(hole), [[0, D + 0.07], [0.24, D + 0.07], [0.28, D]], c.light);
  for (const e of [-1, 1]) { const p = V(x + e * (w / 2 + 0.05), 0, D + 0.24).applyMatrix4(f); m.fine(() => m.loft(p.x, p.z, [[0.24, y], [0.2, ground + 0.6], [0.12, ground + 0.75], [0, ground + 0.8]], 8, { ...c.light, color: '#9b9384' })); }
  return hole;
}

function newPalace(m: Mason, list: Run[], path: P2[], axes: readonly number[], c: Palette, low: number, court: boolean, blank?: (k: number, i: number) => boolean, opens: (k: number) => readonly Portal[] = () => [], split?: number): void {
  const cuts: [k: number, x0: number, x1: number][] = [];
  list.forEach((r, k) => {
    const n = axes[k], bay = r.len / n, side = Math.min(1.32, bay / 2 - 0.3), gates = openRanges(opens(k), bay, r.len, 0.35);
    for (let i = 0; i < n; i++) {
      const cx = (i + 0.5) * bay, a = i ? i * bay : r.x0, b = i < n - 1 ? (i + 1) * bay : r.x1, f = r.f, id = k * 40 + i;
      // pole s průjezdem se skládá až za smyčkou, vysoký oblouk zabere i hlavní patro
      const gate = gates.find((g) => a < g.x1 - 0.05 && b > g.x0 + 0.05), tall = !!gate && gate.portal.row > 77;
      const cell = (y0: number, y1: number, s: Stone, hole: P2[] | null) => field(m, f, a, b, y0, y1, hole, s);
      // nad kamennou branou je jen hladká bosovaná stěna, pod ní má brána vlastní líc a průjezd
      if (blank?.(k, i)) { cell(86.75, 89.2, c.light, null); cell(81.2, 86.75, c.band, null); continue; }
      // polopatro mezi konzolami, světlé pole
      cell(86.75, 89.2, c.light, sash(m, f, cx, 88.12, 0.6, 0.76, c.wall, { frame: c.frame, trim: c.wall, bars: 2 }));
      for (const e of [-1, 1]) for (const d of [0.12, 0.52]) {
        const x = cx + e * (bay / 2 - d - 0.13);
        flat(m, f, x - 0.13, x + 0.13, 87.0, 88.9, D + 0.09, c.wall);
        m.fine(() => raise(m, f, x - 0.16, x + 0.16, 88.45, 88.95, D + 0.05, D + 0.24, c.wall));
      }
      // druhé patro s vystouplým polem a segmentem nad oknem
      cell(81.7, 86.75, c.wall, sash(m, f, cx, 84.1, 0.66, 1.28, c.wall, { frame: c.frame, trim: c.light }));
      m.fine(() => {
        m.trim(f, jambs(shift(roundArch(1.96, 3.5, 8, 0.34), cx, 82.35)), [[0, D], [0, D + 0.05], [0.06, D + 0.06], [0.09, D]], c.light);
        raise(m, f, cx - 0.62, cx + 0.62, 85.62, 85.74, D, D + 0.05, c.light);
      });
      // hlavní patro s obloukovou římsou na konzolkách
      if (!tall) cell(76.4, 81.7, c.wall, sash(m, f, cx, 79.0, 0.7, 1.75, c.wall, { frame: c.frame, trim: c.light }));
      const arc: P2[] = Array.from({ length: 7 }, (_, j) => { const t = j / 6 * 2 - 1; return [cx - t * 1.12, 81.28 + 0.3 * (1 - t * t)]; });
      if (!tall) m.fine(() => { m.trim(f, arc, HOOD, c.wall); for (const x of [-0.72, 0, 0.72]) raise(m, f, cx + x - 0.1, cx + x + 0.1, 80.92, 81.3 + 0.25 * (1 - x * x), D, D + 0.17, c.light); raise(m, f, cx - 0.7, cx + 0.7, 76.55, 77.1, D, D + 0.04, c.light); });
      // přízemí nádvorní části a nízké patro
      if (gate) { /* pole skládá otvor níže */ } else if (court) cell(73.4, 76.4, c.low, sash(m, f, cx, 74.7, 0.68, 0.95, c.light, { frame: c.frame, trim: c.light }));
      else cell(73.2, 76.4, c.wall, sash(m, f, cx, 74.8, 0.66, 0.9, c.wall, { frame: c.frame, trim: c.light, bars: 2 }));
      // bosované lizény po stranách os
      for (const e of [-1, 1]) {
        const x0 = cx + e * 1.0, x1 = cx + e * side;
        flat(m, f, Math.min(x0, x1), Math.max(x0, x1), tall ? 82 : court ? 76.7 : 73.45, 86.35, D + 0.045, c.band);
      }
      if (court) { if (!gate) cell(low, 73.4, c.low, null); continue; }
      // bosovaný sokl s mřížemi v oknech
      cell(69.3, 73.2, c.low, sash(m, f, cx, 71.2, 0.58, 0.74, c.light, { trim: c.light, bars: 2 }));
      cell(low, 69.3, c.low, id % 2 ? null : sash(m, f, cx, 67.7, 0.36, 0.46, c.light, { trim: c.light, bars: 1 }));
    }
    for (const { x0, x1, portal } of gates) {
      const g0 = x0 < 0.05 ? r.x0 : x0, g1 = x1 > r.len - 0.05 ? r.x1 : x1, top = portal.row, hole = archway(m, r.f, portal, c);
      if (top < 77) { m.wall(r.f, box2(g0, g1, low, top), [hole], c.low, D); continue; }
      // vysoký oblouk: přízemí a hlavní patro mají každé svou omítku, přes oblouk vede spára v patě horního pole
      const w = PASSAGE.width / 2, arc = hole.slice(2), [l, q] = [portal.u - w, portal.u + w];
      face(m, r.f, g0, l, low, 76.4, D, c.low); face(m, r.f, q, g1, low, 76.4, D, c.low); face(m, r.f, l, q, low, hole[0][1], D, c.low);
      m.wall(r.f, [[g0, 76.4], [l, 76.4], ...[...arc].reverse(), [q, 76.4], [g1, 76.4], [g1, top], [g0, top]], [], c.wall, D);
      cuts.push([k, l - 0.26, q + 0.26]);
    }
    if (split !== undefined && k === split) cuts.push([k, r.len / 2 - 6, r.len / 2 + 6]);
    // svod v koutě nebo na rozhraní úseků
    if (k && !gates.some((g) => g.portal.u - HALF < r.x0 + 0.6)) m.fine(() => m.rod(V(r.x0 + 0.25, low, D + 0.14).applyMatrix4(r.f), V(r.x0 + 0.25, 89.1, D + 0.14).applyMatrix4(r.f), 0.07, PIPE, 7));
  });
  band(m, path, proud([[0, -0.2], [0.05, -0.16], [0.05, -0.02], [0.16, 0.05], [0.2, 0.05], [0.2, 0.12], [0, 0.18]]), 86.72, c.light);
  // kordon nad přízemím se před vysokými oblouky přeruší, jinak by vedl přes otvor
  const parts: P2[][] = []; let start: P2[] = [], from = 0;
  for (const [k, x0, x1] of cuts) { parts.push([...start, ...path.slice(from, k + 1), along(path, k, x0)]); start = [along(path, k, x1)]; from = k + 1; }
  parts.push([...start, ...path.slice(from)]);
  for (const part of parts) band(m, part, proud([[0, -0.16], [0.08, -0.12], [0.1, 0.05], [0, 0.12]]), court ? 76.5 : 73.2, c.light);
  band(m, path, proud(CROWN), 89.72, c.light);
  band(m, path, [[D + 0.72, 0.05], [D + 0.74, 0.09], [-0.05, 0.16]], 89.72, ZINC);
}
/** atika nad západním pavilonem: pilířky, kuželkové otvory po čtyřech a vázy */
function attic(m: Mason, list: Run[], path: P2[], axes: readonly number[], c: Palette, bare = -1): void {
  const y0 = 89.8, z0 = 0.06, z1 = 0.3, s = c.light;
  list.forEach((r, k) => {
    const n = axes[k], bay = r.len / n;
    for (let i = 0; i < n; i++) {
      const a = i ? i * bay : r.x0, b = i < n - 1 ? (i + 1) * bay : r.x1, cx = (i + 0.5) * bay, holes = [-1.5, -0.5, 0.5, 1.5].map((j) => shift(ellipse(0, 0, 0.13, 0.36, 10), cx + j * 0.42, y0 + 0.78));
      const back = tr(r.f, 0, 0, z0).multiply(at(0, 0, 0, Math.PI));
      // kuželkové otvory jen zblízka, z dálky plná zídka
      m.fine(() => { m.wall(r.f, box2(a, b, y0, y0 + 1.4), holes, s, z1); for (const h of holes) m.reveal(r.f, h, z1, z0, s); m.wall(back, box2(-b, -a, y0, y0 + 1.4), holes.map((h) => h.map(([x, y]): P2 => [-x, y])), s); });
      m.far(() => { face(m, r.f, a, b, y0, y0 + 1.4, z1, s); face(m, back, -b, -a, y0, y0 + 1.4, 0, s); });
      raise(m, r.f, a, a + 0.36, y0, y0 + 1.42, z1, z1 + 0.06, s); raise(m, r.f, b - 0.36, b, y0, y0 + 1.42, z1, z1 + 0.06, s);
      if (k !== bare && (i + k) % 2 === 0) {
        const p = V(i * bay + 0.1, 0, (z0 + z1) / 2).applyMatrix4(r.f);
        m.box(p.x, p.z, 0.55, 0.55, y0 + 1.5, y0 + 1.72, c.wall, Math.atan2(r.f.elements[8], r.f.elements[0]));
        turned(m, p.x, p.z, y0 + 1.72, [[0.2, 0], [0.2, 0.06], [0.09, 0.14], [0.09, 0.22], [0.27, 0.42], [0.32, 0.62], [0.24, 0.82], [0.15, 0.88], [0.24, 0.96], [0.24, 1.0], [0.1, 1.1], [0.07, 1.25], [0, 1.32]], { color: '#8d7f68', soot: 0.25 }, 10);
      }
    }
  });
  band(m, path, [[z0 - 0.06, 1.38], [z1 + 0.1, 1.38], [z1 + 0.14, 1.46], [z1 + 0.1, 1.54], [z0 - 0.06, 1.56]], y0, s);
}

/**
 * Matyášova brána v ose západního křídla: tři průchody mezi bosovanými pilastry, kladí, nástavec se štítem, křídla a jehlance.
 * Nápis je podle fotografie, znaky nahrazuje prázdná kartuše. Průjezd i oba vchody jsou skutečné otvory do společné prostory (castle/castlePassages.ts).
 */
function gate(m: Mason, f: THREE.Matrix4, y: number): void {
  const s: Stone = { color: '#a39b8c', kind: KIND.ashlar, soot: 0.34 }, dark: Stone = { ...s, color: '#8c8476', soot: 0.46 }, plain: Stone = { color: '#aba08a', soot: 0.26 }, hollow: Stone = { color: '#191816', kind: KIND.paint };
  const Z = D + 0.42, top = y + 9.2, B = 0.62, arch = shift(roundArch(3.6, 5.9, 14), 0, y), doors = [-1, 1].map((e) => box2(e * 3.95 - 0.65, e * 3.95 + 0.65, y, y + 4.3)), wins = [-1, 1].map((e) => box2(e * 3.95 - 0.5, e * 3.95 + 0.5, y + 6.5, y + 7.9));
  const holes = [arch, ...doors, ...wins];
  m.wall(f, box2(-6.4, 6.4, y - 1.5, top), holes, s, Z);
  for (const h of holes) { m.reveal(f, h, Z, doors.includes(h) ? -0.05 : D + 0.05, plain); if (wins.includes(h)) m.panel(f, h, D + 0.13, hollow); }
  // hlavní průjezd: užší ostění a za ním skutečná chodba na II. nádvoří
  const inner = roundArch(PASSAGE.width, 5.9, 14);
  m.plate(f, arch, [shift(inner, 0, y + 0.02)], D + 0.05, D + 0.13, plain); m.reveal(f, shift(inner, 0, y + 0.02), D + 0.05, -0.05, plain);
  for (const e of [-1, 1]) { const q = tr(f, e * 6.4, 0, 0).multiply(at(0, 0, 0, e * Math.PI / 2)); face(m, q, e > 0 ? -Z : 0, e > 0 ? 0 : Z, y - 1.5, top, 0, s); }
  for (const h of wins) m.fine(() => { const cx = (h[0][0] + h[1][0]) / 2; face(m, f, cx - 0.04, cx + 0.04, y + 6.5, y + 7.9, D + 0.16, DARK_SASH); face(m, f, cx - 0.5, cx + 0.5, y + 7.35, y + 7.42, D + 0.16, DARK_SASH); });
  // pilastry obložené bosáží: vrstvy střídavě širší
  const rows = 15, rh = (top - y - 0.5) / rows;
  for (const x of [-5.55, -2.5, 2.5, 5.55]) {
    raise(m, f, x - 0.55, x + 0.55, y - 1.5, top, Z, Z + 0.24, s);
    raise(m, f, x - 0.72, x + 0.72, y - 1.5, y + 1.1, Z, Z + 0.36, plain);
    m.fine(() => { for (let j = 2; j < rows; j++) { const w = j % 2 ? 0.66 : 0.58, y0 = y + 0.05 + j * rh; raise(m, f, x - w, x + w, y0, y0 + rh - 0.07, Z + 0.24, Z + (j % 2 ? 0.4 : 0.32), j % 3 ? s : plain); } });
  }
  // klenáky oblouku a rovných překladů
  const c = y + 5.9;
  for (let j = 0; j < 9; j++) {
    const a0 = Math.PI * j / 9 + 0.02, a1 = Math.PI * (j + 1) / 9 - 0.02, o = j === 4 ? 3.0 : j % 2 ? 2.45 : 2.65, z = Z + (j === 4 ? 0.3 : j % 2 ? 0.12 : 0.2);
    const p = ([[1.8, a0], [o, a0], [o, a1], [1.8, a1]] as const).map(([q, a]): P2 => [Math.cos(a) * q, c + Math.sin(a) * q]);
    m.panel(f, p, z, j % 2 ? s : plain); m.reveal(f, p, D, z, dark);
  }
  m.fine(() => { for (const e of [-1, 1]) for (const [yy, h, w] of [[4.3, 1.1, 0.42], [7.9, 0.55, 0.34]] as const) for (const j of [-1, 0, 1]) {
    const x = e * 3.95 + j * w, p: P2[] = [[x - w * 0.46, y + yy], [x + w * 0.46, y + yy], [x + w * 0.46 + j * 0.16 + 0.05, y + yy + h], [x - w * 0.46 + j * 0.16 - 0.05, y + yy + h]];
    m.panel(f, p, Z + (j ? 0.14 : 0.24), plain); m.reveal(f, p, D, Z + (j ? 0.14 : 0.24), dark);
  } });
  // kladí s triglyfy, na krajích předstupuje
  raise(m, f, -6.5, 6.5, top, top + 1.5, D, Z + 0.26, plain);
  m.fine(() => { for (let j = -7; j <= 7; j++) for (const q of [-0.17, 0, 0.17]) raise(m, f, j * 0.84 + q - 0.055, j * 0.84 + q + 0.055, top + 0.42, top + 1.32, Z + 0.26, Z + 0.33, s); });
  ledge(m, f, -6.5, 6.5, top + 0.3, [[0, -0.05], [0.08, 0], [0.08, 0.08], [0, 0.12]], s, Z + 0.26);
  ledge(m, f, -6.5, 6.5, top + 1.5, [[0, -0.12], [0.14, -0.06], [0.2, 0.06], [0.6, 0.12], [0.66, 0.34], [0, 0.44]], dark, Z + 0.26);
  // nástavec: pilastry, prázdné pole místo nápisu a znaku, trojúhelný štít
  const u = top + 1.9, h = 4.5;
  raise(m, f, -2.95, 2.95, u, u + h, D, Z, plain);
  // dole prázdná kartuše s rozvilinami místo znaku, nahoře nápisová deska z roku 1614 se zlacenými verzálkami
  raise(m, f, -1.9, 1.9, u + 0.25, u + 2.25, Z, Z + 0.1, { ...dark, kind: KIND.plain }); raise(m, f, -1.95, 1.95, u + 2.4, u + h - 0.2, Z, Z + 0.08, { ...plain, color: '#5d4c39', kind: KIND.plain });
  m.fine(() => {
    const g = tr(f, 0, u + 1.25, Z + 0.1), leafy: Stone = { ...dark, kind: KIND.plain };
    m.trim(g, ellipse(0, 0, 0.55, 0.78, 20), [[0, 0], [0, 0.16], [0.1, 0.2], [0.2, 0.1], [0.24, 0]], leafy, true);
    for (const e of [-1, 1]) for (let j = 0; j < 5; j++) leaf(m, tr(g, e * (0.85 + (j % 3) * 0.3), -0.75 + j * 0.26, 0.02).multiply(new THREE.Matrix4().makeRotationZ(-e * (0.5 + j * 0.18))), 0.36, 0.55, 0.22, leafy);
    const gilt: Stone = { color: '#d8b04a', kind: KIND.gold, metal: 1, rough: 0.35 };
    ['D·MATTHIAS·EL·', 'ROM·IMP·S·AVG·', 'HVNG·BOH·REX·', 'FF·ANO·MDCXIV'].forEach((t, i) => lettering(m, tr(f, 0, u + h - 0.62 - i * 0.43, Z + 0.09), t, 0.29, gilt, 0.17, 0.01));
  });
  for (const e of [-1, 1]) { raise(m, f, e * 2.45 - 0.36, e * 2.45 + 0.36, u, u + h - 0.35, Z, Z + 0.26, s); raise(m, f, e * 2.45 - 0.46, e * 2.45 + 0.46, u + h - 0.35, u + h, Z, Z + 0.36, s); }
  ledge(m, f, -3.1, 3.1, u + h + 0.1, [[0, -0.1], [0.1, 0], [0.12, 0.4], [0.5, 0.5], [0.54, 0.66], [0, 0.72]], dark, Z + 0.1);
  const t = u + h + 0.7;
  m.panel(f, [[-3.2, t], [3.2, t], [0, t + 1.5]], Z + 0.12, plain);
  m.trim(f, [[3.55, t], [0, t + 1.66], [-3.55, t]], [[-0.1, Z + 0.1], [-0.08, Z + 0.34], [0.1, Z + 0.6], [0.24, Z + 0.62], [0.26, D]], dark);
  // prohnutá křídla a jehlance s koulí
  for (const e of [-1, 1]) {
    const wing: P2[] = [[e * 2.95, u], ...Array.from({ length: 7 }, (_, j): P2 => { const a = j / 6 * Math.PI / 2; return [e * (5.2 - 2.25 * Math.sin(a)), u + 0.5 + 2.6 * (1 - Math.cos(a))]; })];
    const w = area(wing) > 0 ? wing : [...wing].reverse(); m.panel(f, w, Z - 0.06, s); m.reveal(f, w, D, Z - 0.06, dark);
    const p = V(e * 5.55, 0, Z + 0.02).applyMatrix4(f), yaw = Math.atan2(f.elements[8], f.elements[10]);
    m.box(p.x, p.z, 0.95, 0.95, u - 0.05, u + 1.2, plain, yaw); m.box(p.x, p.z, 1.15, 1.15, u + 1.2, u + 1.4, dark, yaw);
    m.loft(p.x, p.z, [[0.5, u + 1.4], [0.17, u + 4.3]], 4, s, yaw + Math.PI / 4); m.ball(p.x, u + 4.45, p.z, 0.2, dark, 10);
  }
}

// ---- Starý královský palác -----------------------------------------------------------------------------------------
const SANDSTONE: Stone = { color: '#b9aa8c', kind: KIND.ashlar, soot: 0.16 }, CUT: Stone = { color: '#ada08a', soot: 0.16 }, BRICK: Stone = { color: '#b3968a', kind: KIND.brick, soot: 0.06 };
const LEAD: Stone = { color: '#2b2f33', kind: KIND.glass, rough: 0.12, soot: 0.25 };
const SGRAFFITO = stucco('#e6dfcd', KIND.sgraffito), WHITE = stucco('#ece6d8');

/** kamenné křížové okno: šambrána ve stupních, římsa, sloupky a poutec, vitraj v olovu */
function crossWindow(m: Mason, f: THREE.Matrix4, x: number, y: number, hw: number, hh: number, posts: number, s: Stone): P2[] {
  const hole = box2(x - hw, x + hw, y - hh, y + hh);
  m.reveal(f, hole, D, G, s); face(m, f, x - hw, x + hw, y - hh, y + hh, G, LEAD);
  for (let i = 1; i <= posts; i++) { const c = x - hw + hw * 2 * i / (posts + 1); raise(m, f, c - 0.1, c + 0.1, y - hh, y + hh, G, D - 0.06, s); }
  raise(m, f, x - hw, x + hw, y + hh * 0.24, y + hh * 0.24 + 0.18, G, D - 0.05, s);
  // tři stupně ostění
  m.trim(f, jambs(hole), [[0, D], [0, D + 0.05], [0.16, D + 0.05], [0.18, D + 0.1], [0.36, D + 0.1], [0.38, D + 0.16], [0.52, D + 0.16], [0.54, D]], s);
  ledge(m, f, x - hw - 0.62, x + hw + 0.62, y + hh + 0.62, [[0, -0.08], [0.16, -0.02], [0.2, 0.1], [0.36, 0.16], [0.4, 0.28], [0, 0.36]], { ...s, soot: 0.4 });
  return hole;
}
/** šikmý opěrák: líc od `out` u paty k nule nahoře */
function batter(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, out: number, s: Stone): void {
  const P = (x: number, y: number, z: number) => V(x, y, D + z).applyMatrix4(f);
  m.quad(P(x0, y0, out), P(x1, y0, out), P(x1, y1, 0.02), P(x0, y1, 0.02), s);
  m.tri(P(x0, y0, 0), P(x0, y0, out), P(x0, y1, 0), s); m.tri(P(x1, y0, out), P(x1, y0, 0), P(x1, y1, 0), s);
}
function ludvik(m: Mason, path: P2[]): void {
  const list = runs(path), top = 87.8, low = 53, SPLIT = 74;
  // osy oken po stěnách: [x, poloviční šířka, počet sloupků]; východní stěna má za svodem malá okna
  const wins: [number, number, number][][] = [[[12.7, 0.85, 1], [17.8, 0.85, 1]], [[5.6, 1.3, 2]], [[4.8, 0.85, 1], [10, 0.85, 1], [15.2, 0.85, 1]]];
  list.forEach((r, k) => {
    for (const [y0, y1, y, hh, s] of [[78.9, top, 83.5, 1.85, SANDSTONE], [SPLIT, 78.9, 75.8 + 0.3, 1.75, SANDSTONE], [low, SPLIT, 68.5, 1.4, BRICK]] as const) {
      const w = wins[k], edge = [r.x0, ...w.slice(1).map((q, i) => (q[0] + w[i][0]) / 2), k === 2 ? 18.4 : r.x1];
      w.forEach(([x, hw, posts], i) => field(m, r.f, edge[i], edge[i + 1], y0, y1, crossWindow(m, r.f, x, y, hw, hh, posts, CUT), s));
      if (k === 2) for (const [a, b, dy] of [[18.4, 22.2, 0.5], [22.2, r.x1, -0.3]]) {
        const x = (a + b) / 2, h = box2(x - 0.45, x + 0.45, y + dy - 0.6, y + dy + 0.6);
        m.reveal(r.f, h, D, G, CUT); face(m, r.f, x - 0.45, x + 0.45, y + dy - 0.6, y + dy + 0.6, G, LEAD); raise(m, r.f, x - 0.05, x + 0.05, y + dy - 0.6, y + dy + 0.6, G, D - 0.08, CUT);
        m.trim(r.f, h, [[0, D], [0, D + 0.04], [0.16, D + 0.04], [0.18, D]], CUT, true);
        field(m, r.f, a, b, y0, y1, h, s);
      }
    }
  });
  // kamenná nároží cihlové části na obou stranách jižního průčelí
  const [, sw, se] = path;
  quoins(m, sw[0] - D, sw[1] + D, -1, 1, low, SPLIT, { ...CUT, color: '#9d927f', soot: 0.32 }, 0.62, 0.035);
  quoins(m, se[0] + D, se[1] + D, 1, 1, low, SPLIT, { ...CUT, color: '#9d927f', soot: 0.32 }, 0.62, 0.035);
  batter(m, list[1].f, -D, 2.3, low, 71.5, 3.2, { ...SANDSTONE, soot: 0.25 });
  for (const y of [81.3, SPLIT]) band(m, path, proud([[0, -0.16], [0.06, -0.12], [0.14, 0], [0.22, 0.04], [0.22, 0.12], [0, 0.2]]), y, { ...CUT, soot: 0.4 });
  band(m, path, proud([[0, -0.6], [0.05, -0.55], [0.05, -0.35], [0.2, -0.22], [0.3, -0.16], [0.3, -0.02]]), top, CUT);
  band(m, path, [[D + 0.3, -0.02], [D + 0.46, -0.02], [D + 0.46, 0.1], [-0.05, 0.14]], top, ZINC);
  m.fine(() => m.rod(V(18.3, low, D + 0.16).applyMatrix4(list[2].f), V(18.3, top - 0.2, D + 0.16).applyMatrix4(list[2].f), 0.08, PIPE, 7));
}

/** renesanční okno sálu: kanelované polosloupy s listovou hlavicí, kladí s vlysem a římsou, dvě křížová pole */
function hallWindow(m: Mason, f: THREE.Matrix4, x: number, hw: number, y0: number, y1: number, fields: number): P2[] {
  const hole = box2(x - hw, x + hw, y0, y1), s: Stone = { ...CUT, color: '#aa9a7c', soot: 0.24 }, w = hw * 2 / fields;
  m.reveal(f, hole, D, G, s); face(m, f, x - hw, x + hw, y0, y1, G, LEAD);
  for (let i = 0; i < fields; i++) {
    const c = x - hw + (i + 0.5) * w; raise(m, f, c - 0.09, c + 0.09, y0, y1, G, D - 0.04, s);
    raise(m, f, c - w / 2, c + w / 2, y0 + (y1 - y0) * 0.68, y0 + (y1 - y0) * 0.68 + 0.17, G, D - 0.03, s);
    m.fine(() => { for (const t of [0.24, 0.47]) face(m, f, c - w / 2 + 0.2, c + w / 2 - 0.2, y0 + (y1 - y0) * t, y0 + (y1 - y0) * t + 0.07, G + 0.04, DARK_SASH); });
  }
  for (let i = 0; i <= fields; i++) {
    const p = V(x - hw + i * w, 0, D + 0.04).applyMatrix4(f), R = 0.21, H = y1 - y0;
    m.loft(p.x, p.z, [[R * 1.3, y0 - 0.1], [R * 1.3, y0 + 0.08]], 8, s);
    turned(m, p.x, p.z, y0 + 0.08, ATTIC_BASE, s, 12, R * 0.9);
    // kanelury jako střídavě vystouplé stěny dříku
    m.loft(p.x, p.z, [[R, y0 + 0.25], [R * 0.88, y1 - 0.42]], 10, s);
    m.loft(p.x, p.z, [[R * 0.9, y1 - 0.44], [R * 0.95, y1 - 0.2], [R * 1.4, y1 - 0.06], [R * 1.4, y1 + 0.02]], 10, s);
    m.fine(() => {
      for (let j = 0; j < 10; j++) { const a = j / 10 * Math.PI * 2; m.rod(V(p.x + Math.sin(a) * R * 0.98, y0 + 0.28, p.z + Math.cos(a) * R * 0.98), V(p.x + Math.sin(a) * R * 0.86, y1 - 0.46, p.z + Math.cos(a) * R * 0.86), 0.022, s, 4); }
      for (let j = 0; j < 8; j++) { const a = j / 8 * Math.PI * 2; leaf(m, at(p.x + Math.sin(a) * R * 0.92, y1 - 0.42, p.z + Math.cos(a) * R * 0.92, a), 0.16, 0.32, 0.12, s); }
    });
  }
  // kladí
  raise(m, f, x - hw - 0.3, x + hw + 0.3, y1, y1 + 0.95, D, D + 0.16, { ...s, soot: 0.1 });
  ledge(m, f, x - hw - 0.3, x + hw + 0.3, y1 + 0.26, [[0, -0.06], [0.08, 0], [0.08, 0.06], [0, 0.1]], s, D + 0.16);
  ledge(m, f, x - hw - 0.3, x + hw + 0.3, y1 + 0.95, [[0, -0.12], [0.1, -0.06], [0.14, 0.02], [0.42, 0.06], [0.44, 0.18], [0, 0.26]], { ...s, soot: 0.5 }, D + 0.16);
  raise(m, f, x - hw - 0.24, x + hw + 0.24, y0 - 0.42, y0 - 0.02, D, D + 0.12, s);
  return hole;
}
function hall(m: Mason, path: P2[], gallery: P2[]): void {
  const r = runs(path)[0], f = r.f, bay = r.len / 5, top = 88.4, walk = 73.9;
  for (let i = 0; i < 5; i++) {
    const cx = (i + 0.5) * bay, a = i * bay, b = (i + 1) * bay;
    field(m, f, a, b, walk, top, hallWindow(m, f, cx, i === 4 ? 1.12 : 2.15, 74.95, 80.3, i === 4 ? 1 : 2), SGRAFFITO);
    // pod pavlačí sgrafito přechází do režného zdiva s malými okny
    field(m, f, a, b, 65.5, walk, i % 2 ? null : sash(m, f, cx + 0.8, 70.4, 0.55, 0.95, CUT, { frame: DARK_SASH, trim: CUT, surround: [[0, D], [0, D + 0.05], [0.24, D + 0.05], [0.26, D]] }), SGRAFFITO);
    face(m, f, a, b, 53, 65.5, D, { color: '#b0a48f', kind: KIND.rubble, soot: 0.15 });
    // mělký pilíř mezi poli
    if (i) raise(m, f, a - 0.75, a + 0.75, 65.5, 82.6, D, D + 0.22, SGRAFFITO);
  }
  // pavlač: deska na krakorcích a kované zábradlí
  raise(m, f, 0.4, r.len - 1.2, walk - 0.16, walk, D, D + 1.25, { ...CUT, color: '#8f8774', soot: 0.3 });
  const P = (x: number, y: number, z: number) => V(x, y, D + z).applyMatrix4(f), end = r.len - 1.2;
  for (let x = 0.9; x < end; x += 1.55) raise(m, f, x - 0.12, x + 0.12, walk - 0.52, walk - 0.16, D, D + 0.95, CUT);
  // madla a sloupky drží linku zábradlí i z dálky, hustou mříž mezi nimi rozpustí shader od 40 m (KIND.rail)
  for (const y of [0.1, 1.05]) m.rod(P(0.4, walk + y, 1.2), P(end, walk + y, 1.2), 0.035, IRON, 4);
  m.fine(() => {
    for (let x = 0.4; x <= end; x += 1.55) raise(m, f, x - 0.03, x + 0.03, walk, walk + 1.05, D + 1.17, D + 1.23, IRON);
    for (let x = 0.4; x <= end; x += 0.145) face(m, f, x - 0.012, x + 0.012, walk + 0.08, walk + 1.05, D + 1.2, { ...IRON, kind: KIND.rail });
  });
  // hrázděná chodba pod okapem
  const g = runs(gallery, 0)[0], n = 30, step = g.len / n, y0 = 83.2, y1 = 86.45, Z = 0.12;
  band(m, gallery, [[-1.9, -1.15], [-1.7, -1.1], [-1.6, -0.75], [-1.1, -0.62], [-1.0, -0.4], [-0.35, -0.28], [-0.2, -0.06], [0.1, 0]], y0, { ...CUT, soot: 0.5 });
  for (let i = 0; i < n; i++) {
    const cx = (i + 0.5) * step, a = i * step, h = box2(cx - 0.42, cx + 0.42, 84.78, 85.72);
    field(m, g.f, a, a + step, y0, y1, h, WHITE, Z);
    face(m, g.f, cx - 0.42, cx + 0.42, 84.78, 85.72, 0.05, LEAD);
    m.fine(() => m.trim(g.f, h, [[-0.05, Z - 0.05], [-0.05, Z + 0.03], [0.04, Z + 0.03], [0.04, Z]], DARK_SASH, true));
    raise(m, g.f, a - 0.1, a + 0.1, i % 2 ? 84.6 : y0, y1 - 0.2, Z, Z + 0.07, TIMBER);
    // vyříznuté pásky pod vaznicí
    m.fine(() => { for (const e of [0, 1]) { const x = a + e * step, d = e ? -1 : 1, q = [0, 1, 2, 3, 4].map((j) => { const t = j / 4 * Math.PI / 2; return V(x + d * (0.1 + 0.26 * (1 - Math.cos(t))), y1 - 0.75 + 0.55 * Math.sin(t), Z + 0.05).applyMatrix4(g.f); }), c = V(x + d * 0.1, y1 - 0.2, Z + 0.05).applyMatrix4(g.f); for (let j = 0; j < 4; j++) if (e) m.tri(c, q[j + 1], q[j], TIMBER); else m.tri(c, q[j], q[j + 1], TIMBER); } });
  }
  for (const [a, b] of [[y0, y0 + 0.24], [84.42, 84.62], [y1 - 0.24, y1]]) raise(m, g.f, -0.1, g.len + 0.1, a, b, Z, Z + 0.1, TIMBER);
  for (const e of [0, g.len]) { const q = tr(g.f, e, 0, 0).multiply(at(0, 0, 0, e ? Math.PI / 2 : -Math.PI / 2)); face(m, q, e ? -Z : -1.9, e ? 1.9 : Z, y0, y1, 0.02, WHITE); }
  band(m, gallery, [[0.1, 0], [0.5, 0], [0.52, 0.12], [0.1, 0.2]], y1 - 0.06, ZINC);
  // hlavní okap sálu
  band(m, path, proud([[0, -0.4], [0.1, -0.3], [0.24, -0.1], [0.42, -0.06], [0.42, 0.06], [-0.4, 0.12]]), top, stucco('#e6d3b3'));
}
/** vikýřek s plechovým čelem na střeše: `slope` je stoupání roviny */
export function hatch(m: Mason, x: number, z: number, y: number, yaw: number, slope: number, w = 0.95, cover?: Stone): void {
  const f = at(x, y, z, yaw), h = 0.62, d = (h - 0.12) / Math.max(0.2, slope), P = (a: number, b: number, c: number) => V(a, b, c).applyMatrix4(f), roof: Stone = cover ?? { color: '#8a3b29', layer: LAYER.tile, rough: 0.85 }, side = cover ?? paint('#4d3b30', 0.8);
  face(m, f, -w / 2, w / 2, -0.2, h, 0, side); face(m, f, -w * 0.32, w * 0.32, 0.1, h - 0.14, 0.02, pane(x, z));
  m.quad(P(-w / 2 - 0.1, h, 0.14), P(w / 2 + 0.1, h, 0.14), P(w / 2 + 0.55, h + 0.12, -d - 0.3), P(-w / 2 - 0.55, h + 0.12, -d - 0.3), roof);
  m.tri(P(-w / 2, -0.2, 0), P(-w / 2, h, 0), P(-w / 2, h, -d), side); m.tri(P(w / 2, h, 0), P(w / 2, -0.2, 0), P(w / 2, h, -d), side);
}

/** kostel Všech svatých: šedá jižní stěna se dvěma okny s kružbou, kamenný závěr s opěráky */
function allSaints(m: Mason, path: P2[]): void {
  const list = runs(path), top = 87.1, low = 55, grey = stucco('#cfd1d0'), stone: Stone = { color: '#a1967f', kind: KIND.ashlar, soot: 0.38 }, lace: Stone = { ...CUT, color: '#9b907c', soot: 0.3 };
  list.forEach((r, k) => {
    const s = k ? stone : grey, n = k ? 1 : 2, bay = r.len / n, f = tr(r.f, 0, 0, D);
    for (let i = 0; i < n; i++) {
      const cx = (i + 0.5) * bay, w = Math.min(2.3, bay * 0.52), a = i ? i * bay : r.x0, b = i < n - 1 ? (i + 1) * bay : r.x1;
      const holes = [gothicWindow(m, f, cx, 73.4, w, 8.8 - w * 0.87, lace, { depth: 0.24, splay: 0.12, lights: w > 1.8 ? 3 : 2, glass: LEAD, trim: k ? undefined : [[0, 0], [0, 0.04], [0.12, 0.04], [0.14, 0]] })];
      if (!k) { const o = ellipse(cx, 85.4, 0.42, 0.42, 14); holes.push(o); m.reveal(f, o, 0, -0.24, lace); m.panel(f, o, -0.22, LEAD); }
      m.wall(f, box2(a, b, low, top), holes, s);
    }
  });
  // opěráky v nárožích závěru
  for (let k = 1; k < list.length; k++) {
    const p = path[k], a = list[k - 1].f, b = list[k].f, yaw = Math.atan2(a.elements[8] + b.elements[8], a.elements[10] + b.elements[10]), f = at(p[0], 0, p[1], yaw);
    for (const [y0, y1, d] of [[low, 74, 2.1], [74, 81, 1.65], [81, 85, 1.2]] as const) {
      raise(m, f, -0.45, 0.45, y0, y1, 0, d, stone);
      const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f); m.quad(P(-0.5, y1, d + 0.06), P(0.5, y1, d + 0.06), P(0.5, y1 + 0.75, d - 0.5), P(-0.5, y1 + 0.75, d - 0.5), { ...stone, soot: 0.6 });
    }
  }
  band(m, path, proud([[0, -0.5], [0.08, -0.42], [0.1, -0.2], [0.34, -0.04], [0.36, 0.06], [-0.4, 0.14]]), top, lace);
}

// ---- Ústav šlechtičen ----------------------------------------------------------------------------------------------
const MINT = stucco('#c3d2b8'), CREAM = stucco('#ddd3ae'), GREEN = stucco('#93ab88'), PLINTH = stucco('#a3a49d', KIND.plain, 0.2), PALE_SOFT = stucco('#e4e0cd', KIND.plain, 0.06);
const BALUSTRADE: Stone = { color: '#8d7b66', soot: 0.25 };
/**
 * Osy oken podle čelní fotografie z věže Staroměstské radnice (docs/ultra-hrad.md, krok 7), u v rámci Hradu. Rozteč není
 * stejná: nad rizality jsou okna po dvojicích, mezi nimi po jednom.
 */
const LADIES_AXES = [
  162.9, 166.2, 169.2, 171.5, 174.8, 178.2, 181.6, 184.8, 188, 191.5, 194.2, 198, 200.9, 203.7, 206.4, 209,
  214.6, 217.6, 220.6, 223.4, 226.4, 229.4, 232.3, 235.2, 238.1, 241, 243.9, 246.9, 249.9,
  255.6, 258.6, 261.6, 264.6, 267.4, 270.8, 273.4, 276.9, 279.9, 283.1, 286.1, 289.2, 292.1, 294.6, 298, 300.9,
];
/** střední část s vysokou atikou; její kraje kryjí svody */
const MIDDLE = [210.5, 254.1] as const;
/** vikýře v atice: oválný nad krajními dvojicemi, s půlkruhovým oknem nad jednou osou, plný blok nad ostatními dvojicemi */
const DORMERS: readonly [number, 'oval' | 'arch' | 'block'][] = [[170.4, 'oval'], [181.6, 'arch'], [192.9, 'block'], [203.7, 'arch'], [261.6, 'arch'], [272.1, 'block'], [283.1, 'arch'], [293.3, 'oval']];
/** předstupující rizality s terasami: střed a šířka podle částí OSM 476905442–476905454, které zakryjí */
const TERRACES = [[171.1, 7.8], [193.7, 8.6], [215.6, 9.8], [232.6, 17.6], [248.5, 10.2], [270, 8.4], [292.9, 7.8]] as const;

function ladies(m: Mason, path: P2[]): void {
  const list = runs(path), top = 78.5, foot = 63.6, cu = CASTLE_ULTRA.hradUstav.c[0];
  /** místo na jižním průčelí podle u (rámec úseku a x) */
  const locate = (u: number) => { let k = 1; while (k < list.length - 1 && path[k + 1][0] < u - cu) k++; const [a, b] = [path[k], path[k + 1]]; return { r: list[k], k, x: (u - cu - a[0]) / (b[0] - a[0]) * list[k].len }; };
  const copper: Stone = { ...COPPER, color: '#6f8f7c' };
  /** segment nebo trojúhelník nad oknem hlavního patra */
  const hood = (f: THREE.Matrix4, x: number, round: boolean) => {
    const w = 0.98, y = 73.3, line: P2[] = round ? Array.from({ length: 7 }, (_, j) => { const t = j / 6 * 2 - 1; return [x - t * w, y + 0.55 * (1 - t * t)]; }) : [[x + w, y], [x, y + 0.6], [x - w, y]];
    m.fine(() => {
      m.panel(f, [...line].reverse(), D + 0.06, MINT);
      m.trim(f, line, [[0, D], [0, D + 0.14], [0.06, D + 0.26], [0.13, D + 0.28], [0.17, D]], GREEN);
      for (const e of [-1, 1]) raise(m, f, x + e * 0.78 - 0.09, x + e * 0.78 + 0.09, y - 0.62, y - 0.1, D, D + 0.14, GREEN);
    });
    flat(m, f, x - w, x + w, y - 0.12, y, D + 0.22, GREEN);
  };
  /** okno přízemí: záklenek, rovná římsa na konzolkách a zrcadlo pod kordonem */
  const low = (f: THREE.Matrix4, x: number, hw: number, z = D) => m.fine(() => {
    raise(m, f, x - hw - 0.3, x + hw + 0.3, 67.78, 67.9, z, z + 0.22, GREEN);
    for (const e of [-1, 1]) raise(m, f, x + e * (hw + 0.08) - 0.07, x + e * (hw + 0.08) + 0.07, 67.45, 67.78, z, z + 0.14, GREEN);
    m.trim(f, box2(x - hw - 0.12, x + hw + 0.12, 68.08, 68.72), [[0, z], [0, z + 0.03], [0.05, z + 0.03], [0.05, z]], GREEN, true);
  });
  /** jedna okenní osa přes všechna patra v mezích a až b */
  const bay = (f: THREE.Matrix4, x: number, a: number, b: number, round: boolean) => {
    const hw = Math.min(1.02, (b - a) / 2 - 0.3), cell = (y0: number, y1: number, h: P2[]) => {
      // omítka: mátové pole kolem okna, krémové pruhy k pilastrům
      const l = Math.max(a, x - hw), r = Math.min(b, x + hw);
      face(m, f, a, l, y0, y1, D, CREAM); face(m, f, r, b, y0, y1, D, CREAM); field(m, f, l, r, y0, y1, h, MINT);
    };
    cell(74.6, top, sash(m, f, x, 76.3, 0.6, 0.95, MINT, { trim: GREEN, bars: 2, surround: [[0, D], [0.01, D + 0.05], [0.2, D + 0.05], [0.24, D]] }));
    cell(69.1, 74.6, sash(m, f, x, 71.7, 0.62, 1.2, MINT, { trim: GREEN }));
    cell(foot, 69.1, sash(m, f, x, 66.0, 0.64, 1.3, MINT, { trim: GREEN }, 1));
    face(m, f, a, b, 48, foot, D, PLINTH);
    hood(f, x, round); low(f, x, 0.64);
    // zvlněná římsa se zrcátkem nad okny posledního patra
    m.fine(() => {
      m.trim(f, Array.from({ length: 7 }, (_, j): P2 => { const t = j / 6 * 2 - 1; return [x - t * 0.82, 77.36 + 0.34 * (1 - t * t)]; }), [[0, D], [0, D + 0.08], [0.07, D + 0.12], [0.1, D]], GREEN);
      face(m, f, x - 0.2, x + 0.2, 77.3, 77.56, D + 0.03, CREAM);
    });
  };
  /** pilastr přes obě horní patra, dole s pásovou bosáží */
  const pilaster = (f: THREE.Matrix4, x: number, w: number) => {
    flat(m, f, x - w / 2, x + w / 2, foot + 0.1, 68.85, D + 0.07, { ...GREEN, kind: KIND.banded });
    flat(m, f, x - w / 2, x + w / 2, 69.3, 77.8, D + 0.08, GREEN);
    m.fine(() => { raise(m, f, x - w / 2 - 0.05, x + w / 2 + 0.05, 77.28, 77.42, D, D + 0.14, GREEN); raise(m, f, x - w / 2 - 0.04, x + w / 2 + 0.04, 69.3, 69.75, D, D + 0.12, GREEN); });
  };

  // západní konec ke kostelu Všech svatých
  for (let i = 0; i < 3; i++) {
    const r = list[0], s = r.len / 3;
    bay(r.f, (i + 0.5) * s, i ? i * s : r.x0, i < 2 ? (i + 1) * s : r.x1, false);
    if (i) pilaster(r.f, i * s, 0.8);
  }
  // jižní průčelí
  const spots = LADIES_AXES.map((u) => { const s = locate(u); return { u, ...s, x: Math.min(s.r.len - 0.95, Math.max(0.95, s.x)) }; }), paired = (u: number) => DORMERS.some(([c, kind]) => kind !== 'arch' && Math.abs(c - u) < 2);
  /** kraje os: uprostřed mezi okny téže stěny nebo na svodu, jinak konec stěny */
  const joint = (i: number): number | null => { const s = spots[i], n = spots[i + 1]; if (!s || !n || s.k !== n.k) return null; const pipe = MIDDLE.find((u) => u > s.u && u < n.u); return pipe ? locate(pipe).x : (s.x + n.x) / 2; };
  const edges = spots.map((s, i) => [joint(i - 1) ?? s.r.x0, joint(i) ?? s.r.x1]);
  spots.forEach((s, i) => {
    const [a, b] = edges[i], middle = s.u > MIDDLE[0] && s.u < MIDDLE[1];
    bay(s.r.f, s.x, a, b, middle ? i % 2 === 0 : paired(s.u));
    const n = spots[i + 1];
    if (!n) return;
    if (MIDDLE.some((u) => u > s.u && u < n.u)) { const out = s.u < MIDDLE[0] ? -1 : 1; pilaster(s.r.f, b + out * 0.4, 0.55); pilaster(s.r.f, b - out * 0.62, 0.8); return; }
    // v ohybu zdi stojí pilastr na delší straně mezi okny
    const q = n.k === s.k ? { r: s.r, x: b, gap: n.x - s.x } : s.r.len - s.x > n.x ? { r: s.r, x: (s.x + s.r.len) / 2 + 0.3, gap: s.r.len - s.x + 0.9 } : { r: n.r, x: n.x / 2 - 0.3, gap: n.x + 0.9 };
    pilaster(q.r.f, q.x, Math.min(0.95, q.gap - 1.75));
  });
  pilaster(spots[0].r.f, 0.5, 0.8); pilaster(list[list.length - 1].f, list[list.length - 1].len - 0.42, 0.8);
  // svody na krajích střední části
  m.fine(() => { for (const u of MIDDLE) { const { r, x } = locate(u), P = (y: number) => V(x, y, D + 0.2).applyMatrix4(r.f); m.rod(P(foot), P(top - 0.4), 0.08, PIPE, 6); } });

  band(m, path, proud([[0, -0.2], [0.08, -0.14], [0.1, 0.04], [0.18, 0.08], [0, 0.18]]), 69.05, CREAM);
  band(m, path, proud([[0.02, -0.2], [0.16, -0.12], [0.2, 0.1], [0, 0.3]]), foot, PLINTH);
  band(m, path, proud([[0, -0.62], [0.06, -0.56], [0.08, -0.36], [0.26, -0.26], [0.3, -0.18], [0.56, -0.14]]), top, GREEN);
  band(m, path, [[D + 0.56, -0.14], [D + 0.62, -0.02], [D + 0.5, 0.1], [-0.05, 0.34]], top, copper);

  // atika: pilířky nad pilastry a mezi nimi obloučky, pod kterými jsou vidět tašky
  const Y = top + 0.2, H = top + 1.25, HIGH = top + 2.75;
  /** svislá deska s obrysem: líc, rub a horní hrana */
  const slab = (f: THREE.Matrix4, p: P2[], z0: number, z1: number, s: Stone) => {
    m.panel(f, p, z1, s);
    m.panel(f.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI)), p.map(([x, y]): P2 => [-x, y]).reverse(), -z0, s);
    p.forEach((q, i) => { const n = p[(i + 1) % p.length], P = ([x, y]: P2, z: number) => V(x, y, z).applyMatrix4(f); if (Math.abs(n[0] - q[0]) > 1e-3 || q[1] !== n[1]) m.quad(P(q, z0), P(q, z1), P(n, z1), P(n, z0), s); });
  };
  const arch = (f: THREE.Matrix4, a: number, b: number, open: boolean, cap: number) => {
    const c = (a + b) / 2, w = (b - a) / 2, under = Array.from({ length: 7 }, (_, j): P2 => { const t = j / 6 * 2 - 1; return [c + t * w, Y + 0.62 * (1 - t * t)]; });
    if (open) slab(f, [...under, [b, cap], [a, cap]], 0.02, 0.24, PALE_SOFT);
    else { slab(f, [[a, Y - 0.2], [b, Y - 0.2], [b, cap], [a, cap]], 0.02, 0.24, PALE_SOFT); m.fine(() => m.trim(f, [...under].reverse(), [[-0.05, 0.24], [-0.05, 0.3], [0.05, 0.3], [0.05, 0.24]], PALE_SOFT)); }
  };
  const cell = (r: Run, a: number, b: number, u: number) => {
    const middle = u > MIDDLE[0] && u < MIDDLE[1], over = DORMERS.some(([c, kind]) => Math.abs(c - u) < (kind === 'arch' ? 0.8 : 2)), w = 0.36;
    raise(m, r.f, a, a + w, Y - 0.2, H + 0.05, 0, 0.4, PALE_SOFT); raise(m, r.f, b - w, b, Y - 0.2, H + 0.05, 0, 0.4, PALE_SOFT);
    arch(r.f, a + w, b - w, !over, H - 0.12);
    if (middle) { slab(r.f, box2(a, b, H - 0.14, HIGH), 0, 0.3, PALE_SOFT); m.fine(() => { m.trim(r.f, box2(a + 0.35, b - 0.35, H + 0.3, HIGH - 0.35), [[0, 0.3], [0, 0.34], [0.06, 0.34], [0.06, 0.3]], PALE_SOFT, true); }); }
  };
  for (let i = 0; i < 3; i++) cell(list[0], i ? i * list[0].len / 3 : list[0].x0, (i + 1) * list[0].len / 3, 160);
  spots.forEach((s, i) => cell(s.r, edges[i][0], edges[i][1], s.u));
  const coping: Profile = [[0.38, -0.12], [0.5, -0.06], [0.5, 0.03], [0.1, 0.1], [-0.08, 0.02]];
  /** část čáry průčelí mezi dvěma u */
  const stretch = (u0: number, u1: number): P2[] => { const at0 = (u: number): P2 => { const { r, x } = locate(u), v = V(x, 0, 0).applyMatrix4(r.f); return [v.x, v.z]; }; return [at0(u0), ...path.slice(2, -1).filter(([x]) => x > u0 - cu + 0.05 && x < u1 - cu - 0.05), at0(u1)]; };
  band(m, [path[0], ...stretch(161.2, MIDDLE[0])], coping, H, ZINC); band(m, stretch(MIDDLE[1], 302.9), coping, H, ZINC);
  // zvýšený střed atiky s volutami a segmentem
  {
    const { r, x } = locate(232.3), y = HIGH - 0.02, half = 5.4;
    const step = (e: number): P2[] => [[x + e * (half + 1.5), y], [x + e * (half + 0.7), y + 0.12], [x + e * (half + 0.15), y + 0.5], [x + e * half, y + 0.8]];
    const crown: P2[] = Array.from({ length: 9 }, (_, j) => { const t = 1 - j / 4; return [x + t * 1.9, y + 0.8 + 0.5 * (1 - t * t)]; });
    slab(r.f, [...step(1), ...crown, ...step(-1).reverse()], 0, 0.3, PALE_SOFT);
    m.trim(r.f, [...step(1), ...crown, ...step(-1).reverse()], [[-0.1, 0.3], [-0.04, 0.44], [0.05, 0.46], [0.08, -0.06]], ZINC);
    band(m, stretch(MIDDLE[0], 232.3 - half - 1.5), coping, HIGH, ZINC); band(m, stretch(232.3 + half + 1.5, MIDDLE[1]), coping, HIGH, ZINC);
  }
  // nízký trojúhelný štít před atikou
  {
    const { r, x } = locate(232.3), h = 2.2, w = 8.6, y = top + 0.12;
    m.panel(r.f, [[x - w, y], [x + w, y], [x, y + h]], D + 0.16, PALE_SOFT);
    m.trim(r.f, [[x + w, y], [x, y + h], [x - w, y]], [[-0.24, D + 0.16], [-0.2, D + 0.26], [-0.02, D + 0.46], [0.1, D + 0.52], [0.14, D + 0.44], [0.2, 0.2]], GREEN);
    m.panel(r.f, ellipse(x, y + 1.0, 0.24, 0.24, 8), D + 0.18, pane(3, 9));
  }
  // zděné vikýře s volutami a měděnou stříškou
  for (const [u, kind] of DORMERS) {
    const { r, x } = locate(u), f = r.f, y = H - 0.05, wide = kind === 'arch' ? 1.75 : 2.85, z = 0.34, back = -4.6;
    if (kind === 'block') {
      slab(f, box2(x - wide, x + wide, y, y + 0.95), -0.4, z, PALE_SOFT);
      band(m, stretch(u - wide, u + wide), coping, y + 0.95, ZINC);
      continue;
    }
    const oval = kind === 'oval', hw = oval ? 1.7 : 1.32, side0 = oval ? 0.75 : 1.75, rise = oval ? 1.15 : 0.6;
    const side = (e: number): P2[] => [[x + e * wide, y], [x + e * (wide - 0.05), y + 0.22], [x + e * (hw + (wide - hw) * 0.45), y + 0.4], [x + e * (hw + 0.1), y + side0 * 0.75], [x + e * hw, y + side0]];
    const lid: P2[] = Array.from({ length: 9 }, (_, j) => { const t = Math.PI * j / 8; return [x + Math.cos(t) * hw, y + side0 + rise * Math.sin(t)]; });
    const hole = oval ? ellipse(x, y + 0.98, 0.92, 0.66, 16) : shift(roundArch(1.16, 1.12, 8), x, y + 0.42);
    m.wall(f, [...side(1), ...lid.slice(1, -1), ...side(-1).reverse()], [hole], PALE_SOFT, z); m.reveal(f, hole, z, z - 0.3, PALE_SOFT); m.panel(f, hole, z - 0.28, oval ? pane(u, 5) : { color: '#3b322a', kind: KIND.paint, rough: 0.8 });
    // stříška přetažená dozadu pod hřeben, vpředu s okapovou římsou
    m.trim(f, lid, [[-0.08, z], [-0.04, z + 0.2], [0.09, z + 0.24], [0.12, back]], { ...copper, color: '#59685e' });
    for (const e of [-1, 1]) { const P = (a: number, b: number) => V(x + e * hw, a, b).applyMatrix4(f), q = [P(y, z), P(y, back), P(y + side0, back), P(y + side0, z)]; if (e > 0) m.quad(q[0], q[1], q[2], q[3], PALE_SOFT); else m.quad(q[3], q[2], q[1], q[0], PALE_SOFT); }
    m.fine(() => {
      for (const e of [-1, 1]) m.trim(f, e > 0 ? side(1) : [...side(-1)].reverse(), [[-0.14, z], [-0.12, z + 0.08], [0.02, z + 0.08], [0.04, 0]], PALE_SOFT);
      m.trim(f, oval ? hole : jambs(hole), [[0, z], [0, z + 0.06], [0.16, z + 0.07], [0.2, z]], { ...GREEN, color: '#b3bda1' }, oval);
      if (oval) { raise(m, f, x - 0.03, x + 0.03, y + 0.34, y + 1.62, z - 0.27, z - 0.2, DARK_SASH); raise(m, f, x - 0.9, x + 0.9, y + 0.95, y + 1.01, z - 0.27, z - 0.2, DARK_SASH); }
      else for (let j = 0; j < 7; j++) raise(m, f, x - 0.56, x + 0.56, y + 0.5 + j * 0.2, y + 0.58 + j * 0.2, z - 0.28, z - 0.18, DARK_SASH);
    });
  }

  // předstupující rizality s terasami na šikmém soklu
  for (const [u, w] of TERRACES) {
    const { r, x } = locate(u), d = 3.4, c = 2.3, P = (a: number, b: number): P2 => { const v = V(x + a, 0, D + b).applyMatrix4(r.f); return [v.x, v.z]; };
    const plan = [P(-w / 2, 0), P(-w / 2 + c * 0.2, d - c), P(-w / 2 + c, d), P(w / 2 - c, d), P(w / 2 - c * 0.2, d - c), P(w / 2, 0)], sides = runs(plan, 0), y1 = 68.9;
    sides.forEach((q, i) => {
      // hlavní rizalit má vpředu dvě okna, ostatní jedno
      const g = tr(q.f, 0, 0, -D), k = i === 2 && w > 15 ? 2 : 1, s = q.len / k;
      for (let j = 0; j < k; j++) {
        const cx = (j + 0.5) * s, open = q.len > 1.5, hw = Math.min(1.05, s / 2 - 0.42), wn = Math.min(0.68, s * 0.24);
        if (!open) { face(m, g, j * s, (j + 1) * s, foot + 0.6, y1, D, CREAM); continue; }
        face(m, g, j * s, cx - hw, foot + 0.6, y1, D, CREAM); face(m, g, cx + hw, (j + 1) * s, foot + 0.6, y1, D, CREAM);
        field(m, g, cx - hw, cx + hw, foot + 0.6, y1, sash(m, g, cx, 66.05, wn, 1.3, MINT, { trim: GREEN }, 1), MINT); low(g, cx, wn);
        if (j) raise(m, g, j * s - 0.45, j * s + 0.45, foot + 0.6, y1, D, D + 0.05, GREEN);
      }
      for (const e of [0, q.len]) raise(m, g, e ? e - 0.34 : 0, e ? e : 0.34, foot + 0.6, y1, D, D + 0.05, GREEN);
    });
    // rozšiřující se sokl
    band(m, plan, [[2.2, 48], [0.35, foot], [0.2, foot + 0.35], [0, foot + 0.6]], 0, PLINTH);
    band(m, plan, [[0, -0.35], [0.06, -0.3], [0.1, -0.12], [0.3, -0.04], [0.34, 0.08], [0, 0.12]], y1, BALUSTRADE);
    m.prism(plan, y1 - 0.1, y1 + 0.06, { ...CUT, color: '#a7a596' });
    band(m, plan, [[-0.26, 0.86], [-0.02, 0.86], [0.02, 0.94], [-0.02, 1.02], [-0.26, 1.02], [-0.26, 0.86]], y1 + 0.06, BALUSTRADE);
    for (const q of sides) {
      const k = Math.max(1, Math.round(q.len / 0.3)), s = q.len / k;
      raise(m, q.f, 0, 0.36, y1 + 0.06, y1 + 0.96, -0.26, 0, BALUSTRADE);
      m.fine(() => { for (let j = 1; j < k; j++) { const v = V(j * s + 0.06, 0, -0.14).applyMatrix4(q.f); m.loft(v.x, v.z, [[0.09, y1 + 0.1], [0.05, y1 + 0.2], [0.1, y1 + 0.4], [0.045, y1 + 0.66], [0.09, y1 + 0.9]], 6, BALUSTRADE, 0, true); } });
    }
  }
}

// ---- úseky ---------------------------------------------------------------------------------------------------------
const ustav = PALACE_PARTS.get(28649)!().walls;
const palace = PALACE_PARTS.get(3367557)!(), south = palace.walls.filter((w) => w.front === FRONT.south);
/** úsek pláště: střed a obal pro dosah, stavba v místním rámci */
export function castle(m: Mason, key: keyof typeof CASTLE_ULTRA, st?: Statues): void {
  const [cu, cv] = CASTLE_ULTRA[key].c, local = (p: readonly Plan[]): P2[] => p.map(([u, v]): P2 => [u - cu, v - cv]);
  const wall = (front: number) => palace.walls.find((w) => w.front === front)!;
  if (key === 'hradZapad') {
    const p = local([...palace.walls[0].p, palace.walls[1].p[1]]), axes = [...palace.walls[0].axes!, ...palace.walls[1].axes!];
    newPalace(m, runs(p), p, axes, YELLOW, 62, true); attic(m, runs(p), p, axes, YELLOW);
    const list = runs(p); for (const [k, x] of [[0, list[0].x1 - 0.5], [1, list[1].x0]] as const) raise(m, list[k].f, x, x + 0.5, 76.7, 88.9, D, D + 0.06, YELLOW.band);
    for (const b of palace.blocks) if (b.c[0] < -97) chimney(m, b.c[0] - cu, b.c[1] - cv, b);
  } else if (key === 'hradJih') {
    const p = local([...south[0].p, ...south[1].p.slice(1)]);
    newPalace(m, runs(p), p, [...south[0].axes!, ...south[1].axes!], SOUTH, 56, false);
    for (const b of palace.blocks) if (b.c[0] < 60 && b.c[0] > -97) chimney(m, b.c[0] - cu, b.c[1] - cv, b);
  } else if (key === 'hradStaryPalac') {
    ludvik(m, local(wall(FRONT.ludvik).p));
    hall(m, local(wall(FRONT.vladislav).p), local(wall(FRONT.gallery).p));
    allSaints(m, local(PALACE_PARTS.get(1568419129)!().walls.flatMap((w, i) => (i ? w.p.slice(1, 5) : w.p))));
    for (const b of palace.blocks) if (b.c[0] >= 60) chimney(m, b.c[0] - cu, b.c[1] - cv, b);
    for (let i = 0; i < 7; i++) for (const [v, y] of [[52.6, 91.1], [49.4, 94.3]]) hatch(m, 79 + i * 6.3 + (v < 50 ? 3 : 0) - cu, v - cv, y, 0, 0.99);
    for (const v of [59, 64.5, 70]) hatch(m, 72.4 - cu, v - cv, 90.2, Math.PI / 2, 1.25);
    hatch(m, 68.8 - cu, 78.6 - cv, 90.2, 0, 0.87);
  } else if (key === 'hradNadvori2') {
    // stěny kolem II. nádvoří od jižního křídla přes západ a sever k východu (jihovýchodní kout s kaplí sv. Kříže zůstává běžný); oblouky stojí na průchodech z OSM
    // čára je přímo obrys hmoty: opsané body se od ní rozešly až o 0,26 m a zeď prorostla okny
    const [west, north, east] = palace.walls.slice(7, 10), p = local([east.p[4], ...west.p, ...north.p.slice(1), ...east.p.slice(1, 3)]);
    // úsek čáry → stěna a úsek v castlePlan.ts; oblouky stojí na průchodech z OSM
    const at = [[9, 4], [7, 0], [7, 1], [8, 0], [9, 0], [9, 1]], portals = palacePortals();
    newPalace(m, runs(p), p, [6, 9, 13, 10, 11, 6], YELLOW, 66, true, undefined, (k) => portals.filter((q) => q.wall === at[k][0] && q.seg === at[k][1]));
    // dvě řady plechových vikýřů na břidlici severního křídla
    for (let i = 0; i < 6; i++) for (const [y, shift] of [[92, 0], [95.2, 2.6]]) hatch(m, -128 + i * 5.1 + shift - cu, -41.3 - (y - 89.7) / 0.62 - cv, y, 0, 0.62, 1.05, paint('#4c5553', 0.5));
  } else if (key === 'hradNadvori1') {
    // křídla kolem I. nádvoří: jižní křídlo zevnitř, západní s Matyášovou branou, severní pavilon k náměstí
    const s = local(palace.walls[4].p), n = local(palace.walls[5].p), gated = 6, portals = palacePortals(), sa = [6, 2, 4], na = [10, 5, 4, 2, 6, 5, 7, 5];
    newPalace(m, runs(s), s, sa, YELLOW, 62, true); attic(m, runs(s), s, sa, YELLOW);
    const list = runs(n); newPalace(m, list, n, na, YELLOW, 62, true, (k, i) => k === gated && i > 1 && i < 5, (k) => (k === gated ? [] : portals.filter((q) => q.wall === 5 && q.seg === k)), gated); attic(m, list, n, na, YELLOW, gated);
    gate(m, tr(list[gated].f, list[gated].len / 2, 0, 0), 72.1);
    if (st) trophies(m, st, tr(list[gated].f, list[gated].len / 2, 91.35, 0.18), list[gated].len);
  } else ladies(m, local([...ustav[1].p.slice(2), ...ustav[0].p.slice(1)]));
}
/** komín a plechový vikýř na místě hranolu z castlePlan.ts */
export function chimney(m: Mason, x: number, z: number, b: { w: number; d: number; a: number; y0: number; y1: number; color: string; cap?: string }): void {
  const g = 0.12, w = b.w + g, d = b.d + g, yaw = -b.a;
  if (b.cap) {
    const f = at(x, 0, z, yaw), s: Stone = { ...COPPER, color: '#64887d' };
    m.box(x, z, w, d, b.y0, b.y1 + 0.02, s, yaw); face(m, f, -0.42, 0.42, b.y0 + 0.9, b.y1 - 0.3, d / 2 + 0.03, pane(x, z));
    m.course(rect(0, 0, w, d).map(([p, q]): P2 => { const v = V(p, 0, q).applyMatrix4(f); return [v.x, v.z]; }), [[0, 0], [0.14, 0], [0.14, 0.08], [-0.5, 0.42]], b.y1, s);
    return;
  }
  const plan = rect(0, 0, w, d).map(([p, q]): P2 => { const v = V(p, 0, q).applyMatrix4(at(x, 0, z, yaw)); return [v.x, v.z]; });
  const wall = stucco(b.color);
  m.prism(plan, b.y0, b.y1 + 0.02, wall);
  m.course(plan, [[0, -0.5], [0.08, -0.44], [0.08, -0.32], [0, -0.28]], b.y1, wall);
  m.course(plan, [[0, -0.1], [0.14, -0.04], [0.16, 0.08], [-0.4, 0.2]], b.y1, ZINC);
  m.course(plan, [[0, 0], [0.12, 0.02], [0.12, 0.1], [0, 0.3]], b.y0 + 0.4, ZINC);
}
