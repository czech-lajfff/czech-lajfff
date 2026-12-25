// Exteriéry Jubilejní výstavy 1891. Celé modely používají matný povrch LandmarkBatches:
// malované železo, vitráže a sklo jsou neprůhledné barvy vrcholů, ne zvláštní průchod.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

type P = [number, number, number];
type Profile = [number, number][];

const STONE = '#dfd1af', TRIM = '#e9dfc3', BASE = '#9b8a76';
const IRON = '#4d6658', DARK_IRON = '#3a5146', GLASS = '#536a71', GOLD = '#bd984d';

/** Dosah od středu stavby v půdorysu. Z ulic v údolí vzdálené siluety zanikají
 * za zástavbou; z vyhlídek nad řekou a z letadla zachováme dálkový model.
 * Výšky jsou ve světové soustavě, kde y=0 je hladina pod Staroměstským jezem.
 */
export function exhibitionViewRange(key: string, cameraY: number): number {
  const high = Math.min(1, Math.max(0, (cameraY - 24) / 46));
  if (key === 'industrialPalace') return 1700 + 2300 * high;
  if (key === 'hanauPavilion') return 750 + 1250 * high;
  return Infinity;
}

function beam(k: TowerKit, a: P, b: P, width: number, color: string): void {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.BoxGeometry(width, d.length(), width);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  k.add(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), color);
}

function surface(k: TowerKit, p: number[], color: string): void {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  k.add(g, color);
}

function quad(k: TowerKit, a: P, b: P, c: P, d: P, color: string): void {
  surface(k, [...a, ...b, ...c, ...a, ...c, ...d], color);
}

/** Barevný pás na fasádě, bez bočních stěn skrytých uvnitř obkladu. */
function facadeStrip(k: TowerKit, x: number, z: number, w: number, y0: number, y1: number, face: number, color: string): void {
  quad(k, [x-face*w/2, y0, z], [x+face*w/2, y0, z], [x+face*w/2, y1, z], [x-face*w/2, y1, z], color);
}

function wall(k: TowerKit, x: number, z: number, w: number, d: number, top: number): void {
  k.walls.push({ p: [x-w/2, z-d/2, x+w/2, z-d/2, x+w/2, z+d/2, x-w/2, z+d/2], top });
}

/** Vzorky eliptické klenby v rovině průčelí, zleva doprava. */
export function vaultProfile(cx: number, half: number, spring: number, rise: number, n: number): Profile {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i === 0 ? -1 : i === n ? 1 : -Math.cos(Math.PI * i / n);
    return [cx + t * half, spring + rise * Math.sqrt(1 - t * t)];
  });
}

/** Profil střechy podél z; konce jsou uzavřené plochou po spodní hranu. */
function roofZ(k: TowerKit, profile: Profile, z0: number, z1: number, bottom: number, color: string, end: string): void {
  for (let i = 1; i < profile.length; i++) {
    const [xa, ya] = profile[i - 1], [xb, yb] = profile[i];
    quad(k, [xa, ya, z0], [xa, ya, z1], [xb, yb, z1], [xb, yb, z0], color);
    quad(k, [xa, bottom, z1], [xb, bottom, z1], [xb, yb, z1], [xa, ya, z1], end);
    quad(k, [xb, bottom, z0], [xa, bottom, z0], [xa, ya, z0], [xb, yb, z0], end);
  }
}

function dome(k: TowerKit, x: number, z: number, profile: Profile, color: string): void {
  const sides = [12, 8, 6][k.lod];
  for (let i = 1; i < profile.length; i++) {
    const [r, y] = profile[i - 1], [rt, yt] = profile[i];
    const g = new THREE.CylinderGeometry(rt, r, yt-y, sides, 1, i !== profile.length-1)
      .rotateY(Math.PI/sides).translate(x, (y+yt)/2, z);
    k.add(g, color);
  }
}

function dial(k: TowerKit, x: number, z: number, y: number, face: number): void {
  const n = k.lod === 0 ? 20 : 10;
  const disk = (r: number, depth: number, color: string) => {
    const g = new THREE.CircleGeometry(r, n);
    if (face < 0) g.rotateY(Math.PI);
    k.add(g.translate(x, y, z + face * depth), color);
  };
  disk(1.47, 0, GOLD);
  disk(1.27, 0.025, '#88b6b9');
  if (k.lod > 1) return;
  for (let i = 0; i < 12; i++) {
    const a = i / 6 * Math.PI, zz = z + face * 0.06;
    beam(k, [x + 1.03 * Math.sin(a), y + 1.03 * Math.cos(a), zz],
      [x + 1.16 * Math.sin(a), y + 1.16 * Math.cos(a), zz], 0.075, DARK_IRON);
  }
  beam(k, [x, y, z + face * 0.10], [x - 0.67, y + 0.38, z + face * 0.10], 0.13, DARK_IRON);
  beam(k, [x, y, z + face * 0.10], [x + 0.85, y + 0.42, z + face * 0.10], 0.10, DARK_IRON);
}

function clockTower(k: TowerKit): void {
  const x = 1.35, z = 27.3;
  // Hrot po obnově je 51 m nad terénem. Hodinové patro i báň jen posuneme,
  // výšku dohání otevřená nosná konstrukce nad střechou, ne protažený ciferník.
  const legY = (y: number) => 20.7 + (y - 20.7) * ((41.1 - 20.7) / (30.1 - 20.7));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const a: P = [x + sx * 3.25, 20.7, z + sz * 3.25];
    const b: P = [x + sx * 2.85, 41.1, z + sz * 2.85];
    beam(k, a, b, k.lod === 2 ? 0.83 : 0.58, DARK_IRON);
    if (k.lod === 0) for (const dx of [0, -sx * 0.85]) {
      beam(k, [a[0] + dx, legY(23.1), a[2]], [b[0] - sx * 1.4 + dx, legY(29.5), b[2]], 0.17, GOLD);
    }
  }
  if (k.lod < 2) for (const f of [-1, 1]) {
    const zz = z + f * 2.87;
    const arch = vaultProfile(x, 2.74, 37.4, 3.0, k.lod === 0 ? 10 : 6);
    for (let i = 1; i < arch.length; i++) {
      const [a, b] = [arch[i - 1], arch[i]];
      beam(k, [...a, zz], [...b, zz], 0.21, GOLD);
      if (k.lod === 0) beam(k, [...a, zz], [b[0], 41.1, zz], 0.12, IRON);
    }
  }
  k.box(x, z, 6.7, 6.7, 40.8, 41.45, GOLD);
  k.box(x, z, 5.85, 5.85, 41.4, 44.65, IRON);
  for (const f of [-1, 1]) dial(k, x, z + f * 2.95, 43.05, f);
  dome(k, x, z, [[3.5, 44.6], [3.15, 46.6], [1.73, 48.5], [1, 48.95]], DARK_IRON);
  k.prism(x, z, 1.06, 8, 48.8, 49.6, GOLD, 0.85);
  k.spire(x, z, 0.42, 4, 49.6, 51, GOLD);
  if (k.lod === 0) for (let i = 0; i < 8; i++) {
    const a = Math.PI * i / 4;
    beam(k, [x + .88 * Math.cos(a), 49.1, z + .88 * Math.sin(a)], [x, 50.05, z], 0.11, GOLD);
  }
}

/** Obě křídla mají historický rytmus fasád; nové západní má světlé zinkové plechy. */
function wing(k: TowerKit, west: boolean): void {
  const x = west ? -71.5 : 71.5, w = 98, d = 49;
  k.box(x, 0, w, d, -k.under, 4.65, STONE);
  k.box(x, 0, w + 0.5, d + 0.45, 0.1, 0.95, BASE);
  k.box(x, 0, w - .45, d, 4.65, 8.5, GLASS);
  const roof = west ? '#829691' : '#68877b';
  const zr = [-24.9, -18.3, -15.7, -4.7, -2.35, 2.35, 4.7, 15.7, 18.3, 24.9];
  const yr = [8.4, 9.1, 11.6, 15.1, 16, 16, 15.1, 11.6, 9.1, 8.4];
  for (let i = 1; i < zr.length; i++) {
    const [a, b] = [zr[i - 1], zr[i]], [ya, yb] = [yr[i - 1], yr[i]];
    const [lo, hi] = [x - w/2, x + w/2];
    const glazed = i === 2 || i === 5 || i === 8;
    quad(k, [lo, ya, a], [lo, yb, b], [hi, yb, b], [hi, ya, a], glazed ? '#667e83' : roof);
    quad(k, [lo, 8.35, a], [lo, 8.35, b], [lo, yb, b], [lo, ya, a], GLASS);
    quad(k, [hi, 8.35, b], [hi, 8.35, a], [hi, ya, a], [hi, yb, b], GLASS);
    if (k.lod === 0 && glazed) for (let j = 1; j < 32; j++) {
      const u = lo + w * j / 32;
      quad(k, [u-.06, ya+.025, a], [u-.06, yb+.025, b], [u+.06, yb+.025, b], [u+.06, ya+.025, a], IRON);
    }
  }
  for (const s of [-1, 1]) {
    const z = s * d / 2;
    k.box(x, z, w, 0.30, 4.5, 4.86, TRIM);
    k.box(x, z, w, 0.33, 8.18, 8.6, IRON);
    if (k.lod < 2) for (let i = 0; i <= 8; i++) {
      const u = x + w * (i / 9 - .5) + 1.3;
      k.box(u, z, 0.70, .31, .75, 8.38, STONE);
      if (k.lod !== 0) continue;
      for (let j = 1; j <= 5; j++) facadeStrip(k, u + j * 1.8, z + s*.075, .12, 4.72, 8.32, s, DARK_IRON);
      facadeStrip(k, u + 5.5, z + s*.08, 8.6, 7.24, 7.35, s, IRON);
      facadeStrip(k, u + 5.5, z + s*.06, 7.35, 1.7, 4.28, s, GLASS);
      for (let j = -1; j <= 1; j++) facadeStrip(k, u + 5.5 + j * 1.84, z + s*.10, .16, 1.68, 4.29, s, IRON);
    }
  }
  // Pás nízkých zděných přístavků podél zadního průčelí východního křídla (OSM 167050653).
  if (!west) {
    k.box(x, -29.8, w - 3.8, 10.1, -k.under, 4.3, STONE);
    k.box(x, -29.8, w - 3.5, 10.35, 4.15, 4.5, IRON);
    wall(k, x, -29.8, w - 3.8, 10.1, 4.5);
  }
  wall(k, x, 0, w, d, 12.5);
}

export function industrialPalace(k: TowerKit): void {
  const x = .65;
  wing(k, true);
  wing(k, false);
  k.box(x, 0, 44.6, 60.8, -k.under, 6.2, STONE);
  k.box(x, 0, 42, 60, 6.2, 13.45, GLASS);
  const n = [16, 10, 6][k.lod];
  roofZ(k, vaultProfile(x, 17.35, 13.45, 9.6, n), -32.1, 32.9, 13.4, IRON, GLASS);
  for (const side of [-1, 1]) k.box(x + side * 17.7, 0, 7.6, 58, 4.6, 14.8, STONE);
  for (const s of [-1, 1]) {
    const z = s > 0 ? 33 : -32.2;
    // Vitráž v obloukové hale; síť tenkých profilů a pruhy barevného skla.
    k.box(x, z, 29.4, .11, 6.15, 13.45, GLASS);
    const outer = vaultProfile(x, 15.3, 13.1, 8.3, n);
    if (k.lod < 2) {
      for (let i = 1; i < outer.length; i++) {
        const [a, b] = [outer[i-1], outer[i]];
        beam(k, [...a, z + s*.16], [...b, z + s*.16], .37, DARK_IRON);
        if (k.lod === 0) beam(k, [a[0], a[1] + .1, z], [b[0], b[1] + 1.47, z], .13, TRIM);
      }
      for (let i = -7; i <= 7; i += k.lod === 0 ? 1 : 3) {
        const u = i * 1.85, yy = 13.1 + 8.3 * Math.sqrt(1 - (u / 15.3) ** 2);
        k.box(x + u, z + s*.17, i % 3 === 0 ? .27 : .11, .13, 6.2, yy, DARK_IRON);
        if (k.lod === 0 && i % 3 === 0) {
          k.box(x + u, z + s*.08, 1.0, .08, 11.4, 13.1, i % 2 ? '#9a876c' : '#627d77');
        }
      }
      for (const y of (k.lod === 0 ? [8.2, 10.1, 13.1, 16.4, 19.2] : [10.1, 13.1, 16.4])) {
        const w = y <= 13.1 ? 29.4 : 30.6 * Math.sqrt(1 - ((y-13.1) / 8.3) ** 2);
        k.box(x, z + s*.19, w, .17, y, y + .14, IRON);
      }
    }
    for (const side of [-1, 1]) {
      const px = x + side * 17.7, pz = s * 31.7;
      k.box(px, pz, 7.6, 8.0, -k.under, 20.4, STONE);
      wall(k, px, pz, 7.6, 8.0, 20.4);
      k.box(px, pz, 8.4, 8.8, 19.8, 20.65, TRIM);
      dome(k, px, pz, [[2.78, 20.65], [2.83, 21.7], [2.22, 23.25], [0.78, 24.15]], IRON);
      k.spire(px, pz, .30, 4, 24.1, 25.7, GOLD);
      if (k.lod < 2) {
        k.box(px, pz + 4.02*s, 3.25, .14, 7.2, 13.72, TRIM);
        k.box(px, pz + 4.02*s, 2.65, .14, 15.5, 19.75, BASE);
        if (k.lod === 0) for (const h of [-.9, 0, .9]) {
          k.box(px + h, pz + 4.14*s, .44, .10, 7.65, 13.2, '#6d827b');
          k.box(px + h, pz + 4.15*s, .27, .12, 15.8, 19.5, TRIM);
        }
      }
    }
  }
  // Nízký vstup před skleněným štítem, bez modelu interiéru.
  k.box(1.8, 34.8, 86, 17.6, -k.under, 5.1, STONE);
  k.box(1.8, 34.8, 86.9, 18.35, 4.84, 5.3, TRIM);
  for (let i = -4; i <= 4; i++) {
    const xx = 1.8 + i * 9.45;
    k.box(xx, 43.62, i % 2 ? 4.2 : 6.5, .15, .5, 4.47, i % 2 ? BASE : GLASS);
    if (k.lod === 0) for (const j of [-1, 0, 1]) k.box(xx + j*1.65, 43.74, .14, .18, .5, 4.5, TRIM);
  }
  wall(k, x, 0, 44.6, 65.8, 22.8);
  wall(k, 1.8, 36.3, 86, 15.1, 5.3);
  clockTower(k);
}

const CAST = '#674d40', SLATE = '#3e4655', PATINA = '#71948b';
const PAVILION_CORE = [-4.6, -3.1, 2.55, -3.1, 4.05, -1.6, 4.05, 1.2, 2.55, 2.7,
  -4.6, 2.7, -6.1, 1.2, -6.1, -1.6];

/** Mansarda sleduje zkosený čtverec i pod lucernou. */
function mansard(k: TowerKit, cx: number, ring: number[], profile: Profile, color: string): void {
  for (let i = 1; i < profile.length; i++) {
    const [r, y] = profile[i - 1], [rt, yt] = profile[i];
    for (let j = 0; j < ring.length; j += 2) {
      const q = (j + 2) % ring.length;
      const p = (n: number, f: number, yy: number): P => [cx + (ring[n] - cx) * f, yy, ring[n+1] * f];
      quad(k, p(q, r, y), p(j, r, y), p(j, rt, yt), p(q, rt, yt), color);
    }
  }
}

/** členění pavilonu je rozkreslené na výšku 15 m; IPR 3D má římsu 9,8 m a hrot lucerny 21,3 m nad terénem */
const PAVILION_RISE = 1.42;
export function hanauPavilion(k: TowerKit): void {
  pavilion(k);
  for (const mesh of k.group.children as THREE.Mesh[]) {
    mesh.geometry.scale(1, PAVILION_RISE, 1); mesh.geometry.computeVertexNormals(); mesh.position.y *= PAVILION_RISE;
  }
  for (const w of k.walls) w.top *= PAVILION_RISE;
}

function pavilion(k: TowerKit): void {
  const x = -1.0;
  k.poly(PAVILION_CORE, -k.under, 6.95, STONE);
  k.poly(PAVILION_CORE.map((p, i) => i % 2 ? p * 1.085 : x + (p-x) * 1.055), 6.55, 7, TRIM);
  k.walls.push({ p: PAVILION_CORE, top: 6.95 });
  for (const [px, z, w, d] of [[-1.1, 3.6, 8.8, 2.5], [-6.6, -.65, 2.8, 5.0], [-1.75, -3.9, 8.3, 2.1], [5.65, -.59, 4.65, 4.42]]) {
    const wing = px > 0;
    k.box(px, z, w, d, -k.under, wing ? 3.6 : 6.85, STONE);
    wall(k, px, z, w, d, wing ? 3.6 : 6.85);
    if (wing) {
      k.box(px, z, w+.22, d+.22, 3.56, 3.85, CAST);
      k.box(px, z, w+.08, d+.08, 3.84, 3.99, PATINA);
      if (k.lod < 2) {
        for (const f of [-1, 1]) for (const u of [-1.4, 0, 1.4]) {
          facadeStrip(k, px+u, z+f*(d/2+.03), .98, 1.22, 3.36, f, CAST);
          facadeStrip(k, px+u, z+f*(d/2+.05), .75, 1.4, 3.22, f, GLASS);
        }
        k.box(px+w/2+.025, z, .10, 2.45, .2, 3.32, CAST);
        k.box(px+w/2+.10, z, .10, 2.18, 1.05, 3.17, GLASS);
        k.box(px+w/2+.16, z, .10, .12, 1.03, 3.2, CAST);
      }
    } else {
      k.box(px, z, w+.22, d+.20, 2.37, 2.68, TRIM);
      k.box(px, z, w+.26, d+.23, 6.55, 6.93, TRIM);
    }
  }
  mansard(k, x, PAVILION_CORE, [[1.07, 6.96], [.74, 8.94], [.63, 9.55], [.29, 10.42]], SLATE);
  k.prism(x, 0, 1.53, 8, 10.36, 10.68, CAST, 1.55);
  k.prism(x, 0, 1.17, 8, 10.67, 12.2, DARK_IRON);
  k.prism(x, 0, 1.55, 8, 12.1, 12.36, CAST);
  dome(k, x, 0, [[1.45, 12.35], [1.49, 12.77], [1.26, 13.17], [.63, 13.67], [.31, 14.01]], PATINA);
  k.spire(x, 0, .23, 4, 14, 14.94, GOLD);
  if (k.lod < 2) for (let i = 0; i < 8; i++) {
    const t = (i + .5) / 4 * Math.PI, u = x + 1.13 * Math.cos(t), v = 1.13 * Math.sin(t);
    k.box(u, v, .12, .12, 10.65, 12.25, GOLD);
  }
  if (k.lod < 2) {
    // Oválné okno nad nízkým přístavkem, s mříží na protějším pohledu od Letné.
    k.add(new THREE.CircleGeometry(.99, 14).scale(.78, 1, 1).rotateY(Math.PI/2).translate(4.09, 5.38, -.2), TRIM);
    k.add(new THREE.CircleGeometry(.84, 14).scale(.78, 1, 1).rotateY(Math.PI/2).translate(4.11, 5.38, -.2), CAST);
    if (k.lod === 0) for (const u of [-.35, 0, .35]) k.box(4.134, -.2+u, .055, .05, 4.77, 5.96, GOLD);
  }
  // Štíty s volutami: z Letné i od řeky se čtou jako samostatné rizality pod lucernou.
  for (const [cx, cz, angle] of [[-1.1, 4.87, 0], [-8.02, -.65, -Math.PI/2], [-1.75, -5, Math.PI]]) {
    const s = Math.sin(angle), c = Math.cos(angle);
    const at = (u: number, y: number, v: number): P => [cx + u*c + v*s, y, cz - u*s + v*c];
    const panel = (u: number, lo: number, v: number, w: number, top: number, color: string) => {
      const p = at(u, lo, v);
      k.box(p[0], p[2], Math.abs(c) > .5 ? w : .16, Math.abs(c) > .5 ? .16 : w, lo, top, color);
    };
    const contour: Profile = [[-2.13, 6.58], [-1.8, 7.25], [-1.32, 7.57], [-.91, 8.7], [-.57, 9.10], [0, 9.47],
      [.57, 9.10], [.91, 8.70], [1.32, 7.57], [1.8, 7.25], [2.13, 6.58]];
    for (let i = 1; i < contour.length; i++) {
      const [[a, y], [b, yy]] = [contour[i-1], contour[i]];
      quad(k, at(a, 6.57, .08), at(b, 6.57, .08), at(b, yy, .08), at(a, y, .08), STONE);
      // zadní líc a lem pro pohled z říčního panoramatu
      quad(k, at(b, 6.57, -.11), at(a, 6.57, -.11), at(a, y, -.11), at(b, yy, -.11), STONE);
      if (k.lod < 2) beam(k, at(a, y, .075), at(b, yy, .075), .23, TRIM);
    }
    const p = at(0, 9.3, .04);
    k.spire(p[0], p[2], .16, 4, p[1], 10.45, GOLD);
    if (k.lod < 2) {
      panel(0, 3.10, .14, 3, 6.08, CAST);
      panel(0, 3.36, .24, 2.48, 5.84, GLASS);
      for (const u of [-.83, 0, .83]) panel(u, 3.34, .34, .09, 5.85, CAST);
      panel(0, 4.35, .35, 2.48, 4.47, CAST);
      panel(0, .05, .18, 1.45, 2.19, CAST);
      k.add(new THREE.CircleGeometry(.55, 10).scale(.82, 1, 1).rotateY(angle).translate(...at(0, 8.2, .13)), CAST);
    }
    if (k.lod === 0) {
      for (const u of [-1.7, 1.7]) {
        panel(u, 2.72, .12, .23, 6.5, TRIM);
        // Litinové konzoly a balustráda před oknem.
        beam(k, at(u, 2.53, .14), at(u, 3.10, .59), .12, CAST);
      }
      beam(k, at(-1.6, 3.70, .59), at(1.6, 3.70, .59), .11, CAST);
      beam(k, at(-1.6, 3.10, .59), at(1.6, 3.10, .59), .11, CAST);
      for (let j = -5; j <= 5; j++) {
        const u = j * .29;
        beam(k, at(u-.08, 3.1, .59), at(u+.08, 3.7, .59), .045, CAST);
        beam(k, at(u+.08, 3.1, .59), at(u-.08, 3.7, .59), .045, CAST);
      }
    }
  }
}
