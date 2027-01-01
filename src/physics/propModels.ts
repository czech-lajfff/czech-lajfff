// Low-poly modely drobných objektů (sloučené geometrie s barvou vrcholů, počátek = střed spodní podstavy).
// Procedurální z primitiv, obecné tvary bez konkrétního výrobního typu. Počty trojúhelníků hlídá
// tests/unit/cityModels.test.ts; objekty se kreslí instancovaně do 160 m (PhysicsProps).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropKind } from './propLogic';
import { COUNTER_TOP, type StallGoods } from './marketStalls';

export function colored(g: THREE.BufferGeometry, c: string): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  const col = new THREE.Color(c);
  const n = geo.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, rx = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return colored(g, c);
};
/** válec (bez podstav, když open) s osou y, střed v (x, y, z) */
export const cyl = (r0: number, r1: number, h: number, seg: number, x: number, y: number, z: number, c: string, open = true) => {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
  g.translate(x, y, z);
  return colored(g, c);
};
/** kruhová ploška (normála nahoru, nebo dolů při down) */
export const disc = (r: number, seg: number, y: number, c: string, down = false) => {
  const g = new THREE.CircleGeometry(r, seg);
  g.rotateX(down ? Math.PI / 2 : -Math.PI / 2);
  g.translate(0, y, 0);
  return colored(g, c);
};

/**
 * Bočnice lavičky z litiny: profil v rovině (z, y) vytažený do tloušťky v ose x. Noha vpředu, opěradlo vzadu
 * skloněné, područka nahoře; obrys je konvexní po částech, aby šel triangulovat bez děr.
 */
function benchSide(x: number, c: string): THREE.BufferGeometry {
  // z: + vpředu (sedí se k +z), y nahoru
  const pts: [number, number][] = [
    [0.25, 0], [0.18, 0], [0.17, 0.4], [-0.12, 0.4], [-0.2, 0], [-0.26, 0], [-0.2, 0.42],
    [-0.27, 0.9], [-0.22, 0.92], [-0.13, 0.46], [0.18, 0.46], [0.18, 0.62], [0.25, 0.62],
  ];
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false, curveSegments: 1 });
  // tvar je v rovině (x, y) → otočit, aby profil ležel v rovině (z, y): x tvaru → z, vytažení → x
  g.rotateY(-Math.PI / 2);
  g.translate(x + 0.025, 0, 0);
  return colored(g, c);
}

/** Podoby stánku: tři druhy zboží a zavřený se staženou plachtou a prázdným pultem. */
export const STALL_LOOKS = ['produce', 'flowers', 'toys', 'closed'] as const satisfies readonly (StallGoods | 'closed')[];
export type StallLook = typeof STALL_LOOKS[number];

/** oblý kus zboží: dvacetistěn s normálami koule, hrany tak nejsou vidět; spodek, který leží na ostatních, chybí (`whole` = i se spodkem) */
const lump = (r: number, x: number, y: number, z: number, c: string, flat = 1, whole = false) => {
  const all = new THREE.IcosahedronGeometry(1, 0).getAttribute('position').array, p: number[] = [];
  for (let i = 0; i < all.length; i += 9) if (whole || all[i + 1] + all[i + 4] + all[i + 7] > -1.3) p.push(...all.slice(i, i + 9));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p, 3));
  g.scale(r, r * flat, r); g.translate(x, y, z);
  return colored(g, c);
};
/** plachta viditelná z obou stran, rohy po obvodu */
const sheet = (p: readonly (readonly [number, number, number])[], c: string) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0].flatMap((i) => [...p[i]]), 3));
  g.computeVertexNormals();
  return colored(g, c);
};

/** zboží na pultu; mezi x = −0,25 a 0,15 zůstává místo, přes které prodavač podává */
function stallGoods(goods: StallGoods): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [], y = COUNTER_TOP;
  if (goods === 'produce') {
    // bedýnky: jablka, pomeranče a hrušky se švestkami (8–9 cm) po 14 kusech, zelí (18 cm)
    const crates = [['#b3261e', '#c8442f', '#6e1a15'], ['#e08a1e', '#e0a42c', '#8a5514'], ['#6f9a3a', '#87ab52', '#3d5724'], ['#d9b83a', '#7a3560', '#5a3a30']];
    [-0.96, -0.5, 0.42, 0.88].forEach((x, i) => {
      const [a, b, shade] = crates[i], cabbage = i === 2;
      parts.push(box(0.38, 0.11, 0.48, x, y + 0.055, 0.45, '#b08a58'), box(0.33, 0.02, 0.43, x, y + 0.115, 0.45, shade));
      if (cabbage) for (let k = 0; k < 7; k++) parts.push(lump(0.09, k < 6 ? x + (k % 2 ? 0.088 : -0.088) : x, y + (k < 6 ? 0.165 : 0.27), 0.45 + (k < 6 ? ((k >> 1) - 1) * 0.15 : 0.02), k % 3 ? a : b, 0.92));
      else for (let k = 0; k < 14; k++) {
        const low = k < 12;
        parts.push(lump(0.041 + (k % 3) * 0.002, low ? x + (k % 3 - 1) * 0.108 : x + (k % 2 ? 0.05 : -0.05), y + (low ? 0.15 : 0.215), 0.45 + (low ? (Math.floor(k / 3) - 1.5) * 0.108 : k % 2 ? 0.05 : -0.05), (k * 5 + (k >> 1)) % 3 ? a : b, 0.95));
      }
    });
  } else if (goods === 'flowers') {
    // kytice v kbelících
    const colors = ['#c23b5a', '#e6c53c', '#f0ece2', '#8a5fb0', '#e07a94', '#d9552b', '#f0ece2', '#b8325a'];
    [-1.08, -0.76, -0.44, 0.34, 0.66, 0.98].forEach((x, i) => {
      const z = i % 2 ? 0.62 : 0.34;
      parts.push(cyl(0.1, 0.08, 0.2, 6, x, y + 0.1, z, i % 2 ? '#5d6b66' : '#8b9490'));
      parts.push(lump(0.125, x, y + 0.23, z, '#3f6b34', 0.95, true), lump(0.036, x, y + 0.37, z, colors[i], 0.85));
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + i; parts.push(lump(0.034, x + Math.sin(a) * 0.082, y + (k % 2 ? 0.35 : 0.325), z + Math.cos(a) * 0.082, colors[i], 0.85)); }
    });
  } else {
    // dřevěné hračky a suvenýry: vláček, koník, kostky, skládací věž
    const wood = '#c79a5e', red = '#b5402f', blue = '#3f6f94', green = '#5f8a45';
    for (const [x, c] of [[-1.1, red], [-0.84, blue], [-0.58, green]] as const) parts.push(box(0.2, 0.1, 0.12, x, y + 0.09, 0.62, c), box(0.22, 0.05, 0.16, x, y + 0.025, 0.62, wood));
    parts.push(box(0.09, 0.1, 0.12, -1.05, y + 0.19, 0.62, wood));
    parts.push(box(0.26, 0.1, 0.09, -0.8, y + 0.22, 0.28, wood), box(0.07, 0.2, 0.07, -0.68, y + 0.32, 0.28, wood), box(0.14, 0.07, 0.07, -0.63, y + 0.41, 0.28, wood));
    for (const x of [-0.9, -0.7]) parts.push(box(0.04, 0.18, 0.09, x, y + 0.09, 0.28, red));
    parts.push(box(0.1, 0.1, 0.1, 0.36, y + 0.05, 0.6, red), box(0.1, 0.1, 0.1, 0.49, y + 0.05, 0.6, blue), box(0.1, 0.1, 0.1, 0.43, y + 0.15, 0.6, green));
    for (const [i, c] of [red, wood, blue].entries()) parts.push(cyl(0.11 - i * 0.03, 0.12 - i * 0.03, 0.09, 6, 0.82, y + 0.045 + i * 0.09, 0.42, c, false));
  }
  return parts;
}

/** výška (m), nad kterou je na stánku jen markýza: sníh na ni padá, na pult a zboží pod ní ne */
export const AWNING_Y = 2.2;

/** trhový stánek: pult s čelem, sloupky a šikmá pruhovaná markýza s lambrekýnem; zavřený má místo zboží staženou plachtu */
export function stallGeometry(look: StallLook): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(box(2.6, 0.9, 1.0, 0, 0.45, 0.4, '#8a6038'));
  parts.push(box(2.66, 0.05, 1.08, 0, 0.92, 0.4, '#b98a55'));
  parts.push(box(2.5, 0.6, 0.02, 0, 0.45, 0.91, '#a5764a'));
  for (const [x, z, h] of [[-1.3, 0.92, 2.25], [1.3, 0.92, 2.25], [-1.3, -0.85, 2.7], [1.3, -0.85, 2.7]]) { const post = cyl(0.04, 0.04, h, 4, x, h / 2, z, '#5a3d22'); post.computeVertexNormals(); parts.push(post); }
  // markýza od zadních sloupků (2,7 m) k předním (2,25 m) s přesahem dopředu; lambrekýn jen jako čelní ploška
  const slope = Math.atan2(0.45, 1.77 + 0.4);
  for (let i = 0; i < 6; i++) {
    const c = i % 2 ? '#f2efe6' : '#b8322a', w = 2.9 / 6, x = -1.45 + (i + 0.5) * w;
    parts.push(box(w, 0.04, 2.25, x, 2.5, 0.12, c, slope));
    if (look !== 'closed') { const v = new THREE.PlaneGeometry(w, 0.22); v.translate(x, 2.15, 1.2); parts.push(colored(v, c)); }
    // stažená plachta vpředu v mírných záhybech, zezadu zůstává vidět prázdný pult
    else { const a = x - w / 2, b = x + w / 2, za = i % 2 ? 1.22 : 1.14, zb = i % 2 ? 1.14 : 1.22; parts.push(sheet([[a, 0.55, za], [b, 0.55, zb], [b, 2.28, 1.18], [a, 2.28, 1.18]], i % 2 ? '#8f8b78' : '#9a9682')); }
  }
  if (look === 'closed') for (const x of [-1.4, 1.4]) parts.push(sheet([[x, 0.55, 1.18], [x, 0.55, -0.88], [x, 2.7, -0.88], [x, 2.28, 1.18]], '#949079'));
  else parts.push(...stallGoods(look));
  const g = mergeGeometries(parts)!; // normály mají díly vlastní: oblé zboží by přepočet zase zhranatil
  g.computeBoundingSphere();
  return g;
}

export function propGeometry(kind: PropKind): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  switch (kind) {
    case 'ball': {
      const g = new THREE.IcosahedronGeometry(0.12, 1);
      g.translate(0, 0.12, 0);
      const shell = colored(g, '#e8d9af'), color = shell.getAttribute('color');
      for (let i = 0; i < color.count; i++) if (Math.floor(i / 12) % 4 === 0) color.setXYZ(i, 0.05, 0.12, 0.23);
      parts.push(shell);
      break;
    }
    case 'parcel':
      parts.push(box(0.48, 0.32, 0.38, 0, 0.16, 0, '#b78c5e'),
        box(0.055, 0.322, 0.382, 0, 0.161, 0, '#d6bb90'));
      break;
    case 'cart': {
      const steel = '#9da6a7';
      parts.push(box(0.48, 0.04, 0.7, 0, 0.42, 0, steel),
        box(0.54, 0.05, 0.05, 0, 0.93, -0.43, '#344c54'));
      for (const x of [-0.23, 0.23]) {
        parts.push(box(0.03, 0.8, 0.03, x, 0.53, -0.34, steel, -0.22),
          box(0.03, 0.33, 0.03, x, 0.58, 0.34, steel));
        for (const y of [0.55, 0.73]) parts.push(box(0.026, 0.026, 0.69, x, y, 0, steel));
        for (const z of [-0.31, 0.31]) {
          parts.push(box(0.03, 0.28, 0.03, x, 0.27, z, steel));
          const wheel = new THREE.CylinderGeometry(0.08, 0.08, 0.05, 6);
          parts.push(colored(wheel.rotateZ(Math.PI / 2).translate(x, 0.08, z), '#353839'));
        }
      }
      for (const z of [-0.34, 0.34]) for (const y of [0.55, 0.73]) parts.push(box(0.46, 0.026, 0.026, 0, y, z, steel));
      break;
    }
    case 'cone': {
      parts.push(box(0.42, 0.04, 0.42, 0, 0.02, 0, '#e8581c'));
      const c = new THREE.ConeGeometry(0.18, 0.68, 10); c.translate(0, 0.38, 0); parts.push(colored(c, '#f26a1b'));
      const band = new THREE.CylinderGeometry(0.1, 0.125, 0.12, 10, 1, true); band.translate(0, 0.42, 0); parts.push(colored(band, '#f4f4f4'));
      break;
    }
    case 'bin': {
      // odpadkový koš: válcová nádoba zavěšená na sloupku, okraj, stříška proti dešti a tmavý otvor
      const body = '#3b5444', dark = '#1d2621';
      parts.push(cyl(0.27, 0.24, 0.66, 8, 0, 0.47, 0, body));
      parts.push(disc(0.24, 8, 0.14, body, true));
      parts.push(cyl(0.29, 0.29, 0.06, 8, 0, 0.8, 0, '#2c4034'));
      parts.push(disc(0.27, 8, 0.77, dark));
      parts.push(box(0.07, 1.1, 0.07, 0, 0.55, -0.31, dark));
      parts.push(cyl(0.05, 0.33, 0.16, 8, 0, 1.0, 0, '#2c4034'));
      // dvě vzpěry, stříška jinak visí nad okrajem ve vzduchu
      for (const x of [-0.25, 0.25]) parts.push(cyl(0.018, 0.018, 0.13, 3, x, 0.885, 0, dark));
      break;
    }
    case 'bench': {
      // parková lavička: dvě latě sedáku, dvě latě opěradla, litinové bočnice s područkami
      const wood = '#8a5a32', iron = '#24282a';
      for (const z of [0.1, -0.06]) parts.push(box(1.8, 0.04, 0.14, 0, 0.48, z, wood));
      for (const y of [0.62, 0.78]) parts.push(box(1.8, 0.1, 0.035, 0, y, -0.14 - (y - 0.62) * 0.22, wood, -0.17));
      for (const x of [-0.78, 0.78]) parts.push(benchSide(x, iron));
      break;
    }
    case 'crate': {
      parts.push(box(0.8, 0.8, 0.8, 0, 0.4, 0, '#a77b45'));
      for (const y of [0.15, 0.65]) parts.push(box(0.82, 0.08, 0.82, 0, y, 0, '#7e5a30'));
      break;
    }
    case 'stall': return stallGeometry('produce');
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
