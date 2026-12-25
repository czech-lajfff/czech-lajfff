// Staroměstský sv. Mikuláš: +z k náměstí, +x k apsidě u Pařížské. Rámec a výměna OSM v landmarkRules.ts.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

const STUCCO = '#d5c1a6', TRIM = '#e0cfb7', BASE = '#a99880', RECESS = '#424343';
const TILE = '#925641', COPPER = '#4d7970', PATINA = '#355850', GOLD = '#b89755';

// Očištěný vnější obrys 27859115: otvory v herní dlaždici jsou vyříznuté pod původními částmi věží a tamburu,
// ne skutečné dvory. Severní zeď přiléhá k domu; východ si zachovává oblouk apsidy. Stejná hrana pro kolizi i sokl.
const BODY = [
  -20.66, -8.01, -20.02, -8.2, -19.77, -12.22, -8.77, -12.29, -8.76, -12.89, 2.54, -12.9,
  2.47, -12.51, 16.02, -12.61, 16.18, -6.98, 18.65, -5.5, 20.2, -3.98, 21.32, -0.21,
  20.98, 1.56, 20.23, 2.84, 18.96, 4.23, 16.42, 5.28, 14.86, 6.51,
  14.93, 12.12, 3.32, 12.68, -9.03, 12.9, -21.32, 12.45, -21.32, 3.57, -20.66, 3.58,
];

const TOWERS_X = [-15.05, 10.18]; // 462411202/204
const TOWER_Z = 7.28;
const DOME_X = -2.35; // 462411206
const DOME_Z = -1.35;
// Zúžená patka, rozšířená cibule a hrot. LOD2 drží celé zakřivení siluety.
const HELMET: [number, number][] = [[2.28, 41.98], [1.5, 42.39], [1.99, 43.13], [1.82, 43.85], [0.83, 44.69], [0.22, 45.42]];
const TOWER_TOP = 47.5, DOME_TOP = 46.5; // od paty po kříž

/** Průčelí, kopule a věže jako jeden statický model, včetně společné siluety LOD2 pro farProxy. */
export function mikulasOldTown(k: TowerKit): void {
  const close = k.lod === 0;
  const detail = k.lod < 2;
  if (detail) k.poly(BODY, -k.under, 1.05, BASE);
  k.poly(BODY, detail ? 1.05 : -k.under, 19.7, STUCCO);
  k.wall(BODY, 19.7);
  k.hipRoof(-13.1, -3.7, 13.3, 17.25, 4.5, 19.65, 24.7, TILE, true);
  k.hipRoof(10.47, -2.7, 11.6, 19.7, 8, 19.65, 24.6, TILE, true);
  // Valba nad presbytářem končí níže na oblouku apsidy.
  k.lathe([[5.7, 19.65], [5.3, 20.25], [2.9, 23.2], [0.6, 25.06], [0, 25.32]], detail ? 8 : 6, TILE, 0, 15.58, -0.42);

  const arch = (x: number, z: number, y: number, w: number, h: number, yaw: number, color: string) => {
    const s = new THREE.Shape();
    const r = w / 2, spring = h - r;
    s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, spring); s.absarc(0, spring, r, 0, Math.PI, false);
    s.closePath();
    k.add(new THREE.ShapeGeometry(s, close ? 4 : 2).rotateY(yaw).translate(x, y, z), color);
  };
  const oval = (x: number, y: number, z: number, w: number, h: number, color: string) => {
    k.add(new THREE.CircleGeometry(1, close ? 12 : 8).scale(w / 2, h / 2, 1).translate(x, y, z), color);
  };
  // Zástupce a LOD2 zachovají patu a temeno báňky, nikoli každý mezilehlý prstenec.
  const copper = (profile: [number, number][], x: number, z: number) => {
    k.lathe(detail ? profile : profile.filter((_, i) => i % 2 === 0 || i === profile.length - 1), 8, COPPER, 0.3, x, z);
  };
  const cross = (x: number, z: number, y: number) => {
    k.box(x, z, 0.25, 0.25, y - 2.14, y, GOLD);
    k.box(x, z, 1.25, 0.18, y - 0.82, y - 0.65, GOLD);
    if (detail) k.add(new THREE.OctahedronGeometry(0.39).translate(x, y - 2.05, z), GOLD);
  };
  // U klenáků a volut se používá mělký tvar, ne další zeď ani transparentní materiál.
  const pediment = (x: number, z: number, y: number, w: number, rise: number, curved: boolean) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    if (curved) s.quadraticCurveTo(0, rise * 2, w / 2, 0);
    else s.lineTo(0, rise).lineTo(w / 2, 0);
    s.lineTo(w / 2 - 0.22, -0.42);
    if (curved) s.quadraticCurveTo(0, rise * 2 - 0.93, -w / 2 + 0.22, -0.42);
    else s.lineTo(0, rise - 0.59).lineTo(-w / 2 + 0.22, -0.42);
    s.closePath();
    k.add(new THREE.ExtrudeGeometry(s, { depth: 0.47, bevelEnabled: false, curveSegments: close ? 5 : 3 })
      .translate(x, y, z), TRIM);
  };

  // Osmiboký tambur s okny vystupuje vysoko nad nízkými křídly. Zploštělá měděná báň nese světlou lucernu,
  // na rozdíl od malostranského kostela kopule nepřevyšuje věže.
  const r = 8.22;
  k.prism(DOME_X, DOME_Z, r, 8, 18.9, 33.65, STUCCO);
  k.prism(DOME_X, DOME_Z, r + 0.23, 8, 33.15, 33.75, TRIM);
  copper([[8.39, 33.72], [8, 34.58], [7, 36.06], [5.65, 37.53], [3.65, 38.92], [2.26, 39.5]], DOME_X, DOME_Z);
  k.prism(DOME_X, DOME_Z, 2.28, 8, 39.38, 43.25, STUCCO);
  copper([[2.46, 43.16], [1.84, 43.87], [0.87, 44.27], [0.16, 44.43]], DOME_X, DOME_Z);
  cross(DOME_X, DOME_Z, DOME_TOP);
  if (detail) for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, u = Math.sin(a), v = Math.cos(a);
    const drum = r * Math.cos(Math.PI / 8);
    arch(DOME_X + u * (drum + 0.03), DOME_Z + v * (drum + 0.03), 25.9, 3.05, 6.2, a, TRIM);
    arch(DOME_X + u * (drum + 0.06), DOME_Z + v * (drum + 0.06), 26.22, 2.35, 5.45, a, RECESS);
    const lantern = 2.28 * Math.cos(Math.PI / 8) + 0.03;
    arch(DOME_X + u * lantern, DOME_Z + v * lantern, 39.85, 0.96, 2.88, a, RECESS);
    if (close) {
      // Nároží tamburu: štukové pilastry v místě, kde se stýkají dvě pole.
      const b = a + Math.PI / 8;
      k.prism(DOME_X + Math.sin(b) * (r - 0.15), DOME_Z + Math.cos(b) * (r - 0.15), 0.44, 4, 23.5, 33.2, TRIM);
    }
  }

  for (const x of TOWERS_X) {
    // Vrchní patro je zkosené a o krok ustupuje od základny. Siluetu zvonic člení římsa, báň, lucerna a helmice.
    const corners = (w: number, d: number, c: number) => [
      x-w+c, TOWER_Z-d, x+w-c, TOWER_Z-d, x+w, TOWER_Z-d+c, x+w, TOWER_Z+d-c,
      x+w-c, TOWER_Z+d, x-w+c, TOWER_Z+d, x-w, TOWER_Z+d-c, x-w, TOWER_Z-d+c,
    ];
    k.box(x, 8.41, 8.95, 8.45, 19.35, 21.05, TRIM);
    k.poly(corners(4.2, 4.18, 0.95), 20.92, 33.1, STUCCO);
    k.poly(corners(4.41, 4.38, 1.02), 32.65, 33.68, TRIM);
    if (close) k.poly(corners(4.29, 4.32, 1.0), 23.02, 23.56, TRIM);
    copper([[4.47, 33.55], [4.3, 34.35], [3.5, 35.6], [2.7, 36.63], [2.07, 37.9]], x, TOWER_Z);
    k.prism(x, TOWER_Z, 2.12, 8, 37.8, 42.24, PATINA);
    k.lathe(HELMET, detail ? 8 : 6, COPPER, 0.3, x, TOWER_Z);
    cross(x, TOWER_Z, TOWER_TOP);
    if (!detail) continue;
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2, u = Math.sin(a), v = Math.cos(a);
      arch(x + 4.24 * u, TOWER_Z + 4.22 * v, 24.22, 2.65, 7.48, a, TRIM);
      arch(x + 4.27 * u, TOWER_Z + 4.25 * v, 24.55, 2.08, 6.76, a, RECESS);
      arch(x + 1.99 * u, TOWER_Z + 1.99 * v, 38.43, 1.28, 3.1, a, RECESS);
    }
    const face = x < 0 ? 12.91 : 12.84;
    k.box(x, face - 0.31, 8.18, 0.60, 1.05, 19.7, STUCCO);
    k.box(x, face - 0.02, 8.4, 0.5, 8.06, 8.43, TRIM);
    arch(x, face, 3.2, 2.8, 4.8, 0, TRIM);
    arch(x, face + 0.03, 3.47, 2.21, 4.1, 0, RECESS);
    arch(x, face, 10.3, 2.8, 5.45, 0, TRIM);
    arch(x, face + 0.03, 10.56, 2.17, 4.8, 0, RECESS);
    oval(x, 18.15, face, 2.5, 3.15, TRIM);
    oval(x, 18.15, face + 0.03, 1.83, 2.47, RECESS);
    if (close) for (const s of [-1, 1]) {
      k.box(x + s * 3.1, face - 0.11, 0.65, 0.35, 8.1, 19.5, TRIM);
      k.prism(x + s * 2.55, TOWER_Z + 4.18, 0.52, 6, 23.55, 32.65, TRIM, 0.41);
    }
  }

  // Jižní pětiosé průčelí: střed s portálem a trojúhelným štítem, mezi ním a věžemi dvě úzká pole.
  const front = 13.05;
  k.box(DOME_X, 12.47, 11.9, 1.21, -k.under, 21.7, STUCCO);
  k.box(DOME_X, 12.61, 12.45, 1.85, 21.5, 22.25, TRIM);
  // Tympanon mezi římsou a trojúhelnou korunou, nikoli průhledný rám.
  const tympanum = new THREE.Shape([new THREE.Vector2(-3.92, 0), new THREE.Vector2(3.92, 0), new THREE.Vector2(0, 3.03)]);
  k.add(new THREE.ExtrudeGeometry(tympanum, { depth: 0.48, bevelEnabled: false }).translate(DOME_X, 22.05, front), STUCCO);
  pediment(DOME_X, front + 0.4, 22.15, 8.2, 3.18, false);
  if (detail) {
    for (const sign of [-1, 1]) k.box(DOME_X + sign * 4.31, front - 0.13, 4.08, 0.67, 8.06, 8.43, TRIM);
    arch(DOME_X, front + 0.08, 1.1, 4.7, 7.75, 0, BASE);
    arch(DOME_X, front + 0.13, 1.18, 3.24, 6.8, 0, '#4f3a30');
    arch(DOME_X, front + 0.08, 10.05, 4.08, 8.12, 0, TRIM);
    arch(DOME_X, front + 0.13, 10.39, 3.06, 7.23, 0, RECESS);
    oval(DOME_X, 20, front + 0.11, 2.2, 2.7, BASE);
    for (const sign of [-1, 1]) {
      const x = DOME_X + sign * 4.08;
      pediment(x, front + 0.55, 22.28, 4.7, 2.0, true);
      k.box(x, front + 0.13, 1.62, 1.04, 1.06, 8, BASE);
      k.prism(x, front + 0.19, 0.66, 8, 7.98, 20.8, TRIM, 0.54);
      k.box(x, front + 0.33, 1.72, 1.32, 20.7, 21.54, TRIM);
      const side = DOME_X + sign * 8.72;
      oval(side, 13.77, 12.96, 3.45, 4.95, TRIM);
      oval(side, 13.77, 12.99, 2.51, 3.8, RECESS);
      pediment(side, 12.56, 18.22, 4.9, 1.43, true);
      if (close) {
        // Jen hmoty soch u ostění a nahoře na soklech, nikoli model konkrétních figur.
        for (const [px, y, z] of [[x - sign * 1.57, 7.9, front + 0.7], [x, 24.1, front + 0.67]]) {
          k.box(px, z, 1.1, 0.89, y - 0.35, y, BASE);
          k.prism(px, z, 0.65, 5, y, y + 1.78, BASE, 0.46);
          k.add(new THREE.OctahedronGeometry(0.41).translate(px + sign * 0.11, y + 1.99, z), BASE);
        }
      }
    }
    k.box(DOME_X, front + 0.24, 4.9, 1.55, 0.33, 0.68, BASE);
    k.box(DOME_X, front + 0.12, 4.45, 1.18, 0.68, 1.08, TRIM);
    // Východní apsida a skutečný západní vstup: čitelné i z bočních ulic.
    for (const [ax, az, bx, bz] of [[18.65, -5.5, 20.2, -3.98], [20.2, -3.98, 21.32, -0.21], [20.98, 1.56, 20.23, 2.84]]) {
      const yaw = Math.atan2(bz - az, ax - bx), u = Math.sin(yaw), v = Math.cos(yaw);
      const x = (ax + bx) / 2, z = (az + bz) / 2;
      const width = Math.min(1.65, Math.hypot(bx - ax, bz - az) - 0.24);
      arch(x + u * 0.03, z + v * 0.03, 9.18, width, 8.3, yaw, TRIM);
      arch(x + u * 0.06, z + v * 0.06, 9.52, width - 0.46, 7.48, yaw, RECESS);
    }
    arch(-21.34, 7.3, 1.1, 3.6, 6.6, -Math.PI / 2, TRIM);
    arch(-21.38, 7.3, 1.16, 2.62, 5.85, -Math.PI / 2, '#4f3a30');
  }
}
