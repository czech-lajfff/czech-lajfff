// Procedurální karoserie aut z tabulky CarSpec (C4b): příčné řezy a boční profily (spodek se zkosenou
// kapotou, prosklená nástavba se šikmým čelním sklem), okna, světla, mřížka a podběhy jako tenké plochy těsně nad
// povrchem, zrcátka, kola s disky. Obecné tvary bez masek a znaků značek; IZS jen barevností a pruhy, bez nápisů,
// státních znaků a šachovnice. Čistá logika bez DOM, testy v tests/unit/carBodies.test.ts.
//
// Úrovně detailu: LOD0 (do 40 m, ≤ 600 trojúhelníků) a LOD1 (dál a z letadla, ≤ 150 trojúhelníků).
// Po oddělení skel má kabina hasičů, sanitky a svozu v LOD1 nejvýš 175 trojúhelníků (rám kolem oken).
import { playerBeacon } from './beacons';
import * as THREE from 'three';
import { ColorGeo } from './colorGeo';
import { ROUND_WHEEL, roundWheelGeo } from './roundWheel';
import { TAXI_COLOR, type CarSpec } from './carSpecs';

type ZY = readonly [number, number];
type P3 = readonly [number, number, number];

const GLASS = '#1c2733', TRIM = '#1f2124', TYRE = '#151515', RIM = '#b4b9bf', HEAD = '#e6eaee', TAIL = '#7c1010', PLATE = '#e9e9e3';
const BURNT_HEAD = '#292725', BURNT_TAIL = '#301c19';
const LIGHTBAR = '#264fb2', LADDER = '#b8bcc0', SHUTTER = '#a3a8ad', SLAT = '#7c8288';
/** spáry mezi lamelami rolety hasičského vozu */
const SLATS = 6;
/** odsazení ploch (okna, světla, pruhy) od povrchu karoserie, aby se nepraly v hloubce */
const EPS = 0.008;

/** barevnost IZS: obecná česká (sanitka žlutá s červenooranžovým pruhem, hasiči červení s bílým, policie stříbrná s modrým a žlutozeleným) */
export const EMERGENCY_LIVERY = {
  ambulance: { body: '#e6dc1e', stripe: '#df442a' },
  fire: { body: '#c4161c', stripe: '#f0f0ec' },
  police: { body: '#c0c6cb', stripe: '#1f4aa8', stripe2: '#c6dc1e' },
  responseVan: { body: '#c0c6cb', stripe: '#1f4aa8', stripe2: '#c6dc1e' },
} as const;
/** anonymní oranžová komunální nástavba bez názvu provozovatele nebo výrobce */
export const WASTE_LIVERY = { body: '#dc842f', roof: '#e79439', dark: '#30373a', rear: '#2d6b42', stripe: '#eee9d5', amber: '#e5a321' } as const;
/** lak taxi a jeho střešní tabule */
const TAXI_SIGN = '#ffe680';

/** trojúhelníky s orientací ven (normála od `inside`, resp. ve směru `dir`) */
class Tris {
  readonly pos: number[] = [];
  tri(a: P3, b: P3, c: P3, out: P3): this {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * out[0] + ny * out[1] + nz * out[2] < 0) this.pos.push(...a, ...c, ...b);
    else this.pos.push(...a, ...b, ...c);
    return this;
  }
  /** konvexní mnohoúhelník (vějíř) s normálou ve směru `dir` */
  poly(pts: readonly P3[], dir: P3): this {
    for (let i = 1; i < pts.length - 1; i++) this.tri(pts[0], pts[i], pts[i + 1], dir);
    return this;
  }
  /** přidá do stavebnice s ostrými hranami (neindexovaně, normály ploch) */
  into(g: ColorGeo, color: string, glass = false): void {
    if (!this.pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.computeVertexNormals();
    g.add(geo, color);
    // Znaménko červené odliší sklo i od přesně stejně barevného laku.
    if (glass) {
      const col = geo.getAttribute('color');
      for (let i = 0; i < col.count; i++) col.setX(i, -col.getX(i));
    }
  }
}

/**
 * Konvexní hranol z bočního profilu (z, y) vytažený napříč: poloviční šířka lineárně podle výšky
 * (hw0 ve výšce y0, hw1 ve výšce y1). n bodů = 2(n − 2) + 2n trojúhelníků.
 */
function profileSolid(g: ColorGeo, prof: readonly ZY[], y0: number, hw0: number, y1: number, hw1: number, color: string, skipEdge = -1): void {
  const pts = dedupe(prof);
  const n = pts.length;
  const hw = (y: number) => hw0 + (hw1 - hw0) * (y - y0) / ((y1 - y0) || 1);
  let cy = 0, cz = 0;
  for (const [z, y] of pts) { cy += y / n; cz += z / n; }
  const t = new Tris();
  const Lp = pts.map(([z, y]) => [hw(y), y, z] as P3), Rp = pts.map(([z, y]) => [-hw(y), y, z] as P3);
  t.poly(Lp, [1, 0, 0]);
  t.poly(Rp, [-1, 0, 0]);
  for (let i = 0; i < n; i++) {
    if (i === skipEdge) continue; // skrytá stěna (dno nástavby na spodku)
    const j = (i + 1) % n;
    const out: P3 = [0, (pts[i][1] + pts[j][1]) / 2 - cy, (pts[i][0] + pts[j][0]) / 2 - cz];
    t.tri(Lp[i], Lp[j], Rp[j], out).tri(Lp[i], Rp[j], Rp[i], out);
  }
  t.into(g, color);
}

/** Příčné řezy od nárazníku po záď: užší patka, vypouklé boky a rameno přecházející do kapoty. */
function lowerShell(g: ColorGeo, spec: CarSpec, color: string): void {
  const s = spec.shape, h = spec.length / 2, w = spec.width / 2;
  const cuts = [
    [-h, s.tail, w - 0.065], [-h + 0.22, s.belt, w],
    [h - s.hood, s.belt, w], [h - 0.24, s.hoodFront, w], [h, s.nose, w - 0.095],
  ];
  const rings = cuts.map(([z, top, hw], i): P3[] => {
    const bottom = s.sill + (i === 0 || i === cuts.length - 1 ? 0.11 : 0);
    return [[-hw + 0.06, bottom, z], [hw - 0.06, bottom, z],
      [hw, bottom + 0.1, z], [hw, top - 0.06, z], [hw - 0.065, top, z],
      [-hw + 0.065, top, z], [-hw, top - 0.06, z], [-hw, bottom + 0.1, z]];
  });
  const t = new Tris();
  t.poly(rings[0], [0, 0, -1]); t.poly(rings[rings.length - 1], [0, 0, 1]);
  // Pořadí hran řezu: dno, pravý práh/bok/rameno, kapota, levé rameno/bok/práh.
  const dirs: P3[] = [[0,-1,0],[1,-1,0],[1,0,0],[1,1,0],[0,1,0],[-1,1,0],[-1,0,0],[-1,-1,0]];
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < dirs.length; k++) {
    // Plochá stěna mezi kapotou a patou čelního skla je uvnitř kabiny; interiér ji vyplňuje.
    if (i === 2 && k === 4) continue;
    // Spodek auta z ulice vidět není; místo něj má kabina podlahu, aby okny neprosvítala vozovka.
    if (!k) continue;
    const j = (k + 1) % dirs.length, a = rings[i - 1], b = rings[i];
    t.poly([a[k], a[j], b[j], b[k]], dirs[k]);
  }
  // víko kufru od zádi k patě zadního okna
  const lid = -h + s.rearBase, tail = -h + 0.22, x = w - 0.065;
  if (lid > tail + 0.05) t.poly([[-x, s.belt, tail], [x, s.belt, tail], [x, s.belt, lid], [-x, s.belt, lid]], [0, 1, 0]);
  t.into(g, color);
  const floor = s.sill + 0.03, f = w - 0.05;
  const under = floor - 0.02, nose = h - 0.12;
  // Do mapy stínů jdou jen plochy odvrácené od slunce, bez plochy dolů by měl stín auta uprostřed díru.
  new Tris().poly([[-f, floor, tail], [f, floor, tail], [f, floor, h - s.hood], [-f, floor, h - s.hood]], [0, 1, 0])
    .poly([[-f, under, tail], [f, under, tail], [f, under, nose], [-f, under, nose]], [0, -1, 0]).into(g, TRIM);
}

/** Lem blatníku: dovnitř ke kolu se stáčí přes tmavou vložku podběhu. */
function fender(g: ColorGeo, z: number, r: number, hw: number, color: string): void {
  const t = new Tris();
  for (const side of [-1, 1]) {
    const point = (angle: number, radius: number, offset: number): P3 =>
      [side * (hw + offset), r + radius * Math.sin(angle), z + radius * Math.cos(angle)];
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 6, b = (i + 1) * Math.PI / 6;
      t.poly([point(a, r + 0.025, 0.033), point(b, r + 0.025, 0.033),
        point(b, r + 0.09, 0), point(a, r + 0.09, 0)], [side, 0, 0]);
    }
  }
  t.into(g, color);
}

function dedupe(p: readonly ZY[]): ZY[] {
  const out: ZY[] = [];
  for (const q of p) {
    const l = out[out.length - 1];
    if (!l || Math.abs(l[0] - q[0]) > 1e-4 || Math.abs(l[1] - q[1]) > 1e-4) out.push(q);
  }
  if (out.length > 1 && Math.abs(out[0][0] - out[out.length - 1][0]) < 1e-4 && Math.abs(out[0][1] - out[out.length - 1][1]) < 1e-4) out.pop();
  return out;
}

/** plocha na boku (x = ±hw(y) + EPS) z obrysu (z, y), na obou stranách */
function sidePoly(t: Tris, pts: readonly ZY[], hw: (y: number) => number, eps = EPS): void {
  for (const s of [-1, 1]) t.poly(pts.map(([z, y]) => [s * (hw(y) + eps), y, z] as P3), [s, 0, 0]);
}

/** obdélník na obou bocích (z0–z1, y0–y1) */
const zyRect = (t: Tris, z0: number, z1: number, y0: number, y1: number, hw: number, eps: number): void => sidePoly(t, [[z0, y0], [z1, y0], [z1, y1], [z0, y1]], () => hw, eps);

/** obdélník na svislém čele (s = 1) nebo zádi (s = −1) v rovině z = s·(half + EPS) */
function endRect(t: Tris, s: number, half: number, x0: number, x1: number, y0: number, y1: number, eps = EPS): void {
  const z = s * (half + eps);
  t.poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, s]);
}

/** dvojice obdélníků souměrných podle osy na čele / zádi (světla) */
function endPair(t: Tris, s: number, half: number, cx: number, w: number, y0: number, y1: number): void {
  for (const k of [-1, 1]) endRect(t, s, half, k * cx - w / 2, k * cx + w / 2, y0, y1);
}

/**
 * Plocha na šikmé stěně mezi body profilu A a B (čelní a zadní sklo): úsek t0..t1 podél A→B, zúžená o `margin`
 * od boků (hw podle výšky), odsazená po normále stěny ven (od bodu `center` profilu).
 */
function slopeQuad(t: Tris, A: ZY, B: ZY, t0: number, t1: number, hw: (y: number) => number, margin: number, center: ZY, xs: readonly [number, number] = [-1, 1]): void {
  const dz = B[0] - A[0], dy = B[1] - A[1], len = Math.hypot(dz, dy) || 1;
  let nz = dy / len, ny = -dz / len;
  const mz = (A[0] + B[0]) / 2 - center[0], my = (A[1] + B[1]) / 2 - center[1];
  if (nz * mz + ny * my < 0) { nz = -nz; ny = -ny; }
  const at = (u: number, sx: number): P3 => {
    const z = A[0] + dz * u, y = A[1] + dy * u;
    const x = sx * (hw(y) - margin);
    return [x, y + ny * EPS, z + nz * EPS];
  };
  // xs = rozsah napříč v jednotkách (−1 levý okraj, 1 pravý); u dvoukřídlých zadních dveří dvě poloviny
  t.poly([at(t0, xs[0]), at(t0, xs[1]), at(t1, xs[1]), at(t1, xs[0])], [0, ny, nz]);
}

/** podběh kola (tmavý šestiúhelník kolem horní poloviny kola) na boku spodku karoserie */
function arch(t: Tris, z: number, r: number, sill: number, hw: number): void {
  const a = r + 0.07, top = 2 * r + 0.05;
  sidePoly(t, [[z - a, sill], [z + a, sill], [z + a, r + 0.12], [z + a * 0.55, top], [z - a * 0.55, top], [z - a, r + 0.12]], () => hw);
}

/** kolo: pneumatika (válec, osa x), u LOD0 disk s pěti otvory na vnější straně s = ±1; střed v počátku */
export function wheelGeo(r: number, w: number, side: number, lod: number, wheelSegments = 12): ColorGeo {
  const g = new ColorGeo();
  // thetaStart π/2: jeden vrchol pneumatiky míří dolů, kolo stojí na vozovce i s málo stěnami
  const segments = lod ? Math.max(4, Math.min(5, Math.floor(wheelSegments / 2))) : wheelSegments;
  const tyre = new THREE.CylinderGeometry(r, r, w, segments, 1, false, Math.PI / 2);
  tyre.deleteAttribute('uv');
  tyre.rotateZ(-Math.PI / 2);
  g.add(tyre, TYRE);
  if (!lod) {
    const disc = new THREE.CircleGeometry(r * 0.64, wheelSegments);
    disc.deleteAttribute('uv');
    disc.rotateY((side * Math.PI) / 2);
    disc.translate(side * (w / 2 + 0.004), 0, 0);
    g.add(disc, RIM);
    const holes = new Tris();
    const at = (a: number, radius: number): P3 =>
      [side * (w / 2 + 0.006), radius * Math.cos(a), radius * Math.sin(a)];
    for (let i = 0; i < 5; i++) {
      const a = i * 2 * Math.PI / 5;
      holes.tri(at(a, r * 0.25), at(a - 0.29, r * 0.51), at(a + 0.29, r * 0.51), [side, 0, 0]);
    }
    holes.into(g, TRIM);
  }
  return g;
}

/** Polohy kol (x, z): přední pár jako první, pak oba boky každé zadní nápravy v pořadí `axleZ`, `extraAxleZ`. */
export function wheelSpots(spec: CarSpec): [number, number][] {
  const rearAxles = [-spec.axleZ, ...(spec.extraAxleZ === undefined ? [] : [spec.extraAxleZ])];
  return [[spec.track, spec.axleZ], [-spec.track, spec.axleZ],
    ...rearAxles.flatMap(z => [[spec.track, z], [-spec.track, z]] as [number, number][])];
}

/**
 * Geometrie karoserie (position, normal, color). `paint` = barva laku (u provozu PAINT_KEY pro masku aPaint),
 * taxi a IZS mají barevnost pevnou. `wheels`: kola jako součást geometrie (dávka aut, zaparkovaná auta);
 * hráčovo auto má kola zvlášť (otáčení a natočení). `wheelLod` 0 při `lod` 1: hrubá karoserie s koly o 12 dílech a diskem.
 * `shaped` (#1778): u osobních aut a dodávky v LOD0 navíc spodní lišty nárazníků, prahy a kliky.
 */
export function carBodyGeometry(spec: CarSpec, lod: 0 | 1, paint: string, wheels = true, condition: CarCondition = 'intact', wheelLod = lod, open = false, shaped = false): THREE.BufferGeometry {
  const g = new ColorGeo();
  const color = spec.body === 'taxi' ? TAXI_COLOR : spec.body in EMERGENCY_LIVERY ? EMERGENCY_LIVERY[spec.body as keyof typeof EMERGENCY_LIVERY].body
    : spec.body === 'wasteTruck' ? WASTE_LIVERY.body : paint;
  if (spec.body === 'fire') fireBody(g, spec, lod, color, condition, open);
  else if (spec.body === 'wasteTruck') wasteTruckBody(g, spec, lod, color);
  else carBody(g, spec, lod, color, condition, shaped);
  const geometry = wheels ? appendBatchWheels(g, wheelLod, spec.wheelRadius,
    wheelSpots(spec).map(([x, z]) => [x, z, spec.wheelWidth]), spec.wheelRadius, spec.wheelSegments) : g.build();
  if (condition === 'burnt') scorchPaint(geometry, new THREE.Color(color));
  markCarLamps(geometry, spec);
  geometry.userData.cutWindows = !lod || cutsWindows(spec.body);
  return geometry;
}

/** Vůz po požáru: lak do sazí, popela a rzi, okna bez skel, plasty, kola, světla i značka od sazí; bez textury či dalších průchodů. */
function scorchPaint(geometry: THREE.BufferGeometry, paint: THREE.Color): void {
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const color = geometry.attributes.color as THREE.BufferAttribute;
  const soot = new THREE.Color('#171716'), ash = new THREE.Color('#514237'), rust = new THREE.Color('#6e3c20'), hollow = new THREE.Color('#0b0a09'), burnt = new THREE.Color();
  for (let i = 0; i < color.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), r = color.getX(i), g = color.getY(i), b = color.getZ(i);
    const patches = Math.sin(x * 4.7 + z * 1.9) * Math.cos(z * 5.3 - y * 2.8);
    if (Math.abs(r - paint.r) < 1e-5 && Math.abs(g - paint.g) < 1e-5 && Math.abs(b - paint.b) < 1e-5) {
      const grain = Math.sin(x * 12.1 - z * 8.7 + y * 5.2), flakes = Math.sin(z * 3.1 + y * 2.2 + 0.8) * Math.cos(x * 3.7 - z * 2.3);
      burnt.copy(soot).lerp(ash, Math.max(0.08, Math.min(0.82, 0.43 + patches * 0.26 + grain * 0.12)))
        .lerp(rust, Math.max(0, Math.min(0.9, 0.45 + flakes * 0.7 + grain * 0.15)));
    } else if (r < 0) burnt.copy(hollow); // sklo popraskalo, okno je díra bez odlesku
    else if (Math.max(r, g, b) > 0.03) burnt.copy(soot).lerp(rust, 0.25 + 0.2 * patches); // disky, značka a lišty
    else continue;
    color.setXYZ(i, burnt.r, burnt.g, burnt.b);
  }
  color.needsUpdate = true;
}

/** Mark just the four lamp lenses so a broken light is darkened in both the detailed and instanced shaders. */
function markCarLamps(geo: THREE.BufferGeometry, spec: CarSpec): void {
  const pos = geo.getAttribute('position'), color = geo.getAttribute('color');
  const lamps = new Float32Array(pos.count);
  const targets = [
    ...spec.lights.head.map((p, i) => ({ p, index: i + 1, front: true })),
    ...spec.lights.tail.map((p, i) => ({ p, index: i + 3, front: false })),
  ];
  for (let i = 0; i < pos.count; i++) {
    const r = color.getX(i), green = color.getY(i), blue = color.getZ(i);
    for (const { p, index, front } of targets) {
      const expectedLens = front ? r > 0.6 && green > 0.55 && blue > 0.55 : r > 0.08 && r < 0.35 && green < 0.08 && blue < 0.08;
      if (expectedLens && Math.abs(pos.getX(i) - p[0]) < 0.22 && Math.abs(pos.getY(i) - p[1]) < 0.22 && Math.abs(pos.getZ(i) - p[2]) < 0.035) {
        lamps[i] = index;
        break;
      }
    }
  }
  geo.setAttribute('aLamp', new THREE.Float32BufferAttribute(lamps, 1));
}

type P2 = readonly [number, number];
/** karoserie s kabinou z velkých ploch i v hrubém modelu: za oknem se vyřízne jen jeho obrys, plné boky, dveře a sloupky zůstanou; zblízka tak platí pro všechna auta */
const cutsWindows = (body: CarSpec['body']) => body === 'ambulance' || body === 'fire' || body === 'wasteTruck' || body === 'van' || body === 'responseVan';

/** konvexní obal bodů v rovině, proti směru hodinových ručiček */
function hull(points: readonly P2[]): P2[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (list: readonly P2[]) => {
    const out: P2[] = [];
    for (const q of list) { while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], q) <= 1e-6) out.pop(); out.push(q); }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}
const area2 = (p: readonly P2[]) => Math.abs(p.reduce((n, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return n + x * v - u * y; }, 0)) / 2;

/** Konvexní plocha `face` bez konvexního okna `pane` jako konvexní díly; `null`, když okno plochu nezakrývá. */
function cutPane(face: readonly P2[], pane: readonly P2[]): P2[][] | null {
  let best: P2[][] | null = null, least = Infinity;
  for (let first = 0; first < pane.length; first++) {
    const parts: P2[][] = [];
    let rest: P2[] = [...face];
    for (let e = 0; e < pane.length && rest.length > 2; e++) {
      const a = pane[(first + e) % pane.length], b = pane[(first + e + 1) % pane.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const side = (q: P2) => ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / len;
      const inner: P2[] = [], outer: P2[] = [];
      rest.forEach((q, i) => {
        const n = rest[(i + 1) % rest.length], d = side(q), f = side(n);
        if (d >= -1e-6) inner.push(q);
        if (d <= 1e-6) outer.push(q);
        if ((d > 1e-6 && f < -1e-6) || (d < -1e-6 && f > 1e-6)) { const t = d / (d - f), c: P2 = [q[0] + (n[0] - q[0]) * t, q[1] + (n[1] - q[1]) * t]; inner.push(c); outer.push(c); }
      });
      if (outer.length > 2 && area2(outer) > 1e-5) parts.push(outer);
      rest = inner;
    }
    if (rest.length < 3 || area2(rest) < 1e-3) return null;
    const cost = parts.reduce((n, q) => n + q.length - 2, 0);
    if (cost < least) { least = cost; best = parts; }
  }
  return best;
}

/** kolik trojúhelníků rozdělí jeden krok */
const SPLIT_STEP = 150;

/** Oddělí okna i plochy karoserie bezprostředně za nimi; zachová všechny atributy včetně aLamp. */
export function splitCarGlass(source: THREE.BufferGeometry): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  const steps = splitCarGlassSteps(source);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
/** Totéž po částech: za běhu hry se výpočet rozloží do snímků. */
export function* splitCarGlassSteps(source: THREE.BufferGeometry): Generator<void, { body: THREE.BufferGeometry; glass: THREE.BufferGeometry }> {
  const index = source.index, color = source.getAttribute('color');
  if (!color) throw new Error('Karoserie nemá barevné vrcholy');
  const keepBehindGlass = source.userData.keepBehindGlass as number[] | undefined;
  const names = Object.keys(source.attributes);
  const out: Record<'body' | 'glass', Record<string, number[]>> = { body: {}, glass: {} };
  for (const kind of ['body', 'glass'] as const) for (const name of names) out[kind][name] = [];
  const windowKinds: Record<'body' | 'glass', number[]> = { body: [], glass: [] };
  const count = index?.count ?? source.getAttribute('position').count;
  const vertexAt = (i: number) => index ? index.getX(i) : i;
  const position = source.getAttribute('position');
  const panes: [number, number, number][] = [];
  for (let i = 0; i < count; i += 3) {
    const ids: [number, number, number] = [vertexAt(i), vertexAt(i + 1), vertexAt(i + 2)];
    if (ids.every(id => color.getX(id) < 0)) panes.push(ids);
  }
  const vAt = (id: number) => [position.getX(id), position.getY(id), position.getZ(id)] as const;
  const normalOf = (a: readonly number[], b: readonly number[], c: readonly number[]) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len] as const;
  };
  const areaOf = (a: readonly number[], b: readonly number[], c: readonly number[]) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  };
  const paneFaces = panes.map(ids => {
    const a = vAt(ids[0]), b = vAt(ids[1]), c = vAt(ids[2]);
    return { a, b, c, normal: normalOf(a, b, c), area: areaOf(a, b, c) };
  });
  const inside = (p: readonly number[], a: readonly number[], b: readonly number[], c: readonly number[]) => {
    const v0 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      v2 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const dot = (x: readonly number[], y: readonly number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    const d00 = dot(v0, v0), d01 = dot(v0, v1), d11 = dot(v1, v1), d20 = dot(v2, v0), d21 = dot(v2, v1);
    const den = d00 * d11 - d01 * d01;
    if (Math.abs(den) < 1e-10) return false;
    const u = (d11 * d20 - d01 * d21) / den, v = (d00 * d21 - d01 * d20) / den;
    return u >= -0.01 && v >= -0.01 && u + v <= 1.01;
  };
  const backsWindow = (ids: readonly number[]) => {
    const a = vAt(ids[0]), b = vAt(ids[1]), c = vAt(ids[2]), n = normalOf(a, b, c);
    const p = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    for (const pane of paneFaces) {
      const alignment = Math.abs(n[0] * pane.normal[0] + n[1] * pane.normal[1] + n[2] * pane.normal[2]);
      // IPR karoserie svozového vozu má členění kabiny a čelní okno s odlišným sklonem.
      if (alignment < 0.85) continue;
      // Malé okno ve velké stěně (záď sanitky) nesmí stěnu odebrat celou.
      if (areaOf(a, b, c) > 10 * pane.area) continue;
      const distance = Math.abs((p[0] - pane.a[0]) * pane.normal[0] + (p[1] - pane.a[1]) * pane.normal[1] + (p[2] - pane.a[2]) * pane.normal[2]);
      if (distance <= 0.18 && inside(p, pane.a, pane.b, pane.c)) return true;
    }
    return false;
  };
  const cut = source.userData.cutWindows ? cutWindows() : null;
  yield;
  for (let i = 0; i < count; i += 3) {
    if (i && i % (3 * SPLIT_STEP) === 0) yield;
    const ids = [vertexAt(i), vertexAt(i + 1), vertexAt(i + 2)];
    const isGlass = ids.every(id => color.getX(id) < 0);
    if (cut?.has(i)) {
      for (const [id, p] of cut.get(i)!) {
        for (const name of names) {
          const a = source.getAttribute(name);
          for (let c = 0; c < a.itemSize; c++) out.body[name].push(name === 'position' ? p[c] : a.getComponent(id, c));
        }
        windowKinds.body.push(0);
      }
      continue;
    }
    if (!isGlass && !ids.some(id => keepBehindGlass?.[id]) && backsWindow(ids)) continue;
    const target = isGlass ? 'glass' : 'body';
    const kind = isGlass ? normalOf(vAt(ids[0]), vAt(ids[1]), vAt(ids[2])) : null;
    // aWindow: 1 = windshield, 2 = rear pane, 4 = left side, 8 = right side. Bits match neighboring lamps.
    const centerZ = isGlass ? (vAt(ids[0])[2] + vAt(ids[1])[2] + vAt(ids[2])[2]) / 3 : 0;
    const windowKind = !kind ? 0 : Math.abs(kind[0]) > 0.65 ? (kind[0] < 0 ? 4 : 8) : centerZ >= 0 ? 1 : 2;
    for (const id of ids) {
      for (const name of names) {
        const a = source.getAttribute(name), dst = out[target][name];
        for (let c = 0; c < a.itemSize; c++) dst.push(a.getComponent(id, c));
      }
      windowKinds[target].push(windowKind);
    }
  }
  /** plochy za okny (podle prvního indexu trojúhelníku) nahrazené rámem kolem okna; vrchol = zdroj atributů a poloha */
  function cutWindows(): Map<number, [number, P3][]> {
    const result = new Map<number, [number, P3][]>(), windows: { normal: readonly number[]; points: P3[] }[] = [];
    // sousední trojúhelníky téže konvexní plochy jdou v geometrii za sebou
    const joined = (a: readonly P3[], b: readonly P3[]) => b.filter(q => a.some(p => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-5)).length > 1;
    const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const { a, b, c, normal } of paneFaces) {
      const last = windows[windows.length - 1];
      if (last && dot(last.normal, normal) > 0.9999 && joined(last.points, [a, b, c])) last.points.push(a, b, c);
      else windows.push({ normal, points: [a, b, c] });
    }
    const axes = (n: readonly number[]) => {
      const u = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [n[2], 0, -n[0]], l = Math.hypot(u[0], u[2]);
      const U = [u[0] / l, 0, u[2] / l];
      return [U, [n[1] * U[2] - n[2] * U[1], n[2] * U[0] - n[0] * U[2], n[0] * U[1] - n[1] * U[0]]];
    };
    for (let i = 0; i < count;) {
      const start = i, ids = [vertexAt(i), vertexAt(i + 1), vertexAt(i + 2)], points: P3[] = ids.map(vAt);
      const normal = normalOf(points[0], points[1], points[2]), [U, V] = axes(normal), flat = (p: readonly number[]): P2 => [dot(p, U), dot(p, V)];
      let area = area2(points.map(flat)), face = hull(points.map(flat));
      i += 3;
      if (ids.some(id => color.getX(id) < 0 || keepBehindGlass?.[id])) continue;
      for (; i < count; i += 3) {
        const next = [vertexAt(i), vertexAt(i + 1), vertexAt(i + 2)], more = next.map(vAt);
        if (next.some(id => color.getX(id) !== color.getX(ids[0]) || keepBehindGlass?.[id]) || dot(normalOf(more[0], more[1], more[2]), normal) < 0.9999 || !joined(points, more)) break;
        const whole = hull([...points, ...more].map(flat)), sum = area + area2(more.map(flat));
        if (Math.abs(area2(whole) - sum) > 1e-4) break;
        points.push(...more); area = sum; face = whole;
      }
      const level = dot(points[0], normal);
      let parts: P2[][] = [face], touched = false;
      for (const w of windows) {
        const centre = [0, 1, 2].map(k => w.points.reduce((n, p) => n + p[k], 0) / w.points.length);
        if (Math.abs(dot(w.normal, normal)) < 0.85 || Math.abs(dot(centre, normal) - level) > 0.18) continue;
        const pane = hull(w.points.map(flat));
        parts = parts.flatMap(p => { const c = cutPane(p, pane); if (c) touched = true; return c ?? [p]; });
      }
      if (!touched) continue;
      const vertices: [number, P3][] = [];
      for (const p of parts) for (let k = 1; k < p.length - 1; k++) for (const [x, y] of [p[0], p[k], p[k + 1]])
        vertices.push([ids[0], [0, 1, 2].map(d => U[d] * x + V[d] * y + normal[d] * level) as unknown as P3]);
      result.set(start, vertices);
      for (let k = start + 3; k < i; k += 3) result.set(k, []);
    }
    return result;
  }
  const make = (data: Record<string, number[]>, panes: number[]) => {
    const geo = new THREE.BufferGeometry();
    for (const name of names) {
      const a = source.getAttribute(name);
      geo.setAttribute(name, new THREE.Float32BufferAttribute(data[name], a.itemSize, a.normalized));
    }
    geo.setAttribute('aWindow', new THREE.Float32BufferAttribute(panes, 1));
    const vertices = data.position.length / 3;
    geo.setIndex(Array.from({ length: vertices }, (_, i) => i));
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    return geo;
  };
  return { body: make(out.body, windowKinds.body), glass: make(out.glass, windowKinds.glass) };
}

const glassMaterials = new WeakMap<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
/** Tónované, oboustranné sklo; kabina i posádka zůstávají vidět skrz okna. */
export function carGlassMaterial(base: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  let glass = glassMaterials.get(base);
  if (!glass) {
    glass = base.clone();
    glass.name = (base.name || 'car') + '-glass';
    glass.transparent = true;
    glass.opacity = 0.3;
    glass.depthWrite = false;
    glass.side = THREE.DoubleSide;
    glass.roughness = 0.18;
    glassMaterials.set(base, glass);
  }
  return glass;
}

/** Přidá kola a označí jejich středy pro shader dávky. Kladné z označuje řízenou nápravu. */
export function appendBatchWheels(g: ColorGeo, lod: 0 | 1, radius: number,
  spots: readonly (readonly [x: number, z: number, width: number])[], y = radius, wheelSegments = 12): THREE.BufferGeometry {
  const ranges = spots.map(([x, z, width]) => {
    const from = g.tris * 3;
    const wheel = !lod && wheelSegments >= ROUND_WHEEL ? roundWheelGeo(radius, width, Math.sign(x), z < 0) : wheelGeo(radius, width, Math.sign(x), lod, wheelSegments);
    g.merge(wheel, new THREE.Matrix4().makeTranslation(x, y, z));
    return { x, z, from, to: g.tris * 3 };
  });
  const geo = g.build(), idx = geo.index!;
  const pivot = new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3);
  for (const { x, z, from, to } of ranges) for (let i = from; i < to; i++) pivot.setXYZ(idx.getX(i), x, y, z);
  geo.setAttribute('aWheel', pivot);
  return geo;
}

export type CarCondition = 'intact' | 'burnt';

/** Lokální bod na kapotě, kde v osobním autě leží motorový prostor. Osa z míří k přídi. */
export function engineAnchor(spec: CarSpec): { x: number; y: number; z: number } {
  const half = spec.length / 2;
  return {
    x: 0,
    y: (spec.shape.belt + spec.shape.hoodFront) / 2,
    z: half - spec.shape.hood * 0.52,
  };
}

function carBody(g: ColorGeo, spec: CarSpec, lod: 0 | 1, color: string, condition: CarCondition, shaped = false): void {
  const s = spec.shape, half = spec.length / 2, hw = spec.width / 2, b = spec.body;
  const van = b === 'responseVan' || b === 'van' || b === 'ambulance', sedan = b === 'sedan' || b === 'taxi';
  const zW = half - s.hood, zT = zW - s.screen;
  const zRb = -half + s.rearBase, zRt = -half + s.rearTop;
  // výška kabiny skříňové sanitky (skříň nad ní je samostatný hranol)
  const roof = b === 'ambulance' ? 2.2 : s.roof;
  // spodek: záď, linie oken, zkosená kapota, čelo (u LOD1 bez zkosení nárazníků)
  const low: ZY[] = [[-half, s.sill], [half, s.sill], [half, s.nose], [half - 0.22, s.hoodFront], [zW, s.belt], [-half + (sedan ? 0.2 : 0.05), s.belt], [-half, s.tail]];
  if (lod) profileSolid(g, low, 0, hw, 1, hw, color); else lowerShell(g, spec, color);
  // prosklená nástavba (kabina): lak, okna jako plochy na ní
  const hwG0 = hw - 0.04, hwG1 = hw - 0.04 - s.taper;
  const hwG = (y: number) => hwG0 + (hwG1 - hwG0) * (y - s.belt) / (roof - s.belt);
  // kabina sanitky ve vysokém detailu končí až u přepážky, jinak by její zadní čelo řezalo hlavy posádky
  const ambRear = lod ? zT - 0.6 : spec.cockpit.seatZ - 0.42;
  const cabRear = b === 'ambulance' ? ambRear : zRb, cabRearTop = b === 'ambulance' ? ambRear : zRt;
  if (lod) {
    profileSolid(g, [[cabRear, s.belt], [zW, s.belt], [zT, roof], [cabRearTop, roof]], s.belt, hwG0, roof, hwG1, color, 0);
  } else {
    // Mezi horní hranou oken a střechou se bok sklopí víc dovnitř.
    const shoulder = roof - 0.06, u = (shoulder - s.belt) / (roof - s.belt);
    const front = zW + (zT - zW) * u, rear = cabRear + (cabRearTop - cabRear) * u;
    const ring = (w: number, y: number, f: number, r: number): P3[] =>
      [[-w,y,f], [w,y,f], [w,y,r], [-w,y,r]];
    const rings = [ring(hwG0,s.belt,zW,cabRear), ring(hwG(shoulder),shoulder,front,rear),
      ring(hwG1 - 0.07,roof,zT,cabRearTop)];
    const dirs: P3[] = [[0,0,1],[1,0,0],[0,0,-1],[-1,0,0]];
    const skin = new Tris();
    for (let i = 1; i < rings.length; i++) for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4, a = rings[i - 1], b = rings[i];
      skin.poly([a[k], a[j], b[j], b[k]], dirs[k]);
    }
    skin.poly(rings[2], [0,1,0]).into(g, color);
  }
  const center: ZY = [(cabRear + zW) / 2, (s.belt + roof) / 2];
  // skříň sanitky: o kousek širší než kabina, od zádi až za čelní sklo
  const boxFront = zT - 0.12;
  if (b === 'ambulance') {
    // Posádka sedí v bocích skříně: přepážka je za sedadly, před ní jen boky s oknem dveří a nástavba nad kabinou.
    // Hrubý model z dálky zůstává s plnou skříní (rozpočet trojúhelníků, posádka není rozeznat).
    const wall = lod ? boxFront : ambRear, low = s.sill + 0.1;
    profileSolid(g, [[-half, low], [wall, low], [wall, s.roof], [-half, s.roof]], 0, hw, 1, hw, color);
    if (!lod) {
      profileSolid(g, [[wall, roof], [boxFront, roof], [boxFront, s.roof], [wall, s.roof]], 0, hw, 1, hw, color);
      const doors = new Tris();
      zyRect(doors, wall, boxFront, low, roof, hw, 0);
      doors.into(g, color);
    }
  }

  const glass = new Tris(), trim = new Tris(), lamps = new Tris(), tails = new Tris(), white = new Tris();
  // sanitku nad kabinou kryje spodek nástavby
  if (!lod && spec.beacon && b !== 'ambulance') ceiling(trim, hwG1 - 0.08, zRt, zT, roof - 0.01);
  // hrubá zásahová dodávka má sklo až k hraně střechy: rám kolem něj by nepřešel přes strop trojúhelníků
  slopeQuad(glass, [zW, s.belt], [zT, roof], 0.05, lod && b === 'responseVan' ? 1 : 0.93, hwG, 0.07, center);
  if (!lod) {
    // The pane is removable, but the four bands around it are part of the shell.
    const windshieldFrame = new Tris();
    const frameWidth = (y: number) => hwG(y) - 0.012;
    for (const side of [-1, 1]) {
      const inner = side * 0.925;
      slopeQuad(windshieldFrame, [zW, s.belt], [zT, roof], 0.05, 0.93, frameWidth, 0, center,
        side < 0 ? [side, inner] : [inner, side]);
    }
    slopeQuad(windshieldFrame, [zW, s.belt], [zT, roof], 0, 0.05, frameWidth, 0, center);
    slopeQuad(windshieldFrame, [zW, s.belt], [zT, roof], 0.93, 1, frameWidth, 0, center);
    windshieldFrame.into(g, color);
  }
  // boční okna: přední hrana souběžně s čelním sklem (A sloupek), zadní se zadním oknem (C sloupek)
  const yb = s.belt + 0.04, yt = roof - 0.07;
  const zf = (y: number) => zW + (zT - zW) * (y - s.belt) / (roof - s.belt) - 0.1;
  const zr = (y: number) => zRb + (zRt - zRb) * (y - s.belt) / (roof - s.belt) + 0.12;
  if (van) {
    // dodávka a sanitka: okna jen v kabině (nákladový prostor a skříň bez oken)
    const zc = b === 'ambulance' ? boxFront + 0.06 : zW - 1.05;
    sidePoly(glass, [[zc, yb], [zf(yb), yb], [zf(yt), yt], [zc, yt]], hwG);
    if (b === 'ambulance' && !lod) {
      // skříň sahá až k čelnímu sklu: dveře řidiče a jejich okno jsou v jejím boku
      const back = boxFront - 0.8;
      zyRect(glass, back + 0.08, boxFront - 0.06, yb, yt, hw, EPS);
      zyRect(trim, back - 0.01, back + 0.01, s.sill + 0.14, yt + 0.05, hw, 2 * EPS);
      zyRect(trim, back + 0.06, back + 0.2, s.belt - 0.12, s.belt - 0.08, hw, 2 * EPS);
    }
  } else if (lod) {
    sidePoly(glass, [[zr(yb), yb], [zf(yb), yb], [zf(yt), yt], [zr(yt), yt]], hwG);
  } else {
    const frontDoor = b === 'coupe' ? 0.64 : 0.55;
    const zB = zf(yb) * (1 - frontDoor) + zr(yb) * frontDoor;
    sidePoly(glass, [[zB + 0.05, yb], [zf(yb), yb], [zf(yt), yt], [zB + 0.05, yt]], hwG);
    if (b === 'mpv') {
      // Dlouhá prosklená kabina s třetím okénkem až za posuvnými dveřmi.
      const zC = (zr(yt) + zB) / 2;
      sidePoly(glass, [[zC + 0.04, yb], [zB - 0.05, yb], [zB - 0.05, yt], [zC + 0.04, yt]], hwG);
      sidePoly(glass, [[zr(yb), yb], [zC - 0.04, yb], [zC - 0.04, yt], [zr(yt), yt]], hwG);
    } else sidePoly(glass, [[zr(yb), yb], [zB - 0.05, yb], [zB - 0.05, yt], [zr(yt), yt]], hwG);
    // spáry dveří pod okny
    for (const z of [zB, zf(yb) + 0.06]) sidePoly(trim, [[z - 0.008, s.sill + 0.1], [z + 0.008, s.sill + 0.1], [z + 0.008, s.belt - 0.03], [z - 0.008, s.belt - 0.03]], () => hw);
  }
  // zadní okno (dodávka: dvoukřídlé dveře, hrubý model je má jen tmavé, sanitka: okna ve dveřích skříně)
  if (b === 'van' || b === 'responseVan') for (const xs of lod ? [[-0.94, 0.94]] as const : [[-0.94, -0.06], [0.06, 0.94]] as const) slopeQuad(lod ? trim : glass, [-half, s.belt], [-half + s.rearTop, roof], 0.08, 0.55, hwG, 0.1, center, xs);
  else if (b === 'ambulance') for (const k of [-1, 1]) endRect(glass, -1, half, k > 0 ? 0.12 : -0.62, k > 0 ? 0.62 : -0.12, 1.45, 2.0);
  else slopeQuad(glass, [zRb, s.belt], [zRt, roof], 0.1, 0.9, hwG, 0.09, center);

  // čelo a záď: světlomety, mřížka, zadní světla, prázdné tabulky SPZ
  const [hx, hy] = [spec.lights.head[1][0], spec.lights.head[1][1]];
  const [tx, ty] = [spec.lights.tail[1][0], spec.lights.tail[1][1]];
  endPair(lamps, 1, half, hx, 0.34, hy - 0.07, hy + 0.07);
  endPair(tails, -1, half, tx, lod ? 0.3 : 0.28, ty - 0.07, ty + 0.07);
  if (!lod) {
    endRect(trim, 1, half, -(hx - 0.2), hx - 0.2, hy - 0.16, hy - 0.03);
    // upravený tvar má značku kousek před maskou, ve stejné rovině se plochy prokreslovaly přes sebe
    const plate = shaped && !(b in EMERGENCY_LIVERY) ? 3 * EPS : EPS;
    endRect(white, 1, half, -0.26, 0.26, s.sill + 0.19, s.sill + 0.3, plate);
    endRect(white, -1, half, -0.26, 0.26, Math.max(s.sill + 0.19, ty - 0.33), Math.max(s.sill + 0.3, ty - 0.22), plate);
    // podběhy kol, zrcátka
    for (const z of [spec.axleZ, -spec.axleZ]) {
      arch(trim, z, spec.wheelRadius, s.sill, hw);
      fender(g, z, spec.wheelRadius, hw, b === 'suv' ? TRIM : color);
    }
    for (const k of [-1, 1]) g.box(0.2, 0.13, 0.1, k * (hwG0 + 0.1), s.belt + 0.08, zW - 0.14, color);
  }

  // doplňky podle karoserie
  const stripe = new Tris(), stripe2 = new Tris();
  if (b === 'suv' && !lod) {
    // upravený tvar práh končí u kol, na zvednutých koncích karoserie trčel do vzduchu
    const end = shaped ? spec.axleZ - spec.wheelRadius - 0.11 : half - 0.12;
    sidePoly(trim, [[-end, s.sill], [end, s.sill], [end, s.sill + 0.14], [-end, s.sill + 0.14]], () => hw);
  }
  if ((b === 'estate' || b === 'suv' || b === 'police') && !lod) for (const k of [-1, 1]) g.box(0.05, 0.05, (zT - zRt) * 0.9, k * (hwG1 - 0.12), roof + 0.04, (zT + zRt) / 2, TRIM);
  if (b === 'taxi') g.box(0.6, 0.18, 0.26, 0, roof + 0.09, (zT + zRt) / 2, TAXI_SIGN);
  if (b === 'police' || b === 'responseVan') {
    const van = b === 'responseVan', y = van ? 1.0 : 0.62;
    sidePoly(stripe, [[-half, y], [half - 0.24, y], [half - 0.24, y + 0.18], [-half, y + 0.18]], () => hw);
    if (!lod) for (const z of van ? [-2.2, -0.4, 1.2] : [-1.6, -0.6, 1.4]) {
      sidePoly(stripe2, [[z, y], [z + 0.2, y], [z + 0.28, y + 0.18], [z + 0.08, y + 0.18]], () => hw, 2 * EPS);
    }
    if (!lod) g.box(1.1, 0.1, 0.28, 0, roof + 0.05, spec.beacon!.z, LIGHTBAR);
    stripe.into(g, EMERGENCY_LIVERY[b].stripe); stripe2.into(g, EMERGENCY_LIVERY.police.stripe2);
  }
  if (b === 'ambulance') {
    // Vzadu pruh stoupá po boku skříně; z dálky stačí jediný pás.
    const start = lod ? -half : -1.35;
    sidePoly(stripe, [[start, 0.78], [half - 0.18, 0.78], [half - 0.18, 1.0], [start, 1.0]], () => hw);
    if (!lod) {
      sidePoly(stripe, [[-half, 1.38], [-2.05, 1.38], [-2.05, 1.6], [-half, 1.6]], () => hw);
      sidePoly(stripe, [[-2.05, 1.38], [start, 0.78], [start, 1.0], [-2.05, 1.6]], () => hw);
    }
    if (!lod) g.box(1.5, 0.1, 0.3, 0, s.roof + 0.05, spec.beacon!.z, LIGHTBAR);
    stripe.into(g, EMERGENCY_LIVERY.ambulance.stripe);
  }
  if (shaped && !lod && !(b in EMERGENCY_LIVERY)) {
    // spodní lišta nárazníků pod značkou (4 trojúhelníky), prahy (4) a kliky dveří (4 na každé)
    for (const end of [1, -1]) endRect(trim, end, half, -(hw - 0.16), hw - 0.16, s.sill + 0.115, s.sill + 0.185);
    const reach = spec.wheelRadius + 0.11;
    if (b !== 'suv') zyRect(trim, -spec.axleZ + reach, spec.axleZ - reach, s.sill + 0.1, s.sill + 0.19, hw, EPS);
    const near = b === 'coupe' ? 0.36 : 0.45, seam = zf(s.belt + 0.04) * near + zr(s.belt + 0.04) * (1 - near);
    const doors = van || b === 'coupe' ? [van ? zW - 1 : seam + 0.07] : [seam + 0.07, seam - 0.62];
    for (const z of doors) zyRect(trim, z, z + 0.15, s.belt - 0.14, s.belt - 0.1, hw, 2 * EPS);
  }
  glass.into(g, GLASS, true); trim.into(g, TRIM);
  lamps.into(g, condition === 'burnt' ? BURNT_HEAD : HEAD);
  tails.into(g, condition === 'burnt' ? BURNT_TAIL : TAIL);
  white.into(g, PLATE);
}

/**
 * Cisterna u zásahu v běžné kvalitě: dveře kabiny otočené dopředu kolem předních závěsů, za nimi tmavý vstup, a na obou
 * bocích skříň s výbavou v místě přední rolety. `field` = rozsah rolety (z0, z1, y0, y1).
 */
function openFireParts(g: ColorGeo, glass: Tris, spec: CarSpec, lod: 0 | 1, color: string, field: readonly [number, number, number, number]): void {
  const s = spec.shape, half = spec.length / 2, hw = spec.width / 2, top = 2.62 - 0.06, front = half - 0.15, rear = half - 1.62;
  const leaf: readonly (readonly ZY[])[] = [[[rear, 1.04], [front, 1.04], [front, s.belt], [front - 0.1, top], [rear, top]], [[half - 0.72, s.sill + 0.1], [front, s.sill + 0.1], [front, 1.04], [half - 0.72, 1.04]]];
  const pane: readonly ZY[] = [[rear + 0.12, s.belt + 0.05], [front - 0.1, s.belt + 0.05], [front - 0.2, top - 0.1], [rear + 0.12, top - 0.1]];
  const entry = new Tris(), skin = new Tris(), lining = new Tris(), stripe = new Tris(), c = Math.cos(DOOR_OPEN), n = Math.sin(DOOR_OPEN);
  for (const p of leaf) sidePoly(entry, p, () => hw);
  for (const k of [-1, 1]) {
    // bod dveří (z, y) v hloubce `d` pod vnějším plechem
    const at = ([z, y]: ZY, d: number): P3 => [k * (hw + 0.01 - d * c - (z - front) * n), y, front - d * n + (z - front) * c], out: P3 = [k * c, 0, n], back: P3 = [-k * c, 0, -n];
    for (const p of leaf) { skin.poly(p.map((q) => at(q, 0)), out); lining.poly(p.map((q) => at(q, 0.06)), back); }
    glass.poly(pane.map((q) => at(q, -EPS)), out); glass.poly(pane.map((q) => at(q, 0.06 + EPS)), back);
    stripe.poly(([[rear, 1.05], [front, 1.05], [front, 1.14], [rear, 1.14]] as ZY[]).map((q) => at(q, -EPS)), out);
    skin.poly([at([rear, 1.04], 0), at([rear, top], 0), at([rear, top], 0.06), at([rear, 1.04], 0.06)], [k * n, 0, -c]);
    skin.poly([at([rear, top], 0), at([front - 0.1, top], 0), at([front - 0.1, top], 0.06), at([rear, top], 0.06)], [0, 1, 0]);
  }
  entry.into(g, TRIM); skin.into(g, color); lining.into(g, TRIM); stripe.into(g, EMERGENCY_LIVERY.fire.stripe);

  const [z0, z1, y0, y1] = field, x = hw - LOCKER, z = (z0 + z1) / 2, w = z1 - z0, inner = new Tris(), shelf = y0 + 0.62;
  // skříň nástavby kolem otevřeného pole
  g.span(-hw, hw, s.sill + 0.12, s.roof, -half, z0, color).span(-hw, hw, s.sill + 0.12, s.roof, z1, half - 1.7, color)
    .span(-hw, hw, s.sill + 0.12, y0, z0, z1, color).span(-hw, hw, y1, s.roof, z0, z1, color).span(-x, x, y0, y1, z0, z1, color);
  for (const k of [-1, 1]) {
    inner.poly([[k * (x + EPS), y0, z0], [k * (x + EPS), y0, z1], [k * (x + EPS), y1, z1], [k * (x + EPS), y1, z0]], [k, 0, 0]);
    for (const [e, d] of [[z0 + EPS, 1], [z1 - EPS, -1]] as const) inner.poly([[k * x, y0, e], [k * hw, y0, e], [k * hw, y1, e], [k * x, y1, e]], [0, 0, d]);
    inner.poly([[k * x, y0 + EPS, z0], [k * hw, y0 + EPS, z0], [k * hw, y0 + EPS, z1], [k * x, y0 + EPS, z1]], [0, 1, 0]);
    g.box(0.14, 0.16, w, k * (hw - 0.09), y1 - 0.08, z, LADDER).box(LOCKER - 0.05, 0.03, w, k * (hw - LOCKER / 2 - 0.02), shelf, z, LADDER);
    if (lod) continue;
    for (const i of [0, 1]) g.cyl(0.19, 0.09, 14, k * (hw - 0.14), shelf + 0.21, z0 + 0.26 + i * 0.42, i ? '#d8c9a0' : '#e9e8e2', 'x').cyl(0.07, 0.1, 8, k * (hw - 0.14), shelf + 0.21, z0 + 0.26 + i * 0.42, TRIM, 'x');
    for (const i of [0, 1, 2]) g.cyl(0.028, 0.22, 6, k * (hw - 0.17), shelf + 0.13, z1 - 0.14 - i * 0.16, TRIM).cyl(0.03, 0.1, 6, k * (hw - 0.17), shelf + 0.28, z1 - 0.14 - i * 0.16, '#b3181c', 'y', 0.046);
    g.cyl(0.085, 0.44, 10, k * (hw - 0.17), y0 + 0.23, z1 - 0.2, '#b3181c').box(0.06, 0.08, 0.14, k * (hw - 0.17), y0 + 0.49, z1 - 0.22, TRIM);
    for (const i of [0, 1]) g.box(0.3, 0.34, 0.2, k * (hw - 0.24), y0 + 0.18, z0 + 0.2 + i * 0.24, '#24508f');
  }
  inner.into(g, SHUTTER);
}
/** otevření dveří cisterny (rad) a hloubka skříně s výbavou (m) */
const DOOR_OPEN = 70 * Math.PI / 180, LOCKER = 0.5;

/** tahy písmen jako čtyřúhelníky v poli šířka × výška 1; druhové slovo bez znaku a názvu sboru */
type Stroke = readonly (readonly [u: number, v: number])[];
const bar = (u0: number, u1: number, v0: number, v1: number): Stroke => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
const I: readonly Stroke[] = [bar(0, 0.2, 0, 1)];
const HASICI: readonly (readonly [width: number, strokes: readonly Stroke[]])[] = [
  [0.8, [bar(0, 0.2, 0, 1), bar(0.6, 0.8, 0, 1), bar(0.2, 0.6, 0.4, 0.58)]],
  [0.9, [[[0, 0], [0.21, 0], [0.55, 1], [0.35, 1]], [[0.69, 0], [0.9, 0], [0.55, 1], [0.35, 1]], bar(0.2, 0.7, 0.2, 0.36)]],
  [0.75, [bar(0, 0.75, 0, 0.18), bar(0, 0.75, 0.41, 0.59), bar(0, 0.75, 0.82, 1), bar(0.55, 0.75, 0.18, 0.41), bar(0, 0.2, 0.59, 0.82)]],
  [0.2, I],
  [0.75, [bar(0, 0.2, 0, 1), bar(0.2, 0.75, 0, 0.18), bar(0.2, 0.75, 0.82, 1), [[0.32, 1.1], [0.48, 1.1], [0.28, 1.34], [0.12, 1.34]], [[0.32, 1.1], [0.48, 1.1], [0.68, 1.34], [0.52, 1.34]]]],
  [0.2, I],
];
/**
 * Strop kabiny: plochy střechy se kreslí jen zvenku, takže by zevnitř (skrz okno) prosvítal maják na střeše.
 */
function ceiling(t: Tris, half: number, z0: number, z1: number, y: number): void {
  t.poly([[-half, y, z0], [half, y, z0], [half, y, z1], [-half, y, z1]], [0, -1, 0]);
}

/** slovo na obou bocích, na každém čitelné zleva doprava; střed z, spodní hrana y a výška písma */
function sideWord(t: Tris, word: typeof HASICI, z: number, y: number, size: number, hw: number): void {
  const gap = 0.28, width = word.reduce((n, [w]) => n + w, gap * (word.length - 1));
  for (const s of [-1, 1]) {
    let u0 = -width / 2;
    for (const [w, strokes] of word) {
      for (const q of strokes) t.poly(q.map(([u, v]) => [s * (hw + EPS), y + v * size, z - s * (u0 + u) * size] as P3), [s, 0, 0]);
      u0 += w + gap;
    }
  }
}

/** hasičský vůz: kabina nad přední nápravou, skříň s roletami, žebřík na střeše; `open` = u zásahu */
function fireBody(g: ColorGeo, spec: CarSpec, lod: 0 | 1, color: string, condition: CarCondition, open = false): void {
  const s = spec.shape, half = spec.length / 2, hw = spec.width / 2;
  const cabTop = 2.62, zc0 = half - 1.75;
  const cab: ZY[] = [[zc0, s.sill], [half - 0.05, s.sill], [half, s.sill + 0.2], [half, s.belt], [half - 0.14, cabTop], [zc0, cabTop]];
  profileSolid(g, cab, 0, hw, 1, hw, color);
  // rolety: dvě pole na každém boku
  const z0 = -half + 0.15, z1 = zc0 - 0.1, zm = (z0 + z1) / 2;
  if (!open) profileSolid(g, [[-half, s.sill + 0.12], [zc0 + 0.05, s.sill + 0.12], [zc0 + 0.05, s.roof], [-half, s.roof]], 0, hw, 1, hw, color);
  const glass = new Tris(), trim = new Tris(), lamps = new Tris(), tails = new Tris(), stripe = new Tris(), shutter = new Tris(), slats = new Tris(), white = new Tris();
  if (!lod) ceiling(trim, hw - 0.02, zc0, half - 0.15, cabTop - 0.01);
  slopeQuad(glass, [half, s.belt], [half - 0.14, cabTop], 0.06, 0.92, () => hw, 0.1, [zc0, 1.5]);
  if (open) openFireParts(g, glass, spec, lod, color, [zm + 0.05, z1, 1.2, s.roof - 0.15]);
  else sidePoly(glass, [[zc0 + 0.15, s.belt + 0.05], [half - 0.13, s.belt + 0.05], [half - 0.24, cabTop - 0.12], [zc0 + 0.15, cabTop - 0.12]], () => hw);
  const [hx, hy] = [spec.lights.head[1][0], spec.lights.head[1][1]];
  const [tx, ty] = [spec.lights.tail[1][0], spec.lights.tail[1][1]];
  endPair(lamps, 1, half, hx, 0.3, hy - 0.08, hy + 0.08);
  endPair(tails, -1, half, tx, 0.26, ty - 0.08, ty + 0.08);
  sidePoly(stripe, [[-half, 1.02], [half, 1.02], [half, 1.14], [-half, 1.14]], () => hw, EPS * 0.5);
  const y0 = 1.2, y1 = s.roof - 0.15, fields = open ? [[z0, zm - 0.05]] : [[z0, zm - 0.05], [zm + 0.05, z1]];
  zyRect(trim, z0 - 0.05, open ? zm : z1 + 0.05, y0 - 0.05, y1 + 0.05, hw, EPS * 0.5);
  for (const [a, c] of fields) zyRect(shutter, a, c, y0, y1, hw, EPS);
  if (!lod) {
    // spáry dveří kabiny a klika
    if (!open) {
      zyRect(trim, half - 1.68, half - 1.66, 1.14, cabTop - 0.06, hw, EPS);
      zyRect(trim, half - 0.1, half - 0.08, s.sill + 0.24, s.belt, hw, EPS);
      zyRect(trim, half - 1.58, half - 1.4, s.belt - 0.12, s.belt - 0.08, hw, EPS);
    }
    endRect(trim, 1, half, -0.6, 0.6, 1.08, 1.36); // mřížka
    endRect(trim, 1, half, -hw + 0.05, hw - 0.05, s.sill + 0.2, s.sill + 0.36); // nárazník
    endRect(white, 1, half, -0.26, 0.26, s.sill + 0.4, s.sill + 0.51);
    endRect(shutter, -1, half, -hw + 0.12, hw - 0.12, 1.2, s.roof - 0.15);
    // boční rolety v tmavém rámu: lamely jako tenké spáry a madlo u spodní hrany
    for (const [a, c] of fields) {
      for (let i = 1; i <= SLATS; i++) { const y = y0 + (y1 - y0) * i / (SLATS + 1); zyRect(slats, a, c, y - 0.012, y + 0.012, hw, EPS * 1.5); }
      zyRect(trim, (a + c) / 2 - 0.3, (a + c) / 2 + 0.3, y0 + 0.05, y0 + 0.11, hw, EPS * 1.5);
    }
    sideWord(stripe, HASICI, 0, 0.67, 0.25, hw);
    for (const z of [spec.axleZ, -spec.axleZ]) arch(trim, z, spec.wheelRadius, s.sill, hw);
    for (const k of [-1, 1]) g.box(0.08, 0.3, 0.2, k * (hw + 0.08), 2.1, half - 0.2, TRIM, 0, 0, 0, true); // zrcátka
    // žebřík: dvě podélnice a příčle
    for (const k of [-1, 1]) g.box(0.07, 0.07, 4.4, k * 0.38, s.roof + 0.12, -0.6, LADDER);
    for (const z of [-2.2, -0.6, 1.0]) g.box(0.7, 0.05, 0.05, 0, s.roof + 0.12, z, LADDER);
    // rampa bez spodní stěny: leží na střeše, zevnitř ji kryje strop a dvojice trojúhelníků patří jemu
    const bar = new THREE.BoxGeometry(1.4, 0.1, 0.3), bottom = bar.groups[3];
    bar.setIndex([...bar.index!.array].filter((_, i) => i < bottom.start || i >= bottom.start + bottom.count));
    bar.clearGroups();
    bar.deleteAttribute('uv');
    g.add(bar, LIGHTBAR, new THREE.Matrix4().makeTranslation(0, cabTop + 0.05, spec.beacon!.z));
  } else {
    // žebřík z dálky: horní plocha a dva boky, spodek ani čela nejsou vidět
    const ladder = new Tris(), top = s.roof + 0.14;
    ladder.poly([[-0.4, top, -2.8], [0.4, top, -2.8], [0.4, top, 1.6], [-0.4, top, 1.6]], [0, 1, 0]);
    for (const k of [-1, 1]) ladder.poly([[k * 0.4, top - 0.08, -2.8], [k * 0.4, top - 0.08, 1.6], [k * 0.4, top, 1.6], [k * 0.4, top, -2.8]], [k, 0, 0]);
    ladder.into(g, LADDER);
  }
  glass.into(g, GLASS, true); trim.into(g, TRIM);
  lamps.into(g, condition === 'burnt' ? BURNT_HEAD : HEAD);
  tails.into(g, condition === 'burnt' ? BURNT_TAIL : TAIL);
  stripe.into(g, EMERGENCY_LIVERY.fire.stripe);
  shutter.into(g, SHUTTER); slats.into(g, SLAT); white.into(g, PLATE);
}

/** Generická třínápravová svozová karoserie; nástavba s lisem a zadním vyklápěčem má hrubý LOD i úsporné LOD0. */
function wasteTruckBody(g: ColorGeo, spec: CarSpec, lod: 0 | 1, color: string): void {
  const half = spec.length / 2, hw = spec.width / 2;
  if (lod) {
    // Šest čtyřstranných pneumatik (96 tris), čtyři objemy (48 tris) a tři skleněné plochy (6 tris).
    g.box(2.3, 2.2, 5.25, 0, 1.82, -1.1, color)
      .box(2.28, 2.6, 2.32, 0, 1.95, half - 1.55, color)
      .box(2.36, 0.45, 0.2, 0, 0.66, half - 0.1, WASTE_LIVERY.dark)
      .box(2.36, 0.18, 0.2, 0, 0.5, -half + 0.1, WASTE_LIVERY.rear);
    const windows = new Tris();
    windows.poly([[-0.86, 2.36, half - 0.16], [0.86, 2.36, half - 0.16],
      [0.81, 2.83, half - 0.48], [-0.81, 2.83, half - 0.48]], [0, 0, 1]);
    for (const side of [-1, 1]) windows.poly([[side * 1.145, 2.3, half - 2.3], [side * 1.145, 2.3, half - 0.66],
      [side * 1.07, 2.78, half - 0.78], [side * 1.07, 2.78, half - 2.24]], [side, 0, 0]);
    windows.into(g, GLASS, true);
    return;
  }

  const rear = -half + 0.08;
  const glass = new Tris();
  // Podvozek, kabina nad přední nápravou a vysoká lisovací nástavba.
  g.box(2.1, 0.36, spec.length - 0.55, 0, 0.55, 0, WASTE_LIVERY.dark)
    .box(2.3, 0.98, 2.38, 0, 1.08, half - 1.48, color)
    .loft([[-1.15, half - 2.72], [1.15, half - 2.72], [1.15, half - 0.12], [-1.15, half - 0.12]], 1.44,
      [[-1.04, half - 2.45], [1.04, half - 2.45], [1.04, half - 0.39], [-1.04, half - 0.39]], 3.02, color)
    .box(2.34, 2.18, 5.27, 0, 1.82, -1.18, color)
    .box(2.34, 0.13, 5.34, 0, 2.98, -1.18, WASTE_LIVERY.roof);

  const lining = new Tris();
  ceiling(lining, 1.03, half - 2.44, half - 0.4, 3.01);
  lining.into(g, WASTE_LIVERY.dark);

  // Okna jsou samostatné plochy s příznakem odrazu, stejně jako u ostatních karoserií.
  glass.poly([[-0.86, 2.10, half - 0.16], [0.86, 2.10, half - 0.16],
    [0.81, 2.79, half - 0.48], [-0.81, 2.79, half - 0.48]], [0, 0, 1]);
  for (const side of [-1, 1]) {
    glass.poly([[side * 1.156, 2.08, half - 2.3], [side * 1.156, 2.08, half - 0.66],
      [side * 1.055, 2.77, half - 0.78], [side * 1.055, 2.77, half - 2.24]], [side, 0, 0]);
  }
  glass.into(g, GLASS, true);

  // Reflexní pás po bocích, zadní násypka, nárazníky a jednoduchá světelná technika.
  for (const side of [-1, 1]) {
    g.box(0.025, 0.12, 4.9, side * (hw - 0.005), 0.88, -1.25, WASTE_LIVERY.stripe)
      .box(0.04, 1.3, 0.035, side * (hw + 0.015), 1.75, half - 2.55, WASTE_LIVERY.dark)
      .box(0.08, 0.1, 0.16, side * (hw + 0.045), 2.0, half - 0.45, WASTE_LIVERY.dark);
  }
  g.box(1.8, 0.92, 0.05, 0, 1.46, rear - 0.02, WASTE_LIVERY.rear)
    .box(2.5, 0.2, 0.32, 0, 0.47, rear + 0.15, WASTE_LIVERY.rear)
    .box(2.48, 0.23, 0.2, 0, 0.55, half - 0.1, WASTE_LIVERY.dark)
    .box(0.9, 0.35, 0.04, 0, 1.2, half + 0.01, WASTE_LIVERY.dark)
    .box(1.05, 0.09, 0.28, 0, 3.1, half - 1.55, WASTE_LIVERY.dark)
    .box(0.62, 0.12, 0.2, 0, 3.2, half - 1.55, WASTE_LIVERY.amber);
  for (let i = 0; i < 4; i++) {
    const x = -0.66 + i * 0.42;
    g.bar([x, 1.12, rear - 0.05], [x + 0.23, 1.58, rear - 0.05], 0.075, i % 2 ? '#f1eee0' : '#c74735');
  }
  for (const x of [-0.98, 0.98]) {
    g.box(0.24, 0.38, 0.05, x, 0.82, rear - 0.06, TAIL)
      .box(0.24, 0.18, 0.05, x, 1.28, half + 0.01, HEAD);
  }
}

/** Odraz obzoru na skle. Fresnel po vrcholech, bez dalšího materiálu, textury i průchodu.
 * Barvu obzoru už renderer posílá jako fogColor (Environment). */
export function applyCarGlass(mat: THREE.MeshStandardMaterial): void {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, renderer) => {
    prev.call(mat, sh, renderer);
    sh.uniforms.uPlayerBeacon = playerBeacon;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uPlayerBeacon; varying float vCarReflection; varying float vFlash;')
      .replace('#include <project_vertex>', `#include <project_vertex>
vCarReflection = 0.0;
vFlash = 0.0;
if (uPlayerBeacon.w > 0.0 && color.b > 0.4 && color.r < 0.03) {
  vec3 d = mvPosition.xyz - (viewMatrix * vec4(uPlayerBeacon.xyz, 1.0)).xyz;
  vFlash = step(dot(d,d), 1.0);
}
if (color.r < 0.0) {
  vColor.r = abs(vColor.r);
  float grazing = 1.0 - clamp(dot(normalize(transformedNormal), normalize(-mvPosition.xyz)), 0.0, 1.0);
  vCarReflection = 0.12 + 0.68 * grazing * grazing * grazing;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCarReflection; varying float vFlash;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.01, 0.16, 2.4) * vFlash;')
      .replace('#include <fog_fragment>', `#ifdef USE_FOG
#ifdef USE_ENVMAP
{
  // Ultra: sklo a lak s vrstvou bezbarvého laku zrcadlí oblohu a ulici, pneumatiky a tmavé plasty zůstanou matné
  float facing = 1.0 - saturate(dot(normal, geometryViewDir));
  float rim = facing * facing; rim *= rim * facing;
  float paint = smoothstep(0.012, 0.06, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
  float coat = vCarReflection > 0.0 ? 0.16 + 0.8 * rim : paint * (0.045 + 0.5 * rim);
  // rovná nástavba by hladkým lakem ukázala okna z mapy odlesků jako ostré obdélníky, proto má lak odlesk rozmazaný a sklo ostrý
  gl_FragColor.rgb = mix(gl_FragColor.rgb, getIBLRadiance(geometryViewDir, normal, vCarReflection > 0.0 ? 0.05 : 0.35), coat);
}
#else
gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, vCarReflection);
#endif
#endif
#include <fog_fragment>`);
  };
  mat.customProgramCacheKey = () => key + '|car-glass';
}
