// Palác Žofín: omítka a výzdoba ve vrcholových barvách stávající matné dávky památek.
import * as THREE from 'three';
import type { Collision } from './Collision';
import type { TowerKit } from './towerModels';
import { STAIRS, TERRACE, ZOFIN, zofinLocal, zofinTerraceFloor } from './zofinLayout';

const OCHRE = '#e6cc80', CREAM = '#fff0d3', SHADOW = '#c9ad72';
const BASE = '#a69a86', COPPER = '#699a8d', GLASS = '#3d4545', FRAME = '#c8c0a9';
const rect = (l: number, r: number, n: number, s: number) => [l, n, r, n, r, s, l, s];

type Point = [number, number];

/** Plošné detaily v lokálním líci stěny, bez neviditelných zadních a bočních trojúhelníků. */
class Facades {
  private readonly colors = new Map<string, number[]>();
  constructor(private readonly k: TowerKit) {}

  face(x: number, z: number, side: number) {
    const a = side * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    const poly = (p: Point[], d: number, col: string) => {
      let out = this.colors.get(col);
      if (!out) this.colors.set(col, out = []);
      // v hrubších úrovních hloubka na dálku centimetry nerozliší, díly před stěnou odstoupí dál
      if (this.k.lod && d >= 0.02) d += 0.2;
      // Všechny útvary jsou konvexní, body jdou v rovině líce proti směru hodinových ručiček.
      const put = ([u, y]: Point) => out.push(x + u * c + d * s, y, z - u * s + d * c);
      for (let i = 1; i < p.length - 1; i++) { put(p[0]); put(p[i]); put(p[i + 1]); }
    };
    const panel = (u: number, w: number, lo: number, hi: number, d: number, col: string) => {
      poly([[u - w / 2, lo], [u + w / 2, lo], [u + w / 2, hi], [u - w / 2, hi]], d, col);
    };
    const arch = (u: number, w: number, lo: number, hi: number, d: number, col: string) => {
      const r = w / 2, p: Point[] = [[u - r, lo], [u + r, lo]];
      for (let i = 0; i <= 6; i++) p.push([u + r * Math.cos(i * Math.PI / 6), hi - r + r * Math.sin(i * Math.PI / 6)]);
      poly(p, d, col);
    };
    const window = (u: number, y: number, w: number, h: number, arched = true) => {
      if (this.k.lod) { panel(u, w, y, y + h, 0.045, GLASS); return; }
      const shape = arched ? arch : panel;
      shape(u, w + 0.31, y - 0.1, y + h + 0.18, 0.045, CREAM);
      shape(u, w, y, y + h, 0.085, GLASS);
      panel(u, w + 0.43, y - 0.17, y - 0.06, 0.10, CREAM);
      panel(u, 0.085, y, y + h - 0.045, 0.12, FRAME);
      panel(u, w, y + h * 0.66, y + h * 0.66 + 0.075, 0.12, FRAME);
      if (h > 3.5) for (const sign of [-1, 1]) panel(u + sign * w * 0.26, 0.06, y, y + h - w * 0.49, 0.12, FRAME);
    };
    return { panel, poly, window };
  }

  finish() {
    for (const [col, pos] of this.colors) {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      this.k.add(g, col);
    }
  }
}

export function setZofinFloor(collision: Collision, origin: number) {
  const crownAt = collision.crownAt;
  const top = origin + TERRACE.height;
  collision.crownAt = (x, z, hint) => {
    // Mimo ostrov nepřepočítávat rámec (groundAt je horká cesta pro chodce a provoz).
    if (Math.abs(x - ZOFIN.c[0]) < 22 && z > ZOFIN.c[1] + 15 && z < ZOFIN.c[1] + 26) {
      const [u, v] = zofinLocal(x, z), y = zofinTerraceFloor(u, v, top);
      if (y !== undefined && y <= hint + 1.2) return y;
    }
    return crownAt?.(x, z, hint);
  };
}

export function zofin(k: TowerKit) {
  const f = new Facades(k);
  const block = (l: number, r: number, n: number, s: number, h: number, bands: number[] = []) => {
    const x = (l + r) / 2, z = (n + s) / 2, w = r - l, d = s - n;
    k.box(x, z, w, d, -k.under, h, OCHRE);
    k.wall(rect(l, r, n, s), h);
    k.box(x, z, w + 0.47, d + 0.47, h - 0.31, h + 0.12, CREAM);
    if (!k.lod) for (const y of bands) k.box(x, z, w + 0.17, d + 0.17, y - 0.12, y + 0.12, CREAM);
  };
  // Souvislé nízké křídlo, nad ním velký sál a západní dvojice nárožních rizalitů.
  block(-16.02, 16, -11.3, 11.3, 16.6);
  block(9.8, 17.42, -21.8, 17.55, 8.67, [0.85, 3.95]);
  block(9.8, 16.65, 10.96, 17.62, 15.62, [11.1]);
  block(-16.73, 9.79, -18.35, -11.23, 8.56, [0.85, 3.95]);
  block(-22.8, 9.68, -21.65, -17.25, 4.12);
  block(-15.84, 9.79, 10.92, 17.61, 8.48, [0.85, 3.95]);
  for (const [x, z] of [[-18.96, -12.45], [-18.57, 2.96]]) {
    block(x - 2.44, x + 3.05, z - 2.43, z + 2.43, 17.14, [4.1, 9.65, 12.35]);
    k.box(x + 0.2, z, 4.82, 4.3, 17.2, 18.1, OCHRE);
    k.box(x + 0.2, z, 4.95, 4.44, 18.1, 18.25, COPPER);
  }
  block(-21.0, -15.9, -10.02, 0.53, 13.4, [4.1, 9.65]);
  block(-27.48, -20.95, -14.7, 5.34, 3.89);
  // Plochá střešní deska za římsou, nad ní nízké měděné valby doložené na fotografiích.
  const copper = k.box(0, 0, 31.7, 22.25, 16.72, 17.04, COPPER).material;
  // Patinovaný plech ponechat v téže matné dávce jako fasády.
  k.hipRoof(-0.2, 0.1, 31.62, 22.1, 12, 17, 20.25, COPPER).material = copper;
  k.hipRoof(-4.83, -14.82, 22, 6.7, 15.1, 8.69, 10.15, COPPER).material = copper;
  k.hipRoof(-18.43, -4.7, 5.55, 10.9, 2.6, 13.52, 15.7, COPPER, true).material = copper;
  for (const x of [-5.7, 5.3]) k.box(x, 0, 0.095, 0.095, 20.22, 21.6, CREAM);
  k.box(13.45, -14, 7.6, 15.5, 8.79, 9.04, COPPER);
  k.box(13.26, 14.3, 6.7, 6.55, 15.74, 15.96, COPPER);

  const { left, right, back, front } = TERRACE;
  const y = TERRACE.height, w = right - left, cx = (left + right) / 2;
  k.box(cx, (back + front) / 2, w, front - back, -k.under, y, BASE);
  const balustrade = (x: number, z: number, side: number, len: number, lo: number, count: number) => {
    const edge = f.face(x, z, side);
    const across = side % 2 === 0;
    k.box(x, z, across ? len : 0.32, across ? 0.32 : len, lo + 0.74, lo + 0.91, CREAM);
    if (k.lod === 1) edge.panel(0, len, lo, lo + 0.75, 0.03, CREAM);
    if (!k.lod) {
      for (let i = 0; i < count; i++) {
        const u = len * ((i + 0.5) / count - 0.5);
        // Tvar kuželky ve dvou kolmých rovinách a z obou stran, místo otáčeného 3D profilu.
        const bx = across ? x + u : x, bz = across ? z : z + u;
        for (let s = 0; s < 4; s++) {
          const b = f.face(bx, bz, s);
          b.poly([[-0.105, lo], [0.105, lo], [0.06, lo + 0.74], [-0.06, lo + 0.74]], 0.015, CREAM);
        }
      }
    }
  };
  if (k.lod < 2) {
    balustrade(cx, front, 0, w, y, 44);
    for (const sign of [-1, 1]) balustrade(cx + sign * (w / 2 - 0.17), (back + front) / 2, sign, front - back, y, 9);
  }

  // Sokl z úrovně zahrady tvoří souvislou stěnu, balustráda nad ním chrání hranu ochozu.
  k.wall(rect(left, right, back, front), y - 0.02);
  const rail = 0.16;
  k.wall(rect(left, right, front - rail, front), y + 0.89);
  k.wall(rect(left, left + rail, back, front), y + 0.89);
  k.wall(rect(right - rail, right, back, front), y + 0.89);
  for (const x of STAIRS.centers) {
    if (!k.lod) for (let i = 0; i < STAIRS.steps; i++) {
      const d = (STAIRS.end - back) / STAIRS.steps, z = back + (i + 0.5) * d;
      k.box(x, z, 2 * STAIRS.halfWidth, d, y, y + STAIRS.rise * (1 - i / STAIRS.steps), BASE);
    }
    const length = Math.hypot(STAIRS.end - back, STAIRS.rise);
    for (const side of [-1, 1]) {
      const railX = x + side * (STAIRS.halfWidth + 0.095);
      if (!k.lod) {
        k.add(new THREE.BoxGeometry(0.19, 0.12, length)
          .rotateX(Math.atan2(STAIRS.rise, STAIRS.end - back))
          .translate(railX, y + 0.89, (back + STAIRS.end) / 2), CREAM);
        k.box(railX, STAIRS.end - 0.08, 0.19, 0.21, y, y + 0.88, CREAM);
      }
      k.wall(rect(railX - 0.095, railX + 0.095, back, STAIRS.end), y + 0.87);
    }
  }

  // Severní portikus: čtyři hranaté pilíře a tři otevřené oblouky pod balkonem.
  const pillars = [-4.18, -0.69, 2.8, 6.29], post = 0.72, porticoZ = -26.28;
  k.box(1.05, -23.98, 11.25, 5.04, 3.76, 4.15, CREAM);
  for (const x of pillars) {
    k.box(x, porticoZ, post, post, -k.under, 3.78, CREAM);
    k.wall(rect(x - post / 2, x + post / 2, porticoZ - post / 2, porticoZ + post / 2), 3.78);
  }
  if (!k.lod) {
    const n = f.face(0, porticoZ - post / 2, 2), s = f.face(0, porticoZ + post / 2, 0);
    const soffit: number[] = [], z0 = porticoZ - post / 2, z1 = porticoZ + post / 2;
    for (let i = 1; i < pillars.length; i++) {
      const u = (pillars[i] + pillars[i - 1]) / 2, r = (pillars[i] - pillars[i - 1] - post) / 2;
      for (let j = 0; j < 6; j++) {
        const a = Math.PI * j / 6, b = Math.PI * (j + 1) / 6;
        const x1 = u + r * Math.cos(a), x0 = u + r * Math.cos(b);
        const y1 = 2.62 + 1.15 * Math.sin(a), y0 = 2.62 + 1.15 * Math.sin(b);
        s.poly([[x0, y0], [x1, y1], [x1, 3.8], [x0, 3.8]], 0, CREAM);
        n.poly([[-x1, y1], [-x0, y0], [-x0, 3.8], [-x1, 3.8]], 0, CREAM);
        soffit.push(x0, y0, z0, x1, y1, z0, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y0, z1);
      }
    }
    const archDepth = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(soffit, 3));
    archDepth.computeVertexNormals();
    k.add(archDepth, CREAM);
  }
  if (k.lod < 2) {
    balustrade(1.05, -26.4, 2, 11, 4.15, 16);
    balustrade(-20.9, -4.7, -1, 10.4, 13.5, 12);
    balustrade(-23.1, -8.65, -1, 18.9, 4.02, 20);
  }
  if (k.lod === 2) return;

  // Nábřeží: čtyři velká okna sálu a dvojice na jižním křídle. Na západě vystupuje střední štít.
  const quay = f.face(16, 0, 1), quayLow = f.face(17.42, 0, 1), quaySouth = f.face(16.65, 0, 1);
  for (const z of [-7.3, -2.44, 2.44, 7.3]) quay.window(z, 10.35, 2.47, 5.35);
  for (const z of [-16.1, -13.1]) quaySouth.window(z, 10.35, 1.64, 4.38);
  for (let i = 0; i < 12; i++) {
    const u = -15.68 + i * 3.25;
    quayLow.window(u, 1.08, 1.27, 2.39, false);
    quayLow.window(u, 4.67, 1.48, 3.23);
  }
  const north = f.face(0, -18.35, 2), south = f.face(0, 17.61, 0), hallSouth = f.face(0, 11.3, 0);
  for (const x of [-13.1, -8.9, -4.55, 0, 4.55, 8.85, 13.1]) {
    if (x > -9) north.window(x, 4.53, 1.85, 3.27);
    if (x < 9.7) {
      const door = STAIRS.centers.some(center => center === x);
      const base = door ? y + STAIRS.rise : y + 0.6;
      south.window(x, base, 1.75, 7.72 - base);
    }
    hallSouth.window(x, 10.3, 1.86, 5.28);
  }
  const gardenFront = f.face(cx, front, 0);
  for (let i = -4; i <= 4; i++) gardenFront.panel(i * 3.3, 1.75, 0.48, 3.12, 0.045, GLASS);
  const entrance = f.face(0, -21.65, 2);
  for (const x of [-5.0, -1.05, 2.7, 6.25, 10.1, 13.8, 17.5, 21.1]) entrance.window(x, 0.6, 1.55, 2.9, false);
  const west = f.face(-21, -4.75, -1);
  for (const u of [-3.35, 0, 3.35]) {
    west.window(u, 4.51, 2.37, 4.32);
    west.window(u, 10.17, 2.28, 2.57);
  }
  west.poly([[-5.58, 13.22], [5.58, 13.22], [0, 15.8]], 0.055, CREAM);
  west.poly([[-4.5, 13.47], [4.5, 13.47], [0, 15.35]], 0.07, OCHRE);
  const westLow = f.face(-27.48, -4.68, -1);
  for (const u of [-8, -4.8, -1.6, 1.6, 4.8, 8]) westLow.window(u, 0.66, 1.5, 2.6, false);
  const hallNorth = f.face(0, -11.3, 2);
  for (const u of [-11.5, -7, -2.4, 2.4, 7, 11.5]) hallNorth.window(u, 10.8, 1.83, 4.86);
  if (!k.lod) {
    for (const u of [-10.2, -4.85, 0, 4.85, 10.2]) {
      quay.panel(u, 0.36, 9.78, 16.05, 0.07, CREAM);
      quay.panel(u, 0.59, 15.68, 16.08, 0.095, CREAM);
    }
    for (const u of [-11.4, 11.4]) {
      // Stylizované kartuše, bez kopie novodobých desek či reliéfů.
      quay.poly([[u-0.42, 13.28], [u+0.42, 13.28], [u+0.48, 14.16], [u, 14.52], [u-0.48, 14.16]], 0.09, CREAM);
      quay.panel(u, 0.45, 13.54, 14.13, 0.105, SHADOW);
    }
    for (const [v, lo, hi] of [[quayLow, 1.2, 3.8], [quayLow, 4.7, 8.17], [westLow, 0.75, 3.65]] as const) {
      // Spáry bosáže po kratších úsecích mezi okny (bez překreslení rámů a skel).
      const river = v === quayLow, count = river ? 13 : 7, step = river ? 3.25 : 3.2;
      for (let i = 0; i < count; i++) for (let yy = lo; yy < hi; yy += 0.61) {
        const u = (river ? -17.3 : -9.6) + i * step;
        v.panel(u, river ? 1.46 : 1.34, yy, yy + 0.055, 0.025, SHADOW);
      }
    }
    const crest = f.face(0, 0, 0);
    crest.panel(0, 10.9, 20.37, 20.45, 0.05, BASE);
    for (let i = -10; i <= 10; i++) crest.panel(i * 0.5, 0.065, 20.25, 20.83, 0.05, BASE);
  }
  f.finish();
}
