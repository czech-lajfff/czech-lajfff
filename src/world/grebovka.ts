// Havlíčkovy sady (Grébovka, #1123): viniční altán (Antonín Barvitius a Josef Schulz, po roce 1871) a umělá jeskyně
// s kašnou, jejíž sochu vytvořil Bohuslav Schnirch (1875). Obojí je historické volné dílo.
//
// Poloha, půdorysy a natočení podle OSM (altán 28253095, jeskyně 341324473, nádrž 211273222, socha 3485256721),
// členění a výšky odhadnuté z fotografií na Wikimedia Commons (kategorie „Viniční altán (Havlíčkovy sady)“ a „Neptune
// fountain in Havlíčkovy sady“); fotografie v repu nejsou.
//
// Altán: +x k východu, +z po svahu k jihu, y = 0 cesta pod altánem. Horní pavilon má zděný spodek a otevřenou halu,
// do které se vchází od severu v úrovni svahu; dolní pavilon stojí na kamenné terase nad vinicí a z obou stran
// k němu přiléhá pergola. Jeskyně: +z od jeskyně ke kašně, +x k severovýchodu, y = 0 hladina terénu u kašny.
import * as THREE from 'three';
import { mergeGeos } from './Bridges';
import { WARRIOR, figure, statuePose } from './monumentModels';
import type { TowerKit } from './towerModels';

const WOOD = '#74492c', CARVED = '#8d5a37', PLASTER = '#e3d6b6', SLATE = '#4b4e53', STONE = '#8c8576', BRICK = '#a2553b', TILE = '#b9a58c';

const rect = (cx: number, cz: number, w: number, d: number): number[] =>
  [cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, cx - w / 2, cz + d / 2];

type P2 = readonly [number, number];

/** sbírka drobných hranolů jedné barvy (sloupky, latě) */
class Sticks {
  private geos: THREE.BufferGeometry[] = [];
  constructor(private k: TowerKit, private color: string) {}
  box(x: number, y: number, z: number, w: number, h: number, d: number, rotY = 0): void {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rotY) g.rotateY(rotY);
    this.geos.push(g.translate(x, y, z));
  }
  /** lať mezi dvěma body */
  bar(a: THREE.Vector3, b: THREE.Vector3, t: number): void {
    const d = b.clone().sub(a);
    const g = new THREE.BoxGeometry(t, d.length(), t);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    this.geos.push(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
  }
  done(): void { if (this.geos.length) this.k.add(mergeGeos(this.geos), this.color); }
}

/** pole mezi sloupy: zábradlí dole a prolamovaný vlys nahoře; z dálky plné pásy */
function bays(k: TowerKit, points: readonly P2[], y0: number, y1: number, open: readonly number[] = []): void {
  const posts = new Sticks(k, WOOD), rails = new Sticks(k, CARVED);
  const seen = new Set<string>();
  points.forEach(([x, z], i) => {
    const key = `${x}|${z}`;
    if (!seen.has(key)) {
      seen.add(key);
      posts.box(x, (y0 + y1) / 2, z, 0.17, y1 - y0, 0.17);
      if (!k.lod) posts.box(x, y1 - 0.95, z, 0.27, 0.14, 0.27);
    }
    if (!i) return;
    const [ax, az] = points[i - 1], len = Math.hypot(x - ax, z - az), rot = -Math.atan2(z - az, x - ax);
    const cx = (x + ax) / 2, cz = (z + az) / 2;
    const at = (u: number, y: number) => new THREE.Vector3(ax + (x - ax) * u, y, az + (z - az) * u);
    if (k.lod) {
      if (k.lod === 1 && !open.includes(i)) rails.box(cx, y0 + 0.5, cz, len, 0.8, 0.05, rot);
      rails.box(cx, y1 - 0.35, cz, len, 0.5, 0.05, rot);
      return;
    }
    if (!open.includes(i)) {
      rails.box(cx, y0 + 0.98, cz, len, 0.08, 0.12, rot);
      rails.box(cx, y0 + 0.14, cz, len, 0.07, 0.08, rot);
      const n = Math.max(2, Math.round(len / 0.24));
      for (let j = 1; j < n; j++) { const p = at(j / n, y0 + 0.56); rails.box(p.x, p.y, p.z, 0.1, 0.78, 0.035, rot); }
    }
    // vyřezávaný vlys pod okapem a náběhy sloupů
    rails.box(cx, y1 - 0.06, cz, len, 0.12, 0.12, rot);
    rails.box(cx, y1 - 0.62, cz, len, 0.07, 0.08, rot);
    rails.bar(at(0.08, y1 - 0.58), at(0.92, y1 - 0.12), 0.05);
    rails.bar(at(0.92, y1 - 0.58), at(0.08, y1 - 0.12), 0.05);
    const brace = Math.min(0.42, len * 0.3) / len;
    rails.bar(at(0.02, y1 - 1.1), at(brace, y1 - 0.64), 0.07);
    rails.bar(at(0.98, y1 - 1.1), at(1 - brace, y1 - 0.64), 0.07);
  });
  posts.done(); rails.done();
}

/** sedlová střecha s hřebenem podél x (alongX) nebo z, délka len, rozpětí w */
function gable(k: TowerKit, cx: number, cz: number, len: number, w: number, y0: number, y1: number, alongX: boolean): void {
  const t = 0.14;
  const chevron = new THREE.Shape([[-w / 2, y0], [0, y1], [w / 2, y0], [w / 2, y0 + t], [0, y1 + t], [-w / 2, y0 + t]].map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(chevron, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2);
  if (alongX) g.rotateY(Math.PI / 2);
  k.add(g.translate(cx, 0, cz), SLATE);
  // prkenný štít kousek pod okapem a řezaný lem
  for (const s of [-1, 1]) {
    const face = new THREE.ExtrudeGeometry(new THREE.Shape([[-w * 0.4, y0 + 0.1], [w * 0.4, y0 + 0.1], [0, y1 - (y1 - y0) * 0.12]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.06, bevelEnabled: false })
      .translate(0, 0, s * (len / 2 - 0.55));
    if (alongX) face.rotateY(Math.PI / 2);
    k.add(face.translate(cx, 0, cz), CARVED);
    if (k.lod) continue;
    const trim = new Sticks(k, CARVED), slope = Math.hypot(w / 2, y1 - y0), n = Math.round(slope / 0.3);
    for (const side of [-1, 1]) for (let i = 0; i <= n; i++) {
      const u = side * (w / 2) * (1 - i / n), y = y0 + (y1 - y0) * (i / n) - 0.08, v = s * (len / 2 + 0.02);
      trim.box(alongX ? cx + v : cx + u, y, alongX ? cz + u : cz + v, alongX ? 0.05 : 0.18, 0.26, alongX ? 0.18 : 0.05);
    }
    trim.done();
    const ex = alongX ? cx + s * len / 2 : cx, ez = alongX ? cz : cz + s * len / 2;
    k.add(new THREE.ConeGeometry(0.09, 0.7, 5).translate(ex, y1 + 0.4, ez), CARVED);
  }
}

/** podlaha horní haly a dolní terasy (m nad cestou) */
export const PAVILION = { hall: 3.72, terrace: 0.1, w: 6.9, d: 10.9 } as const;

export function vineyardPavilion(k: TowerKit): void {
  const { hall, terrace, w, d } = PAVILION, hw = w / 2, hd = d / 2, eaves = hall + 3.45;
  // zděný spodek s okny, dřevěný strop a dlažba haly
  k.box(0, 0, w, d, -k.under, hall - 0.3, PLASTER);
  k.box(0, 0, w + 0.36, d + 0.36, hall - 0.3, hall - 0.02, WOOD);
  k.box(0, 0, w, d, hall - 0.02, hall, TILE);
  if (k.lod < 2) {
    for (const x of [-1.9, 0.2, 2]) { k.box(x, hd, 1.1, 0.1, 0.95, 2.45, '#efe9dc'); k.box(x, hd, 0.9, 0.14, 1.05, 2.35, '#2b2a29'); }
    for (const s of [-1, 1]) for (const z of [-0.5, 3.4]) { k.box(s * hw, z, 0.1, 1.1, 0.95, 2.45, '#efe9dc'); k.box(s * hw, z, 0.14, 0.9, 1.05, 2.35, '#2b2a29'); }
  }

  // hala: sloupy po obvodu, uprostřed delších stran předsazené lodžie se štítem
  const bay = 1.95, out = 1.05;
  for (const s of [-1, 1]) {
    const X = s * hw, O = s * (hw + out);
    k.box(s * (hw + out / 2), 0, out + 0.2, 2 * bay + 0.2, hall - 0.3, hall, WOOD);
    if (!k.lod) for (const z of [-bay, bay]) k.add(new THREE.ConeGeometry(0.34, 1.1, 4).rotateX(Math.PI).translate(s * (hw + 0.45), hall - 0.85, z), CARVED);
    bays(k, [[X, -hd], [X, -3.7], [X, -bay]], hall, eaves);
    bays(k, [[X, bay], [X, 3.7], [X, hd]], hall, eaves);
    bays(k, [[X, -bay], [O, -bay], [O, -0.65], [O, 0.65], [O, bay], [X, bay]], hall, eaves);
  }
  // severní vchod v úrovni svahu má prostřední pole volné
  bays(k, [[-hw, -hd], [-1.15, -hd], [1.15, -hd], [hw, -hd]], hall, eaves, [2]);
  bays(k, [[-hw, hd], [-1.7, hd], [0, hd], [1.7, hd], [hw, hd]], hall, eaves);
  k.hipRoof(0, 0, w + 2, d + 2, d - w + 1.2, eaves, eaves + 1.75, SLATE, true, 0);
  k.box(0, 0, w + 1.9, d + 1.9, eaves - 0.06, eaves - 0.01, CARVED); // prkenný strop
  gable(k, 0, 0, w + 2 * out + 1.5, 2 * bay + 1.7, eaves - 0.1, eaves + 1.65, true);
  for (const z of [-2.6, 2.6]) k.add(new THREE.ConeGeometry(0.06, 1.5, 5).translate(0, eaves + 2.4, z), SLATE);

  // terasa dolního pavilonu: kámen s cihelnými pilíři
  const tz = 9.1, td = 3.9, tw = 15.2;
  k.box(0, tz, tw, td, -k.under - 0.5, terrace - 0.12, STONE);
  k.box(0, tz, tw + 0.2, td + 0.2, terrace - 0.12, terrace, TILE);
  for (const x of [-7.3, -3.4, 3.4, 7.3]) k.box(x, tz + td / 2, 0.8, 0.22, -k.under - 0.5, terrace - 0.12, BRICK);
  // předsazený balkon na konzolách
  k.box(0, tz + td / 2 + 0.5, 5, 1.1, terrace - 0.3, terrace, STONE);
  if (!k.lod) for (const x of [-2, -0.7, 0.7, 2]) k.box(x, tz + td / 2 + 0.4, 0.35, 0.8, terrace - 0.85, terrace - 0.3, TILE);
  const lz0 = tz - td / 2 + 0.15, lz1 = tz + td / 2 + 0.95, top = terrace + 3.1;
  bays(k, [[-2.6, lz0], [-2.6, tz], [-2.6, lz1 - 1], [-2.4, lz1], [-0.85, lz1], [0.85, lz1], [2.4, lz1], [2.6, lz1 - 1], [2.6, tz], [2.6, lz0]], terrace, top, [1, 2, 8, 9]);
  gable(k, 0, (lz0 + lz1) / 2, lz1 - lz0 + 1.5, 6.8, top, top + 1.45, false);
  gable(k, 0, tz - 0.3, 7.4, 3.6, top - 0.05, top + 1, true);

  // pergoly po obou stranách
  const pergola = new Sticks(k, WOOD), rail = new Sticks(k, CARVED);
  for (const s of [-1, 1]) {
    for (const x of [3.6, 5.5, 7.4]) for (const z of [lz0, tz + td / 2 - 0.15]) pergola.box(s * x, terrace + 1.25, z, 0.14, 2.5, 0.14);
    for (const z of [lz0, tz + td / 2 - 0.15]) pergola.box(s * 5.3, terrace + 2.55, z, 4.8, 0.14, 0.1);
    if (k.lod < 2) for (let x = 3.1; x < 7.8; x += k.lod ? 0.9 : 0.45) pergola.box(s * x, terrace + 2.66, tz, 0.07, 0.1, td + 0.7);
    const zr = tz + td / 2 - 0.15;
    for (const y of [0.35, 0.95]) {
      rail.box(s * 5.1, terrace + y, zr, 4.7, 0.08, 0.08);
      rail.box(s * 7.4, terrace + y, tz, 0.08, 0.08, td - 0.3);
    }
    if (!k.lod) for (const [a, b] of [[2.7, 3.6], [3.6, 5.5], [5.5, 7.4]]) {
      rail.bar(new THREE.Vector3(s * a, terrace + 0.35, zr), new THREE.Vector3(s * b, terrace + 0.95, zr), 0.06);
      rail.bar(new THREE.Vector3(s * b, terrace + 0.35, zr), new THREE.Vector3(s * a, terrace + 0.95, zr), 0.06);
    }
  }
  pergola.done(); rail.done();
  if (!k.lod) for (const s of [-1, 1]) for (const x of [4.5, 6.4]) {
    k.box(s * x, tz + 0.1, 0.9, 0.75, terrace + 0.7, terrace + 0.76, CARVED);
    k.box(s * x, tz + 0.1, 0.1, 0.1, terrace, terrace + 0.7, WOOD);
    for (const dz of [-0.75, 0.95]) k.box(s * x, tz + dz, 0.9, 0.3, terrace + 0.4, terrace + 0.46, CARVED);
  }

  // Kolize: hala je dutá, její zábradlí drží i chodce pod altánem. Severní pole a vstup na terasu jsou volné.
  const wallTop = hall + 1.02, o = hw + out;
  for (const s of [-1, 1]) {
    k.wall(rect(s * hw, -(hd + bay) / 2, 0.16, hd - bay), wallTop);
    k.wall(rect(s * hw, (hd + bay) / 2, 0.16, hd - bay), wallTop);
    k.wall(rect(s * o, 0, 0.16, 2 * bay), wallTop);
    for (const z of [-bay, bay]) k.wall(rect(s * (hw + out / 2), z, out, 0.16), wallTop);
    k.wall(rect(s * (hw + 1.15) / 2, -hd, hw - 1.15, 0.16), wallTop);
    k.wall(rect(s * (tw / 2 - 0.1), tz, 0.2, td), terrace + 1);
    k.wall(rect(s * (tw / 2 + 2.6) / 2, tz + td / 2 - 0.1, tw / 2 - 2.6, 0.2), terrace + 1);
    k.wall(rect(s * 2.55, tz + td / 2 + 0.45, 0.2, 1.1), terrace + 1);
  }
  k.wall(rect(0, hd, w, 0.16), wallTop);
  k.wall(rect(0, lz1, 5.1, 0.2), terrace + 1);
  k.floor(rect(0, 0, w, d), hall);
  for (const s of [-1, 1]) k.floor(rect(s * (hw + out / 2), 0, out, 2 * bay), hall);
  k.floor(rect(0, tz, tw, td), terrace);
  k.floor(rect(0, tz + td / 2 + 0.5, 5, 1.1), terrace);
}

// ---------- umělá jeskyně a kašna ----------

const SAND = '#cbb893', TRIM = '#ddcfae', DARK = '#2a2622', ROCK = ['#8f8674', '#7b7364', '#a1977f', '#6d675b'] as const, FIGURE = '#a8916a', WATER = '#5f7d70';
export const GROTTO = { court: 1.6, gallery: 5.2, front: -0.5, back: -7.4, half: 5.3, wing: 9.2, basin: 2.9 } as const;

/**
 * Skalisko kolem jeskyně jako jedna zvrásněná plocha: líc od paty nahoru, rozeklaný hřeben a svah dozadu. Vede do U
 * podél levého křídla, zadní stěny a pravého křídla; u ústí jeskyně ustupuje za kamenný oblouk.
 */
function rocks(k: TowerKit): void {
  const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const smooth = (a: number, b: number) => {
    const i = Math.floor(a), j = Math.floor(b), f = a - i, g = b - j;
    return (hash(i, j) * (1 - f) + hash(i + 1, j) * f) * (1 - g) + (hash(i, j + 1) * (1 - f) + hash(i + 1, j + 1) * f) * g;
  };
  // osa líce: [x, z] a výška hřebene
  const line: [number, number, number][] = [[-10.4, -1.6, 0.8], [-9.9, -6, 6.6], [-9.6, -10.6, 9.4], [-6, -11.6, 10.6], [0, -11.6, 9.9], [6, -11.6, 10.8], [9.6, -10.6, 9.2], [9.9, -6, 6.4], [10.4, -1.6, 0.6]];
  const lengths = [0];
  for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = lengths[lengths.length - 1], step = [0.55, 1.1, 2.6][k.lod] ?? 2.6, cols = Math.round(total / step), up = [7, 4, 2][k.lod] ?? 2;
  const point = (c: number, r: number): THREE.Vector3 => {
    const s = c / cols * total;
    let i = 1; while (i < line.length - 1 && lengths[i] < s) i++;
    const a = line[i - 1], b = line[i], f = (s - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l; // do dvora
    const x = a[0] + dx * f, z = a[1] + dz * f;
    // hřeben: svislé pilíře různé výšky; stejný šum ve všech úrovních, silueta se při přepnutí nemění
    const crest = a[2] + (b[2] - a[2]) * f + (smooth(s * 0.8, 3) - 0.5) * 2.6 + (k.lod ? 0 : (hash(c, 9) - 0.5) * 0.7);
    const base = Math.min(crest - 1.5, Math.abs(x) < 9 ? GROTTO.gallery - 0.2 : -1);
    if (r > up) { // svah za hřebenem
      const back = k.lod < 2 ? r - up : 1 + (r - up - 1) * 1.5; // stejný dosah svahu i s méně řadami
      // na koncích u křídel se svah zužuje do země, jinak by zepředu trčel do stran jako plachta
      const taper = 0.25 + 0.75 * Math.min(1, Math.min(s, total - s) / 5);
      const lump = (smooth(s * 0.7, back * 1.7 + 40) - 0.5) * 1.5;
      return new THREE.Vector3(x - nx * back * 1.5 * taper, crest - back * back * 0.55 + lump, z - nz * back * 1.5 * taper);
    }
    const v = r / up, y = base + (crest - base) * v;
    const mouth = Math.abs(x) < 2.5 && z < -11 && y < 9;
    const bulge = mouth ? -0.4 : (smooth(s * 0.9, y * 0.55) * 1.5 + (k.lod ? 0 : hash(c, r) * 0.45)) * (1 - v * 0.45) - 0.2;
    return new THREE.Vector3(x + nx * bulge, y, z + nz * bulge);
  };
  const rows = up + (k.lod < 2 ? 4 : 3), grid = Array.from({ length: cols + 1 }, (_, c) => Array.from({ length: rows + 1 }, (_, r) => point(c, r)));
  const byColor = ROCK.map(() => [] as number[]);
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const a = grid[c][r], b = grid[c + 1][r], d = grid[c + 1][r + 1], e = grid[c][r + 1];
    const out = byColor[Math.floor(smooth(c * step * 0.7, r * 7 / up * 0.6 + 20) * 3.99)];
    for (const p of (c + r) % 2 ? [a, b, d, a, d, e] : [a, b, e, b, d, e]) out.push(p.x, p.y, p.z);
  }
  byColor.forEach((pos, i) => {
    if (!pos.length) return;
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    k.add(g, ROCK[i]);
  });
}

/** balustráda s kuželkami podél osy x nebo z */
function balustrade(k: TowerKit, x0: number, z0: number, x1: number, z1: number, y: number): void {
  const len = Math.hypot(x1 - x0, z1 - z0), rot = -Math.atan2(z1 - z0, x1 - x0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const s = new Sticks(k, TRIM);
  s.box(cx, y + 0.08, cz, len, 0.16, 0.3, rot);
  s.box(cx, y + 0.86, cz, len, 0.14, 0.32, rot);
  if (k.lod === 1) s.box(cx, y + 0.47, cz, len, 0.64, 0.08, rot);
  if (k.lod === 0) {
    const n = Math.max(1, Math.round(len / 0.34));
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * u;
      s.box(x, y + 0.34, z, 0.17, 0.36, 0.17, rot);
      s.box(x, y + 0.65, z, 0.1, 0.28, 0.1, rot);
    }
  }
  for (const [x, z] of [[x0, z0], [x1, z1]]) s.box(x, y + 0.5, z, 0.42, 1, 0.42);
  s.done();
}

export function grotto(k: TowerKit): void {
  const { court, gallery, front, back, half, wing, basin } = GROTTO;
  // dvůr s dlažbou a schody po stranách nádrže
  k.box(0, (front + back) / 2 - 0.5, 2 * half, front - back + 1, -k.under, court, SAND);
  if (!k.lod) {
    k.box(0, -2.4, 3.6, 2, court, court + 0.012, '#9a8a80');
    k.box(0, -2.4, 3.2, 1.6, court + 0.012, court + 0.02, '#d3c9b8');
    for (const s of [-1, 1]) {
      k.box(s * 3.7, -2.4, 2.2, 2, court, court + 0.012, '#8b8a88');
      k.box(s * 3.7, -2.4, 1.9, 1.7, court + 0.012, court + 0.02, '#d3c9b8');
      k.add(new THREE.RingGeometry(0.4, 0.62, 20).rotateX(-Math.PI / 2).translate(s * 3.7, court + 0.03, -2.4), '#96705f');
    }
  }
  const steps = 5;
  for (const s of [-1, 1]) for (let i = 1; i < steps; i++) {
    const y = court * (1 - i / steps), z = front + (i - 0.5) * 0.36;
    k.box(s * (half + basin + 0.5) / 2, z, half - basin - 0.5, 0.36, -k.under, y, TRIM);
    k.floor(rect(s * (half + basin + 0.5) / 2, z, half - basin - 0.5, 0.36), y);
  }
  balustrade(k, -basin - 0.3, front + 0.15, basin + 0.3, front + 0.15, court);

  // nádrž: rovná strana u dvora, půlkruh do parku
  const arc = k.lod ? 8 : 16, depth = 4.7;
  const pool = (n: number, half: number, z0: number, reach: number) => {
    const p = [-half, z0, half, z0];
    for (let i = 0; i <= n; i++) { const a = Math.PI * i / n; p.push(half * Math.cos(a), depth + reach * Math.sin(a)); }
    return p;
  };
  const rim = pool(arc, basin, front + 0.2, basin);
  const inner = rim.map((v, i) => i % 2 ? depth / 2 + (v - depth / 2) * 0.93 : v * 0.9);
  // nižší stupeň kolem nádrže: park klesá od dvora o víc než metr, stupeň zakryje i okraj vodní plochy z mapy (211273222)
  k.poly(pool(arc, 3.5, 2, 4.4), -k.under, -0.55, TRIM);
  // kolize se s úrovní detailu nemění
  k.wall(pool(8, 3.5, 2, 4.4), -0.55);
  k.poly(rim, -k.under, 0.06, SAND);
  k.poly(inner, 0.06, 0.09, WATER);
  if (k.lod < 2) {
    const edge = new Sticks(k, TRIM), n = rim.length / 2;
    for (let i = 1; i < n; i++) {
      const ax = rim[i * 2], az = rim[i * 2 + 1], j = (i + 1) % n, bx = rim[j * 2], bz = rim[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len > 0.05) edge.box((ax + bx) / 2, 0.2, (az + bz) / 2, len + 0.12, 0.42, 0.34, -Math.atan2(bz - az, bx - ax));
    }
    edge.done();
  }
  k.wall(pool(8, basin, front + 0.2, basin), 0.5);
  // socha: Triton klečí na skále a drží nad hlavou mušli
  const cx = 0.05, cz = 4.6;
  for (const [r, y, h] of k.lod < 2 ? [[1.15, 0.35, 0.6], [0.9, 1, 0.65], [0.68, 1.65, 0.6]] : [[1, 1, 1.4]]) {
    k.add(new THREE.DodecahedronGeometry(1).scale(r, h, r * 0.9).rotateY(y * 2).translate(cx, y, cz), FIGURE);
  }
  figure(k, { arch: WARRIOR, s: 1.05, x: cx, y: 1.55, z: cz, main: true,
    pose: statuePose({ la: [-2.6, -0.7], ra: [-2.6, -0.7], ll: [-1.5, 1.6], rl: [-0.9, 1.7], sit: 1 }) }, FIGURE, 0);
  k.add(new THREE.LatheGeometry([[0, 0], [0.5, 0.1], [0.85, 0.32], [0.95, 0.42], [0.8, 0.38], [0, 0.16]].map(([r, y]) => new THREE.Vector2(r, y)), k.lod ? 7 : 14)
    .translate(cx, 3.35, cz), FIGURE);
  if (!k.lod) for (const [x, z] of [[-1.7, 1.4], [1.7, 1.4], [-2, 5], [2, 5]]) k.add(new THREE.DodecahedronGeometry(0.34).scale(0.8, 1.3, 1).translate(x, 0.45, z), FIGURE);

  // trojice arkád pod ochozem
  const spring = court + 1.65, r = 1.1;
  const wall = new THREE.Shape([[-half, court], [half, court], [half, gallery], [-half, gallery]].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const x of [-3.2, 0, 3.2]) {
    const hole = new THREE.Path();
    hole.moveTo(x - r, court + 0.02); hole.lineTo(x - r, spring);
    hole.absarc(x, spring, r, Math.PI, 0, true);
    hole.lineTo(x + r, court + 0.02); hole.closePath();
    wall.holes.push(hole);
  }
  k.add(new THREE.ExtrudeGeometry(wall, { depth: 0.6, bevelEnabled: false, curveSegments: k.lod ? 4 : 10 }).translate(0, 0, back - 0.6), SAND);
  k.box(0, back - 2.6, 2 * half, 0.2, court, gallery, DARK);
  k.box(0, back - 1.6, 2 * half, 2, court - 0.05, court, '#8b7f6c');
  k.box(0, back - 2.1, 2 * half + 0.3, 3.8, gallery - 0.22, gallery, TRIM);
  k.box(0, back + 0.1, 2 * half, 0.3, gallery - 0.4, gallery - 0.1, TRIM);
  balustrade(k, -half, back, half, back, gallery);

  // boční křídla s lasturami nad vchody
  for (const s of [-1, 1]) {
    const x = s * (half + wing) / 2, w = wing - half;
    k.box(x, -6.4, w, 8.8, -k.under, gallery + 0.6, SAND);
    k.box(x, -6.4, w + 0.4, 9.2, gallery + 0.35, gallery + 0.62, TRIM);
    k.box(x, -1.95, 1.25, 0.12, court, court + 2.3, DARK);
    if (!k.lod) {
      for (const dx of [-0.75, 0.75]) k.box(x + dx, -1.93, 0.22, 0.2, court, court + 2.45, TRIM);
      k.box(x, -1.93, 1.9, 0.26, court + 2.4, court + 2.62, TRIM);
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * (i + 0.5) / 7;
        k.add(new THREE.BoxGeometry(0.17, 0.72, 0.12).translate(0, 0.4, 0).rotateZ(a - Math.PI / 2).translate(x, court + 2.66, -1.92), TRIM);
      }
    }
    k.box(x, -1.5, w + 0.6, 1, -k.under, court, SAND);
    k.floor(rect(x, -1.5, w + 0.6, 1), court);
    balustrade(k, s * half, -2.05, s * wing, -2.05, gallery + 0.6);
    balustrade(k, s * half, -2.05, s * half, back, gallery + 0.6);
    k.wall(rect(x, -6.4, w, 8.8), gallery + 1.6);
  }

  // ústí jeskyně nad ochozem: kamenný oblouk z klenáků a tma za ním
  const mr = 1.75, my = gallery + 1.5;
  const mouth = new THREE.Shape();
  mouth.moveTo(-mr, gallery); mouth.lineTo(-mr, my); mouth.absarc(0, my, mr, Math.PI, 0, true); mouth.lineTo(mr, gallery); mouth.closePath();
  k.add(new THREE.ShapeGeometry(mouth, k.lod ? 5 : 12).translate(0, 0, back - 3.55), DARK);
  if (k.lod < 2) {
    const ring = new Sticks(k, STONE), n = 11;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (i + 0.5) / n, m = mr + 0.32;
      ring.bar(new THREE.Vector3(Math.cos(a) * (m - 0.3), my + Math.sin(a) * (m - 0.3), back - 3.45), new THREE.Vector3(Math.cos(a) * (m + 0.3), my + Math.sin(a) * (m + 0.3), back - 3.45), 0.5);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) ring.box(s * (mr + 0.3), gallery + 0.25 + i * 0.5, back - 3.45, 0.62, 0.46, 0.5);
    ring.done();
  }
  rocks(k);
  // vyhlídková terasa s brankou, na kterou se přichází z ulice
  k.box(0, -17.5, 6.4, 6, 0, 9.4, STONE);
  k.box(0, -17.5, 6.7, 6.3, 9.4, 9.6, TRIM);
  balustrade(k, -3.1, -14.7, 3.1, -14.7, 9.6);
  const gz = -23.1, gy = 7.4;
  for (const s of [-1, 1]) k.box(s * 1.3, gz, 0.8, 1.9, gy - 3, gy + 3.1, SAND);
  k.box(0, gz, 3.4, 1.9, gy + 2.5, gy + 3.1, SAND);
  k.box(0, gz, 3.8, 2.3, gy + 3.1, gy + 3.35, TRIM);
  k.add(new THREE.CylinderGeometry(2.05, 2.05, 2.1, 3).rotateX(Math.PI / 2).rotateZ(Math.PI).scale(0.95, 0.42, 1).translate(0, gy + 3.75, gz), TRIM);
  if (!k.lod) for (const s of [-1, 1]) k.add(new THREE.LatheGeometry([[0.12, 0], [0.12, 0.25], [0.38, 0.5], [0.42, 0.72], [0.34, 0.76]].map(([q, y]) => new THREE.Vector2(q, y)), 10).translate(s * 1.5, gy + 3.35, gz), STONE);
  for (const s of [-1, 1]) k.wall(rect(s * 1.3, gz, 0.8, 1.9), gy + 3.1);

  k.wall(rect(0, (back - 17) / 2, 2 * wing, 17 + back), 11);
  k.wall(rect(0, front + 0.15, 2 * basin + 0.8, 0.3), court + 0.95);
  k.floor(rect(0, (front + back) / 2, 2 * half, front - back), court);
}
