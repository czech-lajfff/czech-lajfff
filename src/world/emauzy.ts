// Klášterní kostel Panny Marie na Slovanech (Emauzy): gotické trojlodí pod jednou sedlovou střechou, +x k závěru.
// Betonové zakončení průčelí z 60. let je chráněné dílo: jen obecný tvar z OSM (valba a dva hladké jehlany).
// Podklady a meze: docs/visuals/emauzy.md.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

type P2 = [number, number]; // x, z v rámci památky
type P3 = [number, number, number]; // x, výška, z

const WALL = '#d3b488', STONE = '#9d866a', EDGE = '#b79f7e', PLINTH = '#8d7a63';
const TILE = '#6d4a40', CONCRETE = '#b5a48e', GLASS = '#4d585c', DARK = '#33302d', LEAD = '#5f6468';
/** výšky nad patou: okap bočních lodí a průčelí, okap chóru, hřeben, vrchol jehlanů a sanktusníku */
export const EMAUZY_HEIGHTS = { aisle: 18, choir: 22.8, ridge: 28, spire: 50, santus: 40 } as const;
const { ridge, spire, santus } = EMAUZY_HEIGHTS;

/** obrys trojlodí s lomenými závěry; západní průčelí na x = W */
export const EMAUZY = { W: -27.9, AXIS: 0.2, N: -12.5, S: 12.6 } as const;
const { W, AXIS, N, S } = EMAUZY, ROOF_W = -19.9;
export const EMAUZY_BODY: P2[] = [[W, N], [20, -12.3], [22.4, -10.2], [22.5, -6.1], [22.5, 6.5], [22.1, 10.4], [19.9, S], [W, S]];
export const EMAUZY_CHOIR: P2[] = [[17, -6.1], [23.4, -6.1], [27.6, -2.6], [28, 2.6], [24.3, 6.5], [17, 6.5]];
const BODY = EMAUZY_BODY, CHOIR = EMAUZY_CHOIR;

const flat = (rings: P2[]) => rings.flat();
const quad = (u0: number, u1: number, y0: number, y1: number): P2[] => [[u0, y0], [u1, y0], [u1, y1], [u0, y1]];

/** plocha v líci stěny: (u, výška), `o` = vysazení ven */
function panel(k: TowerKit, [x, z]: P2, [nx, nz]: P2, o: number, pts: P2[], color: string): void {
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([u, y]) => new THREE.Vector2(u, y))));
  k.add(g.rotateY(Math.atan2(nx, nz)).translate(x + nx * o, 0, z + nz * o), color);
}

/** lomený oblouk: patky v `top − rise`, dva kruhové oblouky */
function pointed(w: number, sill: number, top: number, n: number): P2[] {
  const a = w / 2, rise = w * 0.86, c = (rise ** 2 - a ** 2) / w, r = a + c, turn = Math.acos(c / r);
  const pts: P2[] = [[-a, sill], [a, sill]];
  for (let i = 0; i <= 2 * n; i++) {
    const f = turn * Math.min(i, 2 * n - i) / n;
    pts.push([i <= n ? r * Math.cos(f) - c : c - r * Math.cos(f), top - rise + r * Math.sin(f)]);
  }
  return pts;
}

/** kamenné ostění, sklo, pruty a u širších oken kružba s čtyřlistem */
function lancet(k: TowerKit, at: P2, n: P2, w: number, sill: number, top: number, lights: number): void {
  const arc = k.lod ? 2 : 4;
  if (k.lod === 0) panel(k, at, n, 0.04, pointed(w + 0.55, sill - 0.3, top + 0.35, arc), STONE);
  panel(k, at, n, 0.07, pointed(w, sill, top, arc), GLASS);
  if (k.lod) return;
  const spring = top - w * 0.86;
  for (let i = 1; i < lights; i++) panel(k, at, n, 0.1, quad(-w / 2 + w * i / lights - 0.06, -w / 2 + w * i / lights + 0.06, sill, spring + 0.15), EDGE);
  panel(k, at, n, 0.1, quad(-w / 2, w / 2, spring + 0.1, spring + 0.24), EDGE);
  const ring = new THREE.RingGeometry(w * 0.16, w * 0.22, 8).rotateY(Math.atan2(n[0], n[1]));
  k.add(ring.translate(at[0] + n[0] * 0.1, spring + w * 0.38, at[1] + n[1] * 0.1), EDGE);
}

/** odstupňovaný opěrák se šikmými krycími deskami; `steps` = [výška, vyložení] zdola nahoru */
function buttress(k: TowerKit, [x, z]: P2, [nx, nz]: P2, w: number, steps: P2[]): void {
  const side: P2[] = [[-0.25, -k.under]];
  const used = k.lod === 0 ? steps : [[steps[steps.length - 1][0], steps[0][1]] as P2];
  used.forEach(([y, r], i) => { side.push([r, i ? used[i - 1][0] : -k.under], [r, y - 0.9]); });
  side.push([0, used[used.length - 1][0]], [-0.25, used[used.length - 1][0]]);
  if (k.lod === 2) {
    // z dálky jediný klín: šikmý líc a dva boky
    const [r, h, a] = [steps[0][1], steps[steps.length - 1][0], w / 2], P = (u: number, y: number, v: number) => [x + u * nx - v * nz, y, z + u * nz + v * nx];
    const p = [P(r, -k.under, a), P(r, -k.under, -a), P(0, h, -a), P(0, h, a), P(0, -k.under, a), P(0, -k.under, -a)];
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3, 0, 3, 4, 1, 5, 2].flatMap((i) => p[i]), 3));
    g.computeVertexNormals(); k.add(g, STONE);
  } else {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(side.map(([u, y]) => new THREE.Vector2(u, y))), { depth: w, bevelEnabled: false });
    k.add(g.translate(0, 0, -w / 2).rotateY(Math.atan2(-nz, nx)).translate(x, 0, z), STONE);
  }
  const r = steps[0][1], foot: P2[] = [[-0.25, -w / 2], [r, -w / 2], [r, w / 2], [-0.25, w / 2]];
  k.walls.push({ p: foot.flatMap(([u, v]) => [x + u * nx - v * nz, z + u * nz + v * nx]), top: steps[steps.length - 1][0] });
}

/** trojúhelníky střechy, líc vždy vzhůru */
function roof(k: TowerKit, faces: P3[][], color: string): void {
  const pos: number[] = [];
  for (const f of faces) for (let i = 1; i < f.length - 1; i++) {
    const [a, b, c] = [f[0], f[i], f[i + 1]];
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    pos.push(...a, ...(up > 0 ? b : c), ...(up > 0 ? c : b));
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  k.add(g, color);
}

/** plochy střech: prejzy lodí a závěru, obecná valba průčelí a dva hladké jehlany */
export function emauzyRoofs(): { tile: P3[][]; hood: P3[][]; blades: { foot: P2[]; c: P2 }[] } {
  const n = N - 0.35, s = S + 0.35, e = ROOF_W, end = 24.4;
  const zn = -6.35, zs = 6.75; // okap chóru leží v rovině střechy bočních lodí
  // přesah pokračuje ve sklonu střechy pod korunu zdi, aby mezi nimi nezůstala škvíra
  const aisle = EMAUZY_HEIGHTS.aisle - 0.3, choir = EMAUZY_HEIGHTS.choir - 0.3;
  const tile: P3[][] = [
    [[e, aisle, n], [20, aisle, n], [21.4, choir, zn], [e, choir, zn]],
    [[20, aisle, n], [22.75, aisle, -10.3], [21.4, choir, zn]], [[22.75, aisle, -10.3], [22.8, aisle, zn], [21.4, choir, zn]],
    [[e, aisle, s], [19.9, aisle, s], [21.4, choir, zs], [e, choir, zs]],
    [[19.9, aisle, s], [22.45, aisle, 10.5], [21.4, choir, zs]], [[22.45, aisle, 10.5], [22.8, aisle, zs], [21.4, choir, zs]],
    [[e, choir, zn], [23.5, choir, zn], [end, ridge, AXIS], [e, ridge, AXIS]],
    [[e, choir, zs], [24.4, choir, zs], [end, ridge, AXIS], [e, ridge, AXIS]],
    [[23.5, choir, zn], [27.9, choir, -2.7], [end, ridge, AXIS]], [[27.9, choir, -2.7], [28.3, choir, 2.7], [end, ridge, AXIS]],
    [[28.3, choir, 2.7], [24.4, choir, zs], [end, ridge, AXIS]],
  ];
  // obecné zakončení průčelí: hladká valba nad celou šířkou a dva jehlany na půdorysech z OSM
  const w = W - 0.3, tip = -22;
  const hood: P3[][] = [
    [[w, aisle, n], [e, aisle, n], [e, ridge, AXIS], [tip, ridge, AXIS]], [[w, aisle, s], [e, aisle, s], [e, ridge, AXIS], [tip, ridge, AXIS]],
    [[w, aisle, n], [tip, ridge, AXIS], [w, aisle, s]],
  ];
  const plans: P2[][] = [[[-23.87, -3.55], [-23.95, -1.24], [-20.16, 5.86], [-20.15, 3.24]], [[-24.05, 0.46], [-24.11, 2.67], [-19.9, -3.98], [-19.77, -6.68]]];
  const blades = plans.map((b) => {
    const cx = b.reduce((a, p) => a + p[0], 0) / 4, cz = b.reduce((a, p) => a + p[1], 0) / 4;
    return { c: [cx, cz] as P2, foot: b.slice().sort((p, q) => Math.atan2(p[1] - cz, p[0] - cx) - Math.atan2(q[1] - cz, q[0] - cx)) };
  });
  return { tile, hood, blades };
}

function roofs(k: TowerKit): void {
  const { tile, hood, blades } = emauzyRoofs();
  roof(k, tile, TILE);
  roof(k, hood, CONCRETE);
  for (const { c: [cx, cz], foot } of blades) {
    roof(k, foot.map((p, i): P3[] => { const q = foot[(i + 1) % 4]; return [[p[0], 20, p[1]], [q[0], 20, q[1]], [cx, spire, cz]]; }), CONCRETE);
  }
}

function westFront(k: TowerKit): void {
  const n: P2 = [-1, 0], at = (z: number): P2 => [W, z];
  for (const [z, w] of [[-5.7, 1.6], [5.5, 1.6]]) buttress(k, at(z), n, w, [[7.4, 2.05], [12.2, 1.55], [15.6, 1.15]]);
  // nárožní dvojice opěráků na severu, na jihu jen k západu (navazuje klášter)
  buttress(k, at(N + 0.5), n, 1.7, [[7.4, 2.05], [12.2, 1.55], [15.6, 1.15]]);
  buttress(k, at(S - 0.6), n, 1.4, [[7.4, 2.05], [12.2, 1.55], [15.6, 1.15]]);
  if (k.lod === 2) return;
  lancet(k, at(0.1), n, 3.3, 6.9, 13.6, 4);
  for (const z of [-9, 9.1]) lancet(k, at(z), n, 2.1, 6.9, 13, 3);
  // Portál: štítek s křížem, lomené ostění, dveře a zlatavé pole nad nimi.
  panel(k, at(0.1), n, 0.32, [[-1.95, 0], [1.95, 0], [1.95, 3.9], [0, 5.6], [-1.95, 3.9]], EDGE);
  panel(k, at(0.1), n, 0.36, pointed(2.7, 0, 4.4, 3), STONE);
  panel(k, at(0.1), n, 0.4, quad(-0.85, 0.85, 0, 2.6), DARK);
  if (k.lod) return;
  panel(k, at(0.1), n, 0.4, pointed(1.9, 2.75, 4, 3), '#a98a4a');
  k.box(W - 0.1, 0.1, 0.4, 3.9, 0, 3.86, EDGE);
  k.box(W - 0.2, 0.1, 0.16, 0.16, 5.5, 6.5, EDGE); k.box(W - 0.2, 0.1, 0.16, 0.7, 6, 6.16, EDGE);
  for (let i = 0; i < 3; i++) k.box(W - 0.5 - i * 0.17, 0.1, 1, 5.4 - i * 0.2, -k.under, 0.45 - i * 0.15, PLINTH);
  for (const [a, b] of [[N + 1.6, -6.5], [-4.9, 4.7], [6.3, S - 1.4]]) k.box(W - 0.08, (a + b) / 2, 0.24, b - a, 6.35, 6.6, STONE);
}

/** okna, opěráky, kordon a podokenní římsa lomeného závěru */
function apse(k: TowerKit): void {
  const ring = CHOIR.slice(1, 5);
  ring.forEach((p, i) => {
    const prev = i ? ring[i - 1] : CHOIR[0], next = i < 3 ? ring[i + 1] : CHOIR[5];
    const norm = (a: P2, b: P2): P2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
    const a = norm(prev, p), b = norm(p, next), l = Math.hypot(a[0] + b[0], a[1] + b[1]);
    buttress(k, p, [(a[0] + b[0]) / l, (a[1] + b[1]) / l], 1.15, [[10.6, 1.7], [15.6, 1.35], [21.6, 0.85]]);
    if (i === 3 || k.lod === 2) return;
    const mid: P2 = [(p[0] + next[0]) / 2, (p[1] + next[1]) / 2], len = Math.hypot(next[0] - p[0], next[1] - p[1]);
    lancet(k, mid, b, 2.3, 3.8, 15.4, 3);
    for (const u of [-0.7, 0.7]) panel(k, [mid[0] - b[1] * u, mid[1] + b[0] * u], b, 0.05, pointed(0.8, 18.2, 21, k.lod ? 1 : 2), DARK);
    if (k.lod === 0) panel(k, mid, b, 0.09, quad(-len / 2, len / 2, 16.6, 16.85), STONE);
  });
}

export function emauzy(k: TowerKit): void {
  const { aisle, choir } = EMAUZY_HEIGHTS;
  k.poly(flat(BODY), -k.under, aisle - 0.1, WALL); k.wall(flat(BODY), aisle);
  k.poly(flat(CHOIR), -k.under, choir - 0.25, WALL); k.wall(flat(CHOIR), choir);
  roofs(k);
  westFront(k);
  apse(k);
  // severní boční loď: pravidelná pole mezi opěráky, závěr lodi se dvěma okny
  const bays = [-20.1, -12.8, -5.5, 1.8, 9.1, 16.4];
  buttress(k, [W + 1.2, N], [0, -1], 1.9, [[7.4, 2.2], [12.2, 1.55], [15.6, 1.15]]);
  bays.forEach((x, i) => {
    buttress(k, [x, N], [0, -1], i ? 1.3 : 1.95, [[8.6, i ? 1.7 : 2.1], [15.6, 1.1]]);
    if (k.lod < 2) lancet(k, [i ? x - 3.65 : -23.4, N], [0, -1], 2, 4.4, 14.6, 3);
  });
  if (k.lod < 2) {
    lancet(k, [21.2, -11.25], [0.659, -0.752], 1.5, 4.4, 14.6, 2);
    lancet(k, [22.45, -8.15], [1, 0.02], 1.5, 4.4, 14.6, 2);
    lancet(k, [22.3, 8.45], [1, 0.1], 1.5, 4.4, 14.6, 2);
  }
  buttress(k, [22.4, -10.2], [0.86, -0.51], 1.1, [[8.6, 1.5], [15.6, 1]]);
  // sanktusník: osmiboký kamenný hranol s okénky, štítky a jehlan
  const [sx, sz] = [17.15, 0.35];
  k.prism(sx, sz, 1.0, 8, ridge - 1.6, 34, '#c9bca4');
  k.spire(sx, sz, 1.15, 8, 34, santus, LEAD);
  if (k.lod) return;
  for (let i = 0; i < 4; i++) { const f = i * Math.PI / 2; panel(k, [sx, sz], [Math.sin(f), Math.cos(f)], 0.95, pointed(0.42, 29.6, 33.4, 1), DARK); }
  k.box((W + 18) / 2, N, 18 - W, 0.3, -k.under, 1.1, PLINTH);
  k.box((W + 18) / 2, N, 18 - W, 0.36, aisle - 0.8, aisle - 0.25, EDGE);
  k.box(W, (N + S) / 2, 0.36, S - N, aisle - 0.8, aisle - 0.25, EDGE);
}
