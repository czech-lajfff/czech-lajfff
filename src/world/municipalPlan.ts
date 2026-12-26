// Obecní dům: společné rozměry běžného i podrobného modelu. Půdorys, střechy a výšky podle 3D modelu IPR Praha
// (list Praha 6-1), osy oken a členění průčelí podle fotografií. Rámec má osy světa (+x východ, +z jih), výšky jsou
// nad chodníkem náměstí Republiky.
import { frame, type XZ } from './nationalTheatrePlan';

export type P3 = [number, number, number];
export const Y = {
  shop: 7.6, balcony: 9.55, rail: 10.65, window: 9.65, arch: 16.3, frieze: 17.7, cornice: 18.5, parapet: 21.4, tile: 23.5, ledge: 23.8,
  ridge: 25.1, court: 21.5, plain: 20.8, north: 24.2, pavilion: 23.9,
  portal: 19.3, lunette: 19.9, crest: 27.1, drum: 21.5, dome: 28.4, lantern: 34, tip: 39.5,
};
/** obvod po směru: sever, nárožní pavilon, křídlo k náměstí, vstup, křídlo k Prašné bráně, jih, západ */
export const PLAN: XZ[] = [[-34.5, -22.97], [29.59, -39.22], [41.68, -38.56], [41.3, -30.17], [39.64, 5.78], [41.51, 6.6], [35.81, 17.97], [33.9, 16.78], [14.9, 38.98], [-7.52, 32.06], [-28.47, 0.59], [-38.05, -13.8]];
export const TOWER = { x: -37.5, z: -18.9, r: 4 };

export type Kind = 'street' | 'plain' | 'pavilion' | 'gala' | 'return' | 'portal';
export interface Side { kind: Kind; a: XZ; b: XZ; len: number; bays: number[]; top: number }
const KINDS: Kind[] = ['plain', 'pavilion', 'pavilion', 'gala', 'return', 'portal', 'return', 'gala', 'street', 'plain', 'plain'];
const BAYS = [0, 1, 1, 7, 0, 0, 0, 6, 7, 0, 0];
const perimeter: Side[] = KINDS.map((kind, i) => {
  const a = PLAN[i], b = PLAN[i + 1], { len } = frame(a, b), n = kind === 'plain' ? Math.floor((len - 1.5) / 3.5) : BAYS[i], step = kind === 'plain' ? 3.5 : Math.min(4.95, len / Math.max(1, n));
  return { kind, a, b, len, bays: Array.from({ length: n }, (_, j) => len / 2 + (j - (n - 1) / 2) * step), top: kind === 'pavilion' ? Y.pavilion : kind === 'street' ? Y.court : kind === 'plain' ? Y.plain : Y.cornice };
});
// U Prašné brány má mezi dvěma štíty pět os. Za rohem do Celetné
// pokračuje užší trojice nad balkonem a navazující uliční křídlo.
// https://commons.wikimedia.org/wiki/File:Staré_Město,_Celetná,_U_Prašné_brány_2,_Obecní_dům.jpg
// https://commons.wikimedia.org/wiki/File:Praha,_Prašná_brána_z_Celetné.jpg
const west = perimeter[9], axis = frame(west.a, west.b), frontage = 7.6;
const joint: XZ = [west.a[0] + frontage * axis.u, west.a[1] + frontage * axis.v];
export const CELETNA: Side = { kind: 'street', a: west.a, b: joint, len: frontage, bays: [1.8, 3.8, 5.8], top: Y.court };
const court: Side = { ...west, kind: 'street', top: Y.court, a: joint, len: west.len - frontage, bays: west.bays.slice(2).map(t => t - frontage) };
export const SIDES = [...perimeter.slice(0, 9), CELETNA, court, perimeter[10]];

// Výkladce, mezipatro, dvě vysoká patra a kratší okna pod římsou.
export const STREET_ROWS = [[0.35, 4.9], [5.65, 2.05], [9.58, 3.28], [14.05, 2.85], [18.3, 2.42]] as const;
export const PAIRED_FOOT = { offsets: [-0.42, 0.42], halfWidth: 0.22 };
export function streetPlan(s: Side) {
  const centre = s.len / 2, step = s.bays[1] - s.bays[0];
  const main = s === SIDES[8], corner = s === CELETNA;
  const supports = main ? [-1.5, -0.5, 0.5, 1.5] : corner ? [-0.5, 0.5] : [];
  return {
    width: corner ? 1.27 : 1.73, shop: step * 0.81,
    gables: main ? [2.28, s.len - 2.28] : [],
    balconyWidth: main ? step * 3.35 : corner ? 5.65 : 0,
    // Na úzký pilíř v Celetné se vejde jen jedna konzola.
    foot: corner ? { offsets: [0], halfWidth: 0.18 } : PAIRED_FOOT,
    dormers: main ? s.bays.slice(1, -1).map(t => centre + (t - centre) * 0.96) : [],
    supports: supports.map(i => centre + i * step),
  };
}
export const BAY = { w: 3.15, shop: 3.3, balcony: 1.5 };
/** řady oken hladkých dvorních stran: spodní hrana a výška */
export const PLAIN_ROWS: [number, number][] = [[1.4, 2.6], [5.3, 2.2], [9, 2.2], [12.7, 2.2], [16.4, 2.1]];

/** vstupní průčelí: střed, vyložení ven (n) a podél (u) */
export const GATE = (() => {
  const [ax, az] = PLAN[5], [bx, bz] = PLAN[6], len = Math.hypot(bx - ax, bz - az), n: XZ = [(az - bz) / -len, (bx - ax) / -len];
  return { x: (ax + bx) / 2, z: (az + bz) / 2, half: len / 2, n, yaw: Math.atan2(n[0], n[1]) };
})();
/** bod vstupu: u doprava při pohledu zvenku, v ven */
export const gate = (u: number, v: number): XZ => [GATE.x + u * GATE.n[1] + v * GATE.n[0], GATE.z - u * GATE.n[0] + v * GATE.n[1]];
export const PORTAL = { pylon: 5.5, pylonW: 1.75, recess: 0.9, outer: 6.05, inner: 4.35, balconyW: 6.2, balconyD: 5.4, column: [4.3, 4.3] as XZ };

/** kopule: střed, prstence [poloměr, výška] od římsy bubnu, počet žeber */
export const DOME = { x: 32.7, z: 8.15, ribs: 10, drum: 4.65, rings: [[5, 28.4], [5.05, 29.6], [4.82, 31], [4.3, 32.5], [3.4, 33.7], [2.3, 34.2]] as [number, number][], cap: [[2.05, 34.2], [2.05, 35.2], [1.6, 35.5], [0.75, 36.5], [0.5, 36.8], [0.5, 37.9], [0.06, 38.4], [0.03, 39.5]] as [number, number][] };
const LANTERNS: XZ[] = [[15.9, -32], [-13.1, -24.9], [-23.3, 1.7]];
export const CHIMNEYS: XZ[] = [[10.2, -12.5], [2.1, 8.7]];

export type Skin = 'lead' | 'glass' | 'tile' | 'wall' | 'trim' | 'dark';
/** plocha střechy nebo nástavby; `lod` 1 = blízká a střední úroveň i Ultra, 2 = jen nejhrubší, 3 = všechny */
export interface Poly { skin: Skin; p: P3[]; lod: number }

/** čára rovnoběžná s lomenou čarou ve vzdálenosti d dovnitř, rohy na pokos */
export function inset(path: XZ[], d: number): XZ[] {
  return path.map((p, i) => {
    const f = i ? frame(path[i - 1], p) : frame(p, path[1]), g = i < path.length - 1 ? frame(p, path[i + 1]) : f, nx = -(f.v + g.v), nz = f.u + g.u, k = d / Math.max(0.4, 1 + f.u * g.u + f.v * g.v);
    return [p[0] + nx * k, p[1] + nz * k];
  });
}

export const ROOFS: Poly[] = (() => {
  const out: Poly[] = [];
  const add = (skin: Skin, lod: number, p: P3[], from?: P3): void => {
    // orientace ven od bodu `from`, vodorovné plochy vzhůru
    const [a, b, c] = [p[0], p[1], p[2]], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length, s[2] + q[2] / p.length], [0, 0, 0]), dot = from ? n[0] * (m[0] - from[0]) + n[1] * (m[1] - from[1]) + n[2] * (m[2] - from[2]) : n[1];
    out.push({ skin, lod, p: dot < 0 ? [...p].reverse() : p });
  };
  const mid = (p: XZ[]): XZ => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
  const walls = (p: XZ[], y0: number, y1: number, lod: number, skin: Skin = 'wall'): void => { const [x, z] = mid(p); p.forEach((a, i) => { const b = p[(i + 1) % p.length]; add(skin, lod, [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [x, (y0 + y1) / 2, z]); }); };
  const cap = (p: XZ[], y: number, lod: number, skin: Skin = 'lead'): void => add(skin, lod, p.map(([x, z]) => [x, y, z]));
  const cone = (p: XZ[], y0: number, y1: number, lod: number, skin: Skin = 'lead'): void => { const [x, z] = mid(p); p.forEach((a, i) => { const b = p[(i + 1) % p.length]; add(skin, lod, [[a[0], y0, a[1]], [b[0], y0, b[1]], [x, y1, z]], [x, y0, z]); }); };
  // Bod uvnitř spodního prstence orientuje správně i podhled rozšiřující se římsy.
  const loft = (p: XZ[], y0: number, q: XZ[], y1: number, lod: number, skin: Skin): void => { const [x, z] = mid(p); p.forEach((a, i) => { const j = (i + 1) % p.length, b = p[j]; add(skin, lod, [[a[0], y0, a[1]], [b[0], y0, b[1]], [q[j][0], y1, q[j][1]], [q[i][0], y1, q[i][1]]], [x, y0, z]); }); };
  const ring = (x: number, z: number, r: number, n: number): XZ[] => Array.from({ length: n }, (_, i) => { const a = (i + 0.5) / n * Math.PI * 2; return [x + r * Math.sin(a), z + r * Math.cos(a)]; });
  // plochá střecha dvora mezi křídly
  cap(PLAN, Y.court, 3);
  // křídla do ulic: atika, zaoblený pás zelených tašek, římsa a sedlo se skleněnými poli
  const profile: [number, number, Skin][] = [[0.35, Y.cornice, 'wall'], [0.4, Y.parapet, 'trim'], [0.75, Y.parapet, 'tile'], [0.95, 22.3, 'tile'], [1.45, 23, 'tile'], [2.2, Y.tile, 'trim'], [2.2, Y.ledge, 'lead'], [3.1, 24.1, 'glass'], [5.6, Y.ridge, 'lead'], [6, Y.ridge, 'glass'], [8.4, 23.9, 'lead'], [9.3, 23.4, 'wall'], [9.3, Y.court, 'lead']];
  const rough: [number, number, Skin][] = [[0.35, Y.cornice, 'wall'], [0.4, Y.parapet, 'tile'], [2.2, Y.ledge, 'lead'], [5.8, Y.ridge, 'lead'], [9.3, 23.4, 'wall'], [9.3, Y.court, 'lead']];
  for (const path of [[PLAN[3], PLAN[4]], [PLAN[7], PLAN[8], PLAN[9]]]) {
    const c = inset(path, 6), q = c[Math.floor(c.length / 2)], from: P3 = path.length > 2 ? [q[0], 19, q[1]] : [(c[0][0] + c[1][0]) / 2, 19, (c[0][1] + c[1][1]) / 2];
    const run = (rows: [number, number, Skin][], lod: number): void => {
      const L = rows.map(([d]) => inset(path, d));
      for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < path.length; j++) { const a = L[i][j], b = L[i][j + 1], e = L[i + 1][j + 1], f = L[i + 1][j]; add(j === 1 && (rows[i][2] === 'tile' || rows[i][2] === 'glass') ? 'lead' : rows[i][2], lod, [[a[0], rows[i][1], a[1]], [b[0], rows[i][1], b[1]], [e[0], rows[i + 1][1], e[1]], [f[0], rows[i + 1][1], f[1]]], from); }
      for (const j of [0, path.length - 1]) { const e = rows.map((r, i): P3 => [L[i][j][0], r[1], L[i][j][1]]); add('wall', lod, e, from); }
    };
    run(profile, 1); run(rough, 2);
  }
  // Plechové boky štítů a pět malých vikýřů mezi nimi.
  {
    const s = SIDES[8], { u, v } = frame(s.a, s.b);
    const point = (t: number, y: number, d: number): P3 => [s.a[0] + t*u - d*v, y, s.a[1] + t*v + d*u];
    const casing = (edge: XZ[], front: number, back: number, from: P3): void => {
      for (let i = 1; i < edge.length; i++) {
        const [x, y] = edge[i - 1], [a, b] = edge[i];
        add('lead', 1, [point(x, y, front), point(a, b, front), point(a, b, back), point(x, y, back)], from);
      }
    };
    for (const t of streetPlan(s).gables) {
      const arc = Array.from({ length: 13 }, (_, i): XZ => [t + 2.2 * Math.cos(i * Math.PI / 12), Y.court + 2 + 2.2 * Math.sin(i * Math.PI / 12)]);
      const edge: XZ[] = [[t + 2.2, Y.court], ...arc, [t - 2.2, Y.court]];
      casing(edge, -0.08, 1.6, point(t, 22, 0));
      add('lead', 1, edge.map(([x, y]) => point(x, y, 1.6)), point(t, 22, 0));
    }
    for (const t of streetPlan(s).dormers) {
      const from = point(t, 22, 1);
      const edge: XZ[] = [[t + 0.58, 21.5], [t + 0.58, 22.94], [t, 23.28], [t - 0.58, 22.94], [t - 0.58, 21.5]];
      add('trim', 1, edge.map(([x, y]) => point(x, y, 0.28)), from);
      add('glass', 1, [point(t - 0.37, 21.6, 0.26), point(t + 0.37, 21.6, 0.26), point(t + 0.37, 22.83, 0.26), point(t - 0.37, 22.83, 0.26)], from);
      casing(edge, 0.28, 1.95, from);
    }
  }
  // severní křídlo: střední část o patro vyšší, okraje nízké
  { const { u, v } = frame(PLAN[0], PLAN[1]), P = (s: number, d: number, y: number): P3 => [PLAN[0][0] + s * u - d * v, y, PLAN[0][1] + s * v + d * u], a = 17.8, b = 54.4, from: P3 = P((a + b) / 2, 5, 20), rows: [number, number, Skin][] = [[0, Y.plain, 'wall'], [0, Y.north, 'lead'], [1.5, 26.6, 'lead'], [3.6, 27.6, 'lead'], [8.4, 26.5, 'wall'], [8.4, Y.court, 'lead']];
    for (let i = 0; i + 1 < rows.length; i++) add(rows[i][2], 3, [P(a, rows[i][0], rows[i][1]), P(b, rows[i][0], rows[i][1]), P(b, rows[i + 1][0], rows[i + 1][1]), P(a, rows[i + 1][0], rows[i + 1][1])], from);
    for (const s of [a, b]) add('wall', 3, rows.map(([d, y]) => P(s, d, y)), from); }
  // Nad balkonem do Celetné je oblý štít mezi dvěma pásy glazované krytiny.
  // Plechová mansarda pokračuje za pavilonem, zadní sklon a hřeben jsou společné.
  {
    const { u, v, len } = frame(PLAN[9], PLAN[10]), centre = CELETNA.len / 2;
    const P = (t: number, d: number, y: number): P3 => [PLAN[9][0] + t*u - d*v, y, PLAN[9][1] + t*v + d*u];
    const from = P(centre, 3.6, 20);
    const metal: XZ[] = [[0, 22], [2.4, 25.2], [3.6, 27.5]];
    const round: XZ[] = [[0, 22], [0.08, 23.8], [0.28, 24.9], [0.72, 25.9], [1.4, 26.7], [2.35, 27.25], [3.6, 27.5]];
    const strip = (a: number, b: number, rows: XZ[], skin: Skin): void => {
      for (let i = 1; i < rows.length; i++) {
        const [d, y] = rows[i - 1], [e, h] = rows[i];
        add(skin, 3, [P(a,d,y), P(b,d,y), P(b,e,h), P(a,e,h)], from);
      }
    };
    strip(0, len, [[0, Y.court], [0, 22]], 'wall');
    strip(0, frontage, round, 'tile');
    strip(frontage, len, metal, 'lead');
    strip(0, len, [[3.6, 27.5], [6.2, 26.7]], 'lead');
    strip(0, len, [[6.2, 26.7], [6.2, Y.court]], 'wall');
    add('trim', 3, [...round, metal[1]].map(([d,y]) => P(frontage,d,y)), from);
    for (const t of [0, len]) {
      const end: XZ[] = [[0, Y.court], ...(t ? metal : round), [6.2, 26.7], [6.2, Y.court]];
      add('wall', 3, end.map(([d,y]) => P(t,d,y)), from);
    }

    // Souřadnice obrysu jsou vzdálenost podél průčelí a výška nad chodníkem.
    const arch = (radius: number, sill: number, spring: number): XZ[] => [
      [centre + radius, sill],
      ...Array.from({ length: 17 }, (_, i): XZ => [centre + radius * Math.cos(i*Math.PI/16), spring + radius * Math.sin(i*Math.PI/16)]),
      [centre - radius, sill],
    ];
    const edge = arch(2.42, Y.court, 25.65);
    add('trim', 3, edge.map(([t,y]) => P(t,-0.18,y)), from);
    for (let i = 1; i < edge.length; i++) {
      const [a,y] = edge[i-1], [b,h] = edge[i];
      add('wall', 3, [P(a,-0.18,y), P(b,-0.18,h), P(b,1.3,h), P(a,1.3,y)], P(centre,0,24));
    }
    add('lead', 3, edge.map(([t,y]) => P(t,1.3,y)), P(centre,0,24));
    add('wall', 1, arch(2.18, 21.6, 25.65).map(([t,y]) => P(t,-0.21,y)), from);
    add('glass', 1, arch(1.48, 22.35, 24.5).map(([t,y]) => P(t,-0.26,y)), from);
    for (const x of [centre - 0.53, centre + 0.53]) {
      add('trim', 1, [P(x-0.1,-0.32,22.35), P(x+0.1,-0.32,22.35), P(x+0.1,-0.32,25.95), P(x-0.1,-0.32,25.95)], from);
    }
  }
  for (const p of [[[-20.4, -1.7], [-1.1, 26.5], [1.9, 24.2], [-4.3, 16.1], [-1.8, 14], [0.5, 9.8], [-12.8, 4.7]], [[-13.7, -20.5], [16.3, -28], [17.2, -24], [10.7, -22.5], [11.2, -20], [10, -14.3], [-3.2, -19.8]]] as XZ[][]) { walls(p, Y.court, 26.2, 1); cap(p, 26.2, 1); }
  // Smetanova síň: provaziště, hlavní loď se skleněným štítem a větrací nástavba
  { const s: XZ[] = [[-24.5, -23.3], [-30.7, -7.3], [-22.6, -4.3], [-16.3, -20.3]], r: P3[] = [[-27.7, 32.9, -15], [-20, 32.9, -12.2]], q = (i: number, y = 29.1): P3 => [s[i][0], y, s[i][1]], from: P3 = [-23.8, 25, -13.6];
    walls(s, Y.court, 29.1, 3); add('lead', 3, [q(1), q(2), r[1], r[0]], from); add('lead', 3, [q(3), q(0), r[0], r[1]], from); add('wall', 3, [q(0), q(1), r[0]], from); add('wall', 3, [q(2), q(3), r[1]], from); }
  { const h: XZ[] = [[-23.2, -2.7], [9.2, 9.8], [16.3, -8.9], [9, -11.1], [8.7, -14.9], [-3.2, -19.8], [-15.9, -20.1]], b: XZ[] = [[-13.5, -5.8], [5.1, 1.4], [7.3, -4.3], [-11.1, -11.5]], H = (i: number): P3 => [h[i][0], 28.2, h[i][1]], B = (i: number, y = 31.4): P3 => [b[i][0], y, b[i][1]], from: P3 = [-3, 22, -5], r: P3[] = [[-10.2, 36.3, -8.6], [4.4, 36.3, -2.9]];
    walls(h, Y.court, 28.2, 3); add('lead', 3, [H(0), H(1), B(1), B(0)], from); add('glass', 3, [H(1), H(2), B(2), B(1)], from); add('lead', 3, [H(2), H(3), B(2)], from); add('lead', 3, [H(3), H(4), B(2)], from); add('lead', 3, [H(4), H(5), B(3), B(2)], from); add('lead', 3, [H(5), H(6), B(3)], from); add('lead', 3, [H(6), H(0), B(0), B(3)], from);
    walls(b, 31.4, 34.8, 3); add('lead', 3, [B(0, 34.8), B(1, 34.8), r[1], r[0]], from); add('lead', 3, [B(2, 34.8), B(3, 34.8), r[0], r[1]], from); add('lead', 3, [B(1, 34.8), B(2, 34.8), r[1]], from); add('lead', 3, [B(3, 34.8), B(0, 34.8), r[0]], from); }
  // zasklené střechy foyerů a osmiboká lucerna mezi nimi
  for (const [p, r, y] of [[[[18.6, 12.8], [12.9, 19.8], [6.1, 15.8], [8.6, 9.5], [10.3, 7.1], [19.1, 10.6]], [[11.2, 15], [14.7, 8.9]], 25.5], [[[24.9, -2.7], [25.9, -13.8], [23.6, -15], [18.3, -15.4], [16.3, -8.9], [14.8, -4.9]], [[19.9, -3.8], [21.6, -11.7]], 25.4]] as [XZ[], XZ[], number][]) {
    walls(p, Y.court, 23.1, 1); const [x, z] = mid(p); p.forEach((a, i) => { const b = p[(i + 1) % p.length], c: XZ = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], near = (q: XZ): number => Math.hypot(q[0] - c[0], q[1] - c[1]), t = near(r[0]) < near(r[1]) ? r[0] : r[1]; add('glass', 1, [[a[0], 23.1, a[1]], [b[0], 23.1, b[1]], [t[0], y, t[1]]], [x, 18, z]); });
  }
  { const p = ring(20, 3.2, 3.7, 8); walls(p, Y.court, 25.9, 1); cone(p, 25.9, 27.2, 1); }
  for (const [x, z] of CHIMNEYS) { walls([[x - 1.7, z - 1.7], [x + 1.7, z - 1.7], [x + 1.7, z + 1.7], [x - 1.7, z + 1.7]], 26, 30.3, 1); cap([[x - 1.7, z - 1.7], [x + 1.7, z - 1.7], [x + 1.7, z + 1.7], [x - 1.7, z + 1.7]], 30.3, 1); }
  // větrací lucerny po obvodu a kulaté nároží na severozápadě
  for (const lantern of LANTERNS) for (const [lod,n] of [[1,8],[2,4]]) {
    const [x,z]=lantern, p=ring(x,z,lod>1?2.8:2.65,n), rim=ring(x,z,lod>1?3:2.95,n);
    walls(p,21,29.8,lod);
    cone(rim,29.8,32.6,lod);
  }
  for (const [lod, n] of [[1, 12], [2, 5]]) { const p = ring(TOWER.x, TOWER.z, TOWER.r, n), q = ring(TOWER.x, TOWER.z, 1.6, n); walls(p, -3, 20.9, lod); loft(ring(TOWER.x, TOWER.z, TOWER.r + 0.35, n), 20.9, q, 24.9, lod, 'lead'); cone(q, 24.9, 27.5, lod); }
  // nárožní pavilon: vypouklá střecha ze zelených tašek
  { const p: XZ[] = [[29.6, -39.2], PLAN[2], PLAN[3], [29.6, -30.7]], m = mid(p), q = (d: number): XZ[] => p.map(([x, z]) => [x + Math.sign(m[0] - x) * d, z + Math.sign(m[1] - z) * d]); walls([p[0], p[3], [30.2, -30.7], [30.2, -39.2]], Y.court, Y.pavilion, 3); walls([p[2], p[3], [29.6, -31.2], [41.3, -31.2]], Y.cornice, Y.pavilion, 3);
    const rows: [number, number][] = [[0.3, Y.pavilion], [0.5, 25], [1.2, 26.5], [2.3, 27.6], [3.6, 28.2]];
    for (let i = 0; i + 1 < rows.length; i++) loft(q(rows[i][0]), rows[i][1], q(rows[i + 1][0]), rows[i + 1][1], 1, 'tile'); cap(q(3.6), 28.2, 1);
    loft(q(0.3), Y.pavilion, q(2), 27.3, 2, 'tile'); cap(q(2), 27.6, 2); }
  return out;
})();
export const roofs = (lod: number): Poly[] => ROOFS.filter((p) => p.lod === 3 || p.lod === (lod > 1 ? 2 : 1));
