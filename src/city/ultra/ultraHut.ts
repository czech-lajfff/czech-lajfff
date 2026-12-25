// Stánek vánočního trhu Ultra: skutečná prkna, šindelová střecha, pult, police se zbožím, girlanda a řetěz žárovek.
// Půdorys, výšky a čelo (+z) drží běžný stánek (attractions/marketHut.ts), okolí se tedy nemění.
import * as THREE from 'three';
import { at, mulberry, SprigBuilder, UltraBuilder, type Surface } from './ultraBuilder';
import type { Bulb, LocalLights } from './ultraMaterials';
import type { Clump } from './ultraSnow';

const W = 3.2, D = 2.2, H = 2.3, RIDGE = 3.3;
/** hrana pultu a dolní hrana překladu */
const SILL = 1.04, LINTEL = 2.1;
export const HUT_GOODS = ['svarak', 'pecivo', 'ozdoby', 'uzeniny'] as const;
export type HutGoods = (typeof HUT_GOODS)[number];

export const HUT_LIGHTS: LocalLights = {
  lamp: new THREE.Vector3(0, 1.96, 0.1), lampPower: 2.6,
  eaveA: new THREE.Vector3(-1.6, 2.2, 1.34), eaveB: new THREE.Vector3(1.6, 2.2, 1.34), eavePower: 0.085,
};

/**
 * Podoba stánku: krytina (šindele, svislá prkna s lištami), štít (prkna, hvězda, srdce z perníku) a výzdoba okapu
 * (mašle s koulemi, sušené pomeranče se šiškami, světelné krápníky)
 */
export interface HutLook { roof: string; cover: 'sindele' | 'prkna'; gable: 'prkna' | 'hvezda' | 'srdce'; trim: 'masle' | 'pomerance' | 'krapniky' }

export interface UltraHut { solid: THREE.BufferGeometry; garland: THREE.BufferGeometry; bulbs: Bulb[]; /** chomáče sněhu na girlandě */ clumps: Clump[] }

const DARK = '#3a271b', WALL = '#5d3f29', PALE = '#8a6440';
const COPPER: Surface = { color: '#cf7f55', metal: 1, rough: 0.24 }, STEEL: Surface = { color: '#b9bcc0', metal: 1, rough: 0.32 };
const GLASS_RED: Surface = { color: '#9c1119', rough: 0.12, metal: 0.55 }, GOLD: Surface = { color: '#c9943a', rough: 0.2, metal: 0.9 };

function shutter(b: UltraBuilder, open: boolean): void {
  const hw = W / 2, hd = D / 2;
  if (open) {
    // vyklopená okenice jako stříška na vzpěrách
    const tilt = at(0, 2.2, hd + 0.26, 0.32);
    for (let i = 0; i < 4; i++) b.board(tilt.clone().multiply(at(0, 0, -0.21 + i * 0.14, Math.PI / 2)), W - 0.22, 0.136, 0.022, { color: '#6e4c31' });
    for (const x of [-1.2, 0, 1.2]) b.board(tilt.clone().multiply(at(x, -0.024, 0, 0, Math.PI / 2)), 0.54, 0.05, 0.025, { color: DARK });
    for (const x of [-1.38, 1.38]) b.tube([new THREE.Vector3(x, 1.72, hd + 0.02), new THREE.Vector3(x, 1.9, hd + 0.24), new THREE.Vector3(x, 2.1, hd + 0.48)], 0.012, { color: '#23211f', metal: 0.8, rough: 0.5 }, 5, 4);
  } else {
    // spuštěná okenice ze svislých prken, dvě lišty a závora s petlicí
    const mid = (SILL + 0.05 + LINTEL) / 2;
    for (let i = 0; i < 17; i++) b.board(at(-hw + 0.14 + i * 0.1825, mid, hd + 0.02, 0, 0, Math.PI / 2), LINTEL - SILL - 0.03, 0.178, 0.026, { color: '#6e4c31' });
    for (const y of [1.24, 1.92]) b.board(at(0, y, hd + 0.044), W - 0.24, 0.075, 0.022, { color: DARK });
    b.box(at(0, mid, hd + 0.045), W - 0.3, 0.035, 0.012, { color: '#23211f', metal: 0.8, rough: 0.5 });
    b.box(at(0, mid - 0.05, hd + 0.062), 0.06, 0.075, 0.025, { color: '#8d8f92', metal: 0.9, rough: 0.4 });
  }
}

function shell(b: UltraBuilder, { roof, cover, gable }: HutLook, seed: number, open: boolean): void {
  const r = b.rnd, hw = W / 2, hd = D / 2;
  // podlaha a sokl
  for (let i = 0; i < 11; i++) b.board(at(0, 0.09, -hd + 0.1 + i * 0.2, Math.PI / 2), W - 0.06, 0.195, 0.03, { color: PALE });
  for (const z of [-hd, hd]) b.board(at(0, 0.07, z), W + 0.06, 0.14, 0.05, { color: DARK });
  for (const x of [-hw, hw]) b.board(at(x, 0.07, 0, 0, Math.PI / 2), D + 0.06, 0.14, 0.05, { color: DARK });
  // boční a zadní stěna z vodorovných prken, zevnitř jsou vidět také
  const rows = 15, step = (H - 0.12) / rows;
  for (let i = 0; i < rows; i++) {
    const y = 0.12 + step * (i + 0.5), h = step + 0.004, j = () => (r() - 0.5) * 0.008;
    b.board(at(j(), y, -hd + 0.03 + j(), 0.05), W - 0.1, h, 0.026, { color: WALL });
    for (const s of [-1, 1]) b.board(at(s * (hw - 0.03) + j(), y, j(), 0, Math.PI / 2, 0).multiply(at(0, 0, 0, s * 0.05)), D - 0.1, h, 0.026, { color: WALL });
  }
  // štíty: prkna zkrácená podle sklonu
  for (let i = 0; i < 7; i++) {
    const y = H + 0.07 + i * 0.14, half = hd * (1 - (y + 0.05 - H) / (RIDGE - H));
    if (half > 0.06) for (const s of [-1, 1]) b.board(at(s * (hw - 0.03), y, 0, 0, Math.PI / 2), half * 2, 0.134, 0.026, { color: '#6b4a31' });
  }
  if (gable !== 'prkna') for (const s of [-1, 1]) {
    const m = at(s * (hw - 0.005), H + 0.36, 0, 0, s * Math.PI / 2);
    if (gable === 'hvezda') for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, l = k % 2 ? 0.13 : 0.24; b.add(new THREE.ConeGeometry(0.05, l, 4), m.clone().multiply(at(Math.sin(a) * l / 2, Math.cos(a) * l / 2, 0.02, 0, 0, -a)), { color: '#d8b56a', rough: 0.55 }); }
    else {
      const heart = new THREE.Shape(); heart.moveTo(0, -0.2); heart.bezierCurveTo(0.3, 0.02, 0.18, 0.24, 0, 0.1); heart.bezierCurveTo(-0.18, 0.24, -0.3, 0.02, 0, -0.2);
      const hg = new THREE.ExtrudeGeometry(heart, { depth: 0.02, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 10 });
      b.add(hg, m, { color: '#7a3f1c', rough: 0.8 }); b.add(hg, m.clone().multiply(new THREE.Matrix4().makeScale(0.62, 0.62, 1.4)), { color: '#a81e24', rough: 0.5 });
      for (let k = 0; k < 14; k++) { const a = k / 14 * 6.283; b.ball(...new THREE.Vector3(Math.sin(a) * 0.17 * (1 - 0.15 * Math.cos(a)), 0.01 + Math.cos(a) * 0.15, 0.035).applyMatrix4(m).toArray(), 0.011, { color: '#efe6d4', rough: 0.6 }, 6); }
    }
  }
  // rohové sloupky
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.board(at(x * (hw - 0.02), H / 2, z * (hd - 0.02), 0, 0, Math.PI / 2), H, 0.12, 0.12, { color: DARK });
  // čelo: svislá prkna pod pultem s ondřejskými kříži, překlad a rám okna
  for (let i = 0; i < 17; i++) b.board(at(-hw + 0.14 + i * 0.1825, 0.55, hd - 0.03, 0, 0, Math.PI / 2), 0.9, 0.178, 0.026, { color: '#6e4c31' });
  for (const x of [-1.05, 0, 1.05]) for (const s of [-1, 1]) b.board(at(x, 0.55, hd + 0.006 + (s + 1) * 0.004, 0, 0, s * 0.68), 1.12, 0.075, 0.022, { color: DARK });
  b.board(at(0, LINTEL + 0.1, hd - 0.02), W - 0.14, 0.2, 0.06, { color: DARK });
  for (const x of [-1, 1]) b.board(at(x * (hw - 0.12), (SILL + LINTEL) / 2, hd - 0.02, 0, 0, Math.PI / 2), LINTEL - SILL, 0.1, 0.06, { color: DARK });
  // pult ze dvou fošen a konzoly
  for (const z of [0.08, 0.28]) b.board(at(0, SILL + 0.025, hd + z, Math.PI / 2), W - 0.06, 0.195, 0.05, { color: '#8f6a44', rough: 0.55 }, 0.08);
  for (const z of [-0.12, -0.32]) b.board(at(0, SILL + 0.025, hd + z, Math.PI / 2), W - 0.16, 0.195, 0.04, { color: '#8f6a44', rough: 0.55 }, 0.08);
  for (const x of [-1.3, -0.45, 0.45, 1.3]) b.board(at(x, 0.86, hd + 0.17, 0, Math.PI / 2, 0).multiply(at(0, 0, 0, 0, 0, 0.72)), 0.42, 0.06, 0.05, { color: DARK });
  b.aside(seed + 5, () => shutter(b, open));
  // krokve a strop zevnitř, šindele v překrytých řadách
  const half = hd + 0.17, slope = Math.atan2(RIDGE - H, half), len = Math.hypot(RIDGE - H, half), courses = 9;
  for (const s of [-1, 1]) {
    const face = at(0, (H + RIDGE) / 2 + 0.02, s * half / 2, s * slope);
    b.board(face.clone().multiply(at(0, -0.035, 0, Math.PI / 2)), W + 0.36, len, 0.02, { color: '#4a3324' });
    if (cover === 'prkna') {
      // svislá prkna přes celou délku, spáry kryjí lišty
      for (let x = -(W + 0.42) / 2 + 0.11, i = 0; x < (W + 0.42) / 2; x += 0.2009, i++) {
        b.board(face.clone().multiply(at(x, 0.008, 0, Math.PI / 2)).multiply(at(0, 0, 0, 0, 0, Math.PI / 2)), len + 0.1, 0.198, 0.022, { color: roof, rough: 0.9 }, 0.24);
        if (i) b.board(face.clone().multiply(at(x - 0.1, 0.028, 0, Math.PI / 2)).multiply(at(0, 0, 0, 0, 0, Math.PI / 2)), len + 0.1, 0.045, 0.02, { color: roof, rough: 0.9 }, 0.24);
      }
    } else for (let k = 0; k < courses; k++) {
      const z = s * (len / 2 - (k + 0.5) * (len / courses));
      for (let x = -(W + 0.42) / 2; x < (W + 0.42) / 2 - 0.02;) {
        const w = Math.min(0.13 + r() * 0.11, (W + 0.42) / 2 - x);
        const lift = r(), jag = r();
        if (!b.coarse) b.board(face.clone().multiply(at(x + w / 2, 0.012 + lift * 0.008, z + s * jag * 0.012, Math.PI / 2 + s * 0.085, 0, 0)).multiply(at(0, 0, 0, 0, 0, Math.PI / 2)), len / courses * 1.45, w - 0.006, 0.014, { color: roof, rough: 0.9 }, 0.3);
        else { r(); r(); r(); }
        x += w;
      }
      if (b.coarse) b.board(face.clone().multiply(at(0, 0.016, z, Math.PI / 2 + s * 0.085)), W + 0.42, len / courses * 1.45, 0.014, { color: roof, rough: 0.9 }, 0.1);
    }
    // okapové prkno a štítové lišty
    b.board(at(0, H - 0.02, s * (half + 0.0)), W + 0.42, 0.11, 0.028, { color: DARK });
    for (const x of [-1, 1]) b.board(at(x * (W / 2 + 0.2), (H + RIDGE) / 2 - 0.01, s * half / 2, s * slope).multiply(at(0, 0, 0, 0, Math.PI / 2)), len + 0.06, 0.13, 0.03, { color: '#7c5636' });
  }
  b.board(at(0, RIDGE + 0.055, 0.045, 0.72), W + 0.46, 0.13, 0.022, { color: DARK });
  b.board(at(0, RIDGE + 0.055, -0.045, -0.72), W + 0.46, 0.13, 0.022, { color: DARK });
  // police a lampa nejsou za spuštěnou okenicí vidět
  if (!open) return;
  // police na zadní stěně
  for (const y of [1.32, 1.74]) {
    b.board(at(0, y, -hd + 0.2, Math.PI / 2), W - 0.3, 0.28, 0.03, { color: PALE });
    for (const x of [-1.2, 0, 1.2]) b.board(at(x, y - 0.09, -hd + 0.16, 0, Math.PI / 2, 0).multiply(at(0, 0, 0, 0, 0, 0.7)), 0.24, 0.04, 0.03, { color: DARK });
  }
  // lampa: smaltované stínidlo se žárovkou
  b.tube([new THREE.Vector3(0, 2.75, 0.1), new THREE.Vector3(0, 2.4, 0.1), new THREE.Vector3(0, 2.16, 0.1)], 0.006, { color: '#151515' }, 4, 3);
  b.lathe(at(0, 1.98, 0.1), [[0.19, 0], [0.185, 0.015], [0.11, 0.09], [0.04, 0.13], [0.03, 0.18], [0, 0.18]], { color: '#1d3a2e', rough: 0.25, metal: 0.2 }, 20);
  b.ball(0, 1.99, 0.1, 0.045, { color: '#ffc478', glow: 5 }, 10);
}

/** hrnek s ouškem */
function mug(b: UltraBuilder, x: number, y: number, z: number, color: string, ry = 0): void {
  b.lathe(at(x, y, z), [[0, 0], [0.036, 0], [0.04, 0.012], [0.04, 0.09], [0.036, 0.09], [0.034, 0.075], [0, 0.074]], { color, rough: 0.25 }, 12);
  if (!b.coarse) b.add(new THREE.TorusGeometry(0.026, 0.006, 5, 8, Math.PI), at(x, y, z, 0, ry, 0).multiply(at(0.038, 0.047, 0, 0, 0, -Math.PI / 2)), { color, rough: 0.25 });
}
function crate(b: UltraBuilder, x: number, y: number, z: number, ry: number, fill: (px: number, pz: number) => void): void {
  const m = at(x, y, z, 0, ry), s: Surface = { color: '#9a734a' };
  for (const k of [0, 1, 2]) for (const e of [-1, 1]) {
    b.board(m.clone().multiply(at(0, 0.04 + k * 0.085, e * 0.15)), 0.46, 0.075, 0.012, s);
    b.board(m.clone().multiply(at(e * 0.225, 0.04 + k * 0.085, 0, 0, Math.PI / 2)), 0.29, 0.075, 0.012, s);
  }
  b.board(m.clone().multiply(at(0, 0.1, 0, Math.PI / 2)), 0.44, 0.28, 0.01, s);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) { const v = new THREE.Vector3(-0.17 + i * 0.085, 0, -0.09 + j * 0.09).applyMatrix4(m); fill(v.x, v.z); }
}
function kettle(b: UltraBuilder, x: number, z: number): void {
  const y = SILL + 0.05;
  b.lathe(at(x, y, z), [[0.13, 0], [0.13, 0.05], [0.15, 0.06], [0.17, 0.12], [0.175, 0.3], [0.165, 0.36], [0.18, 0.365], [0.18, 0.375], [0.12, 0.41], [0.03, 0.43], [0.02, 0.45], [0.028, 0.47], [0, 0.48]], COPPER, 26);
  for (const s of [-1, 1]) b.add(new THREE.TorusGeometry(0.045, 0.008, 6, 10), at(x + s * 0.19, y + 0.26, z), STEEL);
  b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), at(x, y + 0.1, z + 0.2, Math.PI / 2), STEEL);
  b.box(at(x, y + 0.13, z + 0.235), 0.012, 0.05, 0.012, { color: '#1a1a1a', rough: 0.5 });
}
/** sklenice s víčkem */
function jar(b: UltraBuilder, x: number, y: number, z: number, color: string): void {
  b.lathe(at(x, y, z), [[0, 0], [0.045, 0], [0.05, 0.012], [0.05, 0.1], [0.038, 0.12], [0.038, 0.13]], { color, rough: 0.1 }, 12);
  b.lathe(at(x, y + 0.13, z), [[0.043, 0], [0.043, 0.02], [0, 0.022]], GOLD, 12);
}
function bottle(b: UltraBuilder, x: number, y: number, z: number, color: string): void {
  b.lathe(at(x, y, z), [[0, 0], [0.036, 0], [0.038, 0.01], [0.038, 0.17], [0.014, 0.23], [0.013, 0.29], [0, 0.29]], { color, rough: 0.08, metal: 0.15 }, 12);
  b.add(new THREE.CylinderGeometry(0.0385, 0.0385, 0.08, 12, 1, true), at(x, y + 0.09, z), { color: '#d9cfb8', rough: 0.8 });
}

function goods(b: UltraBuilder, kind: HutGoods): void {
  const r = b.rnd, back = -D / 2 + 0.19, top = SILL + 0.05, front = D / 2 + 0.16;
  if (kind === 'svarak') {
    kettle(b, -0.95, D / 2 - 0.2); kettle(b, -0.5, D / 2 - 0.22);
    for (let i = 0; i < 9; i++) for (let k = 0; k < (i % 3 === 0 ? 2 : 1); k++) mug(b, 0.05 + (i % 5) * 0.105, top + k * 0.092, front - 0.03 + Math.floor(i / 5) * 0.11, ['#7c1b1f', '#e6dfd0', '#234434'][i % 3], r() * 6);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 9; k++) b.lathe(at(0.75 + i * 0.1, top + k * 0.017, D / 2 - 0.2), [[0.026, 0], [0.036, 0.09], [0.033, 0.09]], { color: k % 2 ? '#e9e2d4' : '#dfd6c4', rough: 0.7 }, 10);
    crate(b, 1.12, top, D / 2 - 0.05, 0.1, (x, z) => b.ball(x, top + 0.23 + r() * 0.035, z, 0.043, { color: '#d9761e', rough: 0.55 }, 9));
    for (let i = 0; i < 15; i++) bottle(b, -1.3 + i * 0.185, 1.755, back + r() * 0.05, ['#17301f', '#3a0f14', '#5c3a12'][i % 3]);
    for (let i = 0; i < 20; i++) mug(b, -1.32 + i * 0.138, 1.335, back + r() * 0.05, ['#7c1b1f', '#e6dfd0', '#234434'][i % 3], r() * 6);
    for (let i = 0; i < 12; i++) b.ball(-0.1 + i * 0.018, top + 0.012, front + 0.14 - r() * 0.03, 0.009, { color: '#5a2f16' }, 6);
  } else if (kind === 'pecivo') {
    // trdelníky: spirála z válečků těsta obalená cukrem
    for (let i = 0; i < 12; i++) {
      const row = i < 7 ? 0 : 1, x = -1.18 + (row ? i - 7 + 0.5 : i) * 0.125, y = top + 0.055 + row * 0.1, pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 40; k++) { const a = k / 40 * Math.PI * 2 * 7; pts.push(new THREE.Vector3(x + Math.cos(a) * 0.04, y + Math.sin(a) * 0.04, front - 0.12 + k / 40 * 0.2)); }
      b.tube(pts, 0.0155, { color: ['#a5642c', '#b9793a', '#8f5222'][i % 3], rough: 0.75 }, 5, 90);
    }
    // perníková srdce a hvězdy na šňůrkách
    const heart = new THREE.Shape(); heart.moveTo(0, -0.06); heart.bezierCurveTo(0.09, 0, 0.06, 0.07, 0, 0.032); heart.bezierCurveTo(-0.06, 0.07, -0.09, 0, 0, -0.06);
    const hg = new THREE.ExtrudeGeometry(heart, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1, curveSegments: 6 });
    for (let i = 0; i < 13; i++) {
      const x = -1.3 + i * 0.215, y = 1.86 - (i % 2) * 0.07;
      b.add(hg, at(x, y, D / 2 - 0.09, 0, (r() - 0.5) * 0.5), { color: '#6d3a1a', rough: 0.85 });
      b.add(hg, at(x, y, D / 2 - 0.082, 0, 0).multiply(new THREE.Matrix4().makeScale(0.62, 0.62, 1.05)), { color: i % 3 ? '#e8ddcd' : '#a81e24', rough: 0.6 });
      b.box(at(x, (y + LINTEL) / 2 + 0.03, D / 2 - 0.085), 0.004, LINTEL - y, 0.004, { color: '#b3202a' });
    }
    // tác s vánočkami a koláči
    for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) b.ball(0.05 + i * 0.22 + (k % 2) * 0.045, top + 0.05 + (k % 3) * 0.008, front - 0.13 + k * 0.045, 0.05, { color: '#a86a2c', rough: 0.45 }, 9, 0.8);
    for (let i = 0; i < 9; i++) { const x = 0.98 + (i % 3) * 0.13, z = front - 0.14 + Math.floor(i / 3) * 0.125; b.lathe(at(x, top, z), [[0, 0], [0.055, 0], [0.06, 0.015], [0.052, 0.03], [0.036, 0.024], [0, 0.024]], { color: '#b97c36', rough: 0.6 }, 14); b.lathe(at(x, top + 0.0235, z), [[0.036, 0], [0, 0.006]], { color: ['#4a1128', '#e6dcc0', '#2d1709'][i % 3], rough: 0.3 }, 12); }
    for (const y of [1.335, 1.755]) for (let i = 0; i < 10; i++) if (i % 2) b.ball(-1.28 + i * 0.285, y + 0.05, back, 0.105, { color: '#96602c', rough: 0.8 }, 12, 0.55); else for (let k = 0; k < 3; k++) jar(b, -1.36 + i * 0.285 + k * 0.105, y, back, ['#a34c12', '#c98a1c', '#5b1420'][(i + k) % 3]);
  } else if (kind === 'ozdoby') {
    // skleněné ozdoby na tyči, v bednách a na policích
    b.tube([new THREE.Vector3(-1.38, 2.0, D / 2 - 0.08), new THREE.Vector3(0, 1.99, D / 2 - 0.08), new THREE.Vector3(1.38, 2.0, D / 2 - 0.08)], 0.008, { color: '#2b2521', metal: 0.7, rough: 0.5 }, 5, 6);
    const tones: Surface[] = [GLASS_RED, GOLD, { color: '#1f5b43', rough: 0.12, metal: 0.55 }, { color: '#d6d9de', rough: 0.12, metal: 0.9 }, { color: '#28476d', rough: 0.12, metal: 0.55 }];
    for (let i = 0; i < 22; i++) {
      const x = -1.3 + i * 0.124, drop = 0.1 + ((i * 7) % 5) * 0.045, y = 1.99 - drop, rr = 0.035 + ((i * 3) % 4) * 0.007;
      b.box(at(x, y + drop / 2, D / 2 - 0.08), 0.003, drop, 0.003, { color: '#b99a5a' });
      if (i % 4 === 3) { // slaměná hvězda
        for (let k = 0; k < 4; k++) b.box(at(x, y - 0.03, D / 2 - 0.08, 0, 0, k * Math.PI / 4), 0.13, 0.009, 0.005, { color: '#d9b765', rough: 0.7 });
      } else { b.ball(x, y - rr, D / 2 - 0.08, rr, tones[i % 5], 14); b.lathe(at(x, y - 0.006, D / 2 - 0.08), [[0.01, 0], [0.01, 0.014], [0, 0.015]], GOLD, 8); }
    }
    for (const [i, x] of [-1.1, -0.55, 0, 0.55, 1.1].entries()) crate(b, x, top, front - 0.12, 0, (px, pz) => b.ball(px, top + 0.225 + r() * 0.03, pz, 0.04, tones[(i + Math.floor(r() * 2)) % 5], 12));
    for (let i = 0; i < 16; i++) { // svíčky
      const x = -1.3 + i * 0.172, h = 0.09 + (i % 4) * 0.035;
      b.lathe(at(x, 1.335, back), [[0, 0], [0.034, 0], [0.034, h], [0.028, h + 0.004], [0, h - 0.004]], { color: ['#8c1a1e', '#e2d3b0', '#24513e', '#d3a55a'][i % 4], rough: 0.4 }, 12);
      if (i % 3 === 1) b.ball(x, 1.335 + h + 0.022, back, 0.009, { color: '#ffb04a', glow: 6 }, 6, 2);
    }
    for (let i = 0; i < 9; i++) { // dřevěné stromky a domečky
      const x = -1.25 + i * 0.31;
      if (i % 2) for (let k = 0; k < 3; k++) b.lathe(at(x, 1.755 + k * 0.06, back), [[0.07 - k * 0.017, 0], [0.012, 0.085], [0, 0.085]], { color: i % 4 === 1 ? '#3b6a48' : '#c49a62', rough: 0.7 }, 10);
      else { b.box(at(x, 1.755 + 0.055, back), 0.13, 0.11, 0.09, { color: '#c9a06a', rough: 0.8 }); b.box(at(x - 0.036, 1.895, back, 0, 0, 0.72), 0.125, 0.012, 0.11, { color: '#8c2a22' }); b.box(at(x + 0.036, 1.895, back, 0, 0, -0.72), 0.125, 0.012, 0.11, { color: '#8c2a22' }); b.box(at(x, 1.81, back + 0.046), 0.03, 0.04, 0.004, { color: '#ffb658', glow: 2.5 }); }
    }
  } else {
    // gril s klobásami, sýry, šunka a chléb
    b.box(at(-0.85, top + 0.09, D / 2 - 0.12), 0.95, 0.18, 0.42, { color: '#26282a', metal: 0.7, rough: 0.45 });
    b.box(at(-0.85, top + 0.182, D / 2 - 0.12), 0.88, 0.006, 0.36, { color: '#ff4a12', rough: 1, glow: 0.7 });
    for (let i = 0; i < 24; i++) b.box(at(-1.27 + i * 0.0365, top + 0.2, D / 2 - 0.12), 0.006, 0.006, 0.4, { color: '#4a4a4a', metal: 0.9, rough: 0.4 });
    for (let i = 0; i < 9; i++) { const x = -1.22 + i * 0.092, z = D / 2 - 0.12, pts = [-0.13, -0.07, 0, 0.07, 0.13].map((q) => new THREE.Vector3(x + q * q * 0.9, top + 0.222, z + q)); b.tube(pts, 0.019, { color: ['#7a2f17', '#8c3a1a', '#64240f'][i % 3], rough: 0.28 }, 8, 12); for (const e of [-0.135, 0.135]) b.ball(x + 0.016, top + 0.222, z + e, 0.018, { color: '#6b2a14', rough: 0.3 }, 7); }
    for (let i = 0; i < 3; i++) { b.lathe(at(0.05 + i * 0.3, top + (i === 1 ? 0.0 : 0), front - 0.12), [[0, 0], [0.125, 0], [0.135, 0.02], [0.135, 0.085], [0.125, 0.1], [0, 0.1]], { color: ['#d3a540', '#c78a2c', '#e0c27a'][i], rough: 0.5 }, 24); b.lathe(at(0.05 + i * 0.3, top + 0.1, front - 0.12), [[0, 0], [0.095, 0], [0.1, 0.015], [0.1, 0.06], [0.09, 0.07], [0, 0.07]], { color: ['#e6cf95', '#d3a540', '#b9782a'][i], rough: 0.55 }, 20); }
    b.lathe(at(1.1, top + 0.02, front - 0.14, Math.PI / 2, 0, 0.5), [[0, -0.2], [0.05, -0.18], [0.1, -0.08], [0.115, 0.04], [0.08, 0.16], [0.03, 0.2], [0.022, 0.28], [0, 0.29]], { color: '#8f4526', rough: 0.4 }, 16);
    for (let i = 0; i < 9; i++) { const x = -1.25 + i * 0.31; b.ball(x, 1.335 + 0.06, back, 0.125, { color: ['#8a5526', '#a06a30', '#744319'][i % 3], rough: 0.85 }, 12, 0.52); for (let k = 0; k < 2; k++) jar(b, x - 0.06 + k * 0.11, 1.755, back, ['#4b5a1c', '#8c1c14', '#c98a1c'][(i + k) % 3]); }
    for (let i = 0; i < 11; i++) { const x = -1.2 + i * 0.24, y = 1.98; b.tube([new THREE.Vector3(x - 0.05, y, D / 2 - 0.14), new THREE.Vector3(x - 0.045, y - 0.17, D / 2 - 0.14), new THREE.Vector3(x, y - 0.23, D / 2 - 0.14), new THREE.Vector3(x + 0.045, y - 0.17, D / 2 - 0.14), new THREE.Vector3(x + 0.05, y, D / 2 - 0.14)], 0.014, { color: i % 2 ? '#5b1f12' : '#7a3219', rough: 0.4 }, 6, 16); }
  }
}

/** `open` = otevřeno, jinak se spuštěnou okenicí a bez zboží; `coarse` = stejný stánek s hrubšími díly, stojí na místě podrobného od `HUT_NEAR` (christmasMarket.ts) */
export function buildHut(kind: HutGoods, look: HutLook, seed: number, coarse = false, open = true): UltraHut {
  const b = new UltraBuilder(seed, coarse), r = b.rnd;
  shell(b, look, seed, open);
  if (open) b.aside(seed + 7, () => goods(b, kind));
  // girlanda s mašlemi v obloucích pod okapem a po štítu
  const g = new SprigBuilder(seed + 3), bulbs: Bulb[] = [], warm = new THREE.Color(1, 0.56, 0.21).multiplyScalar(4);
  const z = D / 2 + 0.2, swags = 4, up = new THREE.Vector3(), out = new THREE.Vector3(), d = new THREE.Vector3();
  const line = (x: number) => { const t = ((x + 1.72) / 3.44) * swags; return 2.23 - 0.13 * Math.sin((t % 1) * Math.PI); };
  const spray = (p: THREE.Vector3, along: THREE.Vector3, facing: THREE.Vector3, warmth: number) => {
    for (let k = 0; k < 5; k++) {
      d.copy(along).multiplyScalar(k % 2 ? -0.7 : 0.7).add(up.set((r() - 0.5) * 0.9, (r() - 0.6) * 1.1, (r() - 0.5) * 0.9)).addScaledVector(facing, 0.35).normalize();
      out.copy(facing).addScaledVector(d, 0.4).normalize();
      g.card(p, d, up.set(r() - 0.5, r() - 0.5, r() - 0.5).add(facing).normalize(), out, 0.17 + r() * 0.07, 0.75 + r() * 0.3, warmth, 0.1);
    }
  };
  const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  for (let x = -1.72; x <= 1.72; x += 0.055) spray(new THREE.Vector3(x, line(x), z + 0.15), X, Z, 0.75);
  const clumps: Clump[] = [], flakes = mulberry(seed + 9);
  for (let x = -1.7; x < 1.7; x += 0.11 + flakes() * 0.1) clumps.push({ p: new THREE.Vector3(x, line(x) + 0.05, z + 0.14), d: new THREE.Vector3(1, (flakes() - 0.5) * 0.2, 0), len: 0.08 + flakes() * 0.08, w: 0.07 + flakes() * 0.025, h: 0.035 + flakes() * 0.03 });
  for (const s of [-1, 1]) {
    const half = D / 2 + 0.17, facing = new THREE.Vector3(s, 0, 0);
    for (let t = 0; t <= 1; t += 0.05) for (const e of [-1, 1]) {
      const p = new THREE.Vector3(s * (W / 2 + 0.235), H - 0.02 + (RIDGE - H) * t, e * half * (1 - t));
      spray(p, new THREE.Vector3(0, RIDGE - H, -e * half).normalize(), facing, 0.5);
      if (Math.round(t * 20) % 2 === 0) bulbs.push({ x: p.x + s * 0.05, y: p.y - 0.03, z: p.z, r: 0.014, color: warm });
    }
  }
  for (let x = -1.7; x <= 1.7; x += 0.095) bulbs.push({ x, y: line(x) - 0.05 - r() * 0.03, z: z + 0.22, r: 0.014, color: warm, twinkle: r() < 0.08 ? r() + 0.01 : 0 });
  if (look.trim === 'krapniky') {
    // krátké a dlouhé světelné krápníky, na nich ještě řada stříbrných koulí
    for (let i = 0; i <= 34; i++) { const x = -1.7 + i * 0.1, n = [2, 4, 3, 6, 3, 5][i % 6]; for (let k = 1; k <= n; k++) bulbs.push({ x, y: line(x) - 0.05 - k * 0.055, z: z + 0.2, r: 0.011, color: warm, twinkle: r() < 0.12 ? r() + 0.01 : 0 }); }
    for (let i = 0; i < 9; i++) { const x = -1.6 + i * 0.4; b.ball(x, line(x) - 0.03, z + 0.22, 0.036, { color: '#cfd3d8', rough: 0.14, metal: 0.9 }, 12); }
  } else if (look.trim === 'pomerance') {
    for (let i = 0; i < 13; i++) {
      const x = -1.62 + i * 0.27, y = line(x) - 0.05;
      if (i % 3 === 2) { for (let k = 0; k < 5; k++) b.lathe(at(x, y - 0.085 + k * 0.022, z + 0.22), [[0.012, 0], [0.036 - Math.abs(k - 1.5) * 0.007, 0.014], [0.014, 0.026]], { color: '#5a3a22', rough: 0.85 }, 9); continue; }
      b.add(new THREE.CylinderGeometry(0.052, 0.052, 0.009, 20), at(x, y - 0.04, z + 0.23, Math.PI / 2 - 0.15, 0, (r() - 0.5) * 0.5), { color: '#b9601a', rough: 0.6 });
      b.add(new THREE.CylinderGeometry(0.043, 0.043, 0.0105, 20), at(x, y - 0.04, z + 0.23, Math.PI / 2 - 0.15), { color: '#e39a35', rough: 0.45 });
      for (let k = 0; k < 4; k++) b.box(at(x, y - 0.04, z + 0.237, -0.15, 0, k * Math.PI / 4), 0.082, 0.004, 0.003, { color: '#f0c777', rough: 0.6 });
    }
  } else for (let i = 0; i <= swags; i++) {
    const x = -1.72 + i * 3.44 / swags, red: Surface = { color: '#8c1218', rough: 0.6 };
    for (const s of [-1, 1]) {
      b.add(new THREE.TorusGeometry(0.038, 0.013, 6, 12), at(x + s * 0.042, 2.25, z + 0.23, 0, 0, s * 0.35).multiply(new THREE.Matrix4().makeScale(1.25, 0.66, 2.8)), red);
      b.box(at(x + s * 0.03, 2.15, z + 0.225, 0, 0, s * 0.22), 0.026, 0.17, 0.006, red);
    }
    b.ball(x, 2.25, z + 0.235, 0.022, red, 8);
    if (i < swags) for (const q of [0.3, 0.7]) b.ball(x + q * 3.44 / swags, line(x + q * 3.44 / swags) - 0.08, z + 0.21, 0.035, q < 0.5 ? GOLD : GLASS_RED, 12);
  }
  return { solid: b.build(), garland: g.build(), bulbs, clumps };
}
