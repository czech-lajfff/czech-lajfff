// Low-poly zvířata pro Zoo Praha: jedna sloučená geometrie na druh (barvy ve vrcholech), instancovaná,
// nohy se kývají ve vertex shaderu (atribut aLeg = [strana, výška kloubu, z kloubu], instance aAnim = [fáze, chůze]).
import * as THREE from 'three';
import { part, mergeParts } from './common';

export type SpeciesId = 'elephant' | 'giraffe' | 'zebra' | 'gorilla' | 'sealion' | 'penguin' | 'cheetah' | 'leopard' | 'flamingo' | 'polarbear' | 'hippo';

export interface SpeciesDef {
  id: SpeciesId;
  /** jméno do fotopasu Zoo (1. pád množného čísla) */
  name: string;
  /** anglický název (zobrazení přes loc()) */
  nameEn: string;
  /** rychlost chůze m/s */
  speed: number;
  /** pohyb ve vodě (lachtani): tělo napůl ponořené */
  swims?: boolean;
  /** kolébavá chůze (tučňáci) */
  waddle?: boolean;
  /** frekvence kroku */
  step: number;
}

export const SPECIES: Record<SpeciesId, SpeciesDef> = {
  elephant: { id: 'elephant', name: 'Sloni indičtí', nameEn: 'Indian elephants', speed: 0.9, step: 4 },
  giraffe: { id: 'giraffe', name: 'Žirafy', nameEn: 'Giraffes', speed: 1.1, step: 4.5 },
  zebra: { id: 'zebra', name: 'Zebry', nameEn: 'Zebras', speed: 1.4, step: 7 },
  gorilla: { id: 'gorilla', name: 'Gorily nížinné', nameEn: 'Western lowland gorillas', speed: 0.6, step: 5 },
  sealion: { id: 'sealion', name: 'Lachtani', nameEn: 'Sea lions', speed: 1.6, swims: true, step: 3 },
  penguin: { id: 'penguin', name: 'Tučňáci Humboldtovi', nameEn: 'Humboldt penguins', speed: 0.5, waddle: true, step: 9 },
  cheetah: { id: 'cheetah', name: 'Gepardi', nameEn: 'Cheetahs', speed: 1.5, step: 8 },
  leopard: { id: 'leopard', name: 'Levharti', nameEn: 'Leopards', speed: 1.0, step: 7 },
  flamingo: { id: 'flamingo', name: 'Plameňáci', nameEn: 'Flamingos', speed: 0.4, step: 5 },
  polarbear: { id: 'polarbear', name: 'Lední medvědi', nameEn: 'Polar bears', speed: 0.8, step: 5 },
  hippo: { id: 'hippo', name: 'Hroši', nameEn: 'Hippos', speed: 0.5, step: 4 },
};

type P = Parameters<typeof part>[1];
type V3 = [number, number, number];
const box = (w: number, h: number, d: number, o: P) => part(new THREE.BoxGeometry(w, h, d), o);
/** komolý kužel s osou y; open = bez podstav (končetiny, krky – podstavy jsou schované v těle) */
const tube = (r0: number, r1: number, h: number, o: P, seg = 6, open = true) => part(new THREE.CylinderGeometry(r0, r1, h, seg, 1, open), o);
/** elipsoid s poloosami (rx, ry, rz) */
const ell = (rx: number, ry: number, rz: number, o: P, w = 6, hs = 4) => part(new THREE.SphereGeometry(1, w, hs), { ...o, scale: [rx, ry, rz] });
const cone = (r: number, h: number, o: P, seg = 4) => part(new THREE.ConeGeometry(r, h, seg), o);

/**
 * Noha od země ke kloubu (zúžená dolů) s kopytem nebo tlapou; kývá se ve vertex shaderu kolem kloubu
 * (aLeg = [strana, výška kloubu, z kloubu]).
 */
function leg(x: number, z: number, hip: number, rTop: number, rBot: number, color: string, side: number, foot?: string): THREE.BufferGeometry[] {
  const extra = { aLeg: [side, hip, z] };
  const out = [tube(rTop, rBot, hip, { color, pos: [x, hip / 2, z], extra })];
  if (foot) out.push(tube(rBot * 1.12, rBot * 1.22, Math.min(0.12, hip * 0.1), { color: foot, pos: [x, Math.min(0.06, hip * 0.05), z], extra }));
  return out;
}
/** čtyři nohy: ±w do stran, ±l dopředu a dozadu; diagonální páry se kývají spolu */
const quad = (w: number, l: number, hip: number, rTop: number, rBot: number, color: string, foot?: string) => [
  ...leg(-w, l, hip, rTop, rBot, color, 1, foot), ...leg(w, l, hip, rTop, rBot, color, -1, foot),
  ...leg(-w, -l, hip, rTop, rBot, color, -1, foot), ...leg(w, -l, hip, rTop, rBot, color, 1, foot),
];

/**
 * Skvrny a pruhy na neotočeném elipsoidu (střed c, poloosy r): pětiúhelník velikosti (šířka, výška) na povrchu ve
 * směru d (od středu), natočený podle normály. Vrcholy low-poly elipsoidu leží na ideálním povrchu, plošky mezi
 * nimi níž; skvrna proto sedí o 3,5 % pod ideálním povrchem a přesahuje plošky jen nepatrně.
 */
function spots(c: V3, r: V3, dirs: V3[], size: [number, number], color: string): THREE.BufferGeometry[] {
  const z = new THREE.Vector3(0, 0, 1), n = new THREE.Vector3(), q = new THREE.Quaternion();
  return dirs.map((d, i) => {
    const t = 1 / Math.hypot(d[0] / r[0], d[1] / r[1], d[2] / r[2]);
    const px = d[0] * t, py = d[1] * t, pz = d[2] * t;
    n.set(px / r[0] ** 2, py / r[1] ** 2, pz / r[2] ** 2).normalize();
    const g = new THREE.CircleGeometry(1, 5, i * 0.9);
    g.scale(size[0] * (0.8 + (i % 3) * 0.15), size[1] * (0.85 + (i % 2) * 0.2), 1);
    g.applyQuaternion(q.setFromUnitVectors(z, n));
    return part(g, { color, pos: [c[0] + px * 0.965 + n.x * 0.004, c[1] + py * 0.965 + n.y * 0.004, c[2] + pz * 0.965 + n.z * 0.004] });
  });
}
/** směry skvrn po obou bocích (zrcadlené podle x) */
const sides = (list: [number, number, number][]): V3[] => list.flatMap(([x, y, z]) => [[x, y, z], [-x, y, z * 0.8 + 0.1]] as V3[]);

/** strop trojúhelníků jednoho zvířete (tests/unit/cityModels.test.ts); v Zoo je 44 zvířat v 11 instancovaných meších */
export const ANIMAL_MAX_TRIS = 400;

/**
 * Geometrie druhu: hlava míří na +z, počátek na zemi pod středem těla. Oblá těla z nízkých elipsoidů, zúžené nohy
 * s kopyty a tlapami, uši, ocasy, skvrny a pruhy jako plošky na povrchu. Procedurální, ≤ 400 trojúhelníků.
 */
export function speciesGeometry(id: SpeciesId): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  switch (id) {
    case 'elephant': {
      const c = '#8b8781', d = '#77726c';
      parts.push(ell(0.95, 0.95, 1.5, { color: c, pos: [0, 2.2, 0] }, 8, 5));
      parts.push(...quad(0.55, 0.95, 1.5, 0.36, 0.31, c, '#a49f97'));
      parts.push(ell(0.58, 0.68, 0.58, { color: c, pos: [0, 2.8, 1.7] }, 7, 5));
      for (const s of [-1, 1]) parts.push(ell(0.06, 0.45, 0.38, { color: d, pos: [s * 0.6, 2.72, 1.5], rot: [0, s * 0.45, 0] }));
      // chobot ve třech dílech, konec mírně stočený dopředu
      parts.push(tube(0.18, 0.24, 0.8, { color: c, pos: [0, 2.2, 2.2], rot: [0.3, 0, 0] }));
      parts.push(tube(0.12, 0.17, 0.8, { color: c, pos: [0, 1.48, 2.36], rot: [0.12, 0, 0] }));
      parts.push(tube(0.1, 0.12, 0.3, { color: c, pos: [0, 1.0, 2.48], rot: [-0.7, 0, 0] }));
      for (const s of [-1, 1]) parts.push(cone(0.05, 0.42, { color: '#efe7d2', pos: [s * 0.24, 2.18, 2.3], rot: [1.95, 0, 0] }, 5));
      parts.push(tube(0.025, 0.045, 1.0, { color: c, pos: [0, 1.85, -1.55], rot: [0.3, 0, 0] }, 4));
      break;
    }
    case 'giraffe': {
      const c = '#dcaa4a', d = '#7d4f22';
      const body: V3 = [0, 2.2, 0], br: V3 = [0.44, 0.5, 0.95];
      parts.push(ell(br[0], br[1], br[2], { color: c, pos: body }, 8, 5));
      parts.push(...quad(0.24, 0.62, 1.95, 0.085, 0.055, c, '#3b2a1c'));
      parts.push(tube(0.12, 0.24, 2.3, { color: c, pos: [0, 3.45, 0.95], rot: [0.42, 0, 0] }));
      parts.push(box(0.05, 1.9, 0.08, { color: d, pos: [0, 3.5, 0.78], rot: [0.42, 0, 0] }));
      parts.push(ell(0.14, 0.15, 0.36, { color: c, pos: [0, 4.6, 1.6], rot: [0.4, 0, 0] }));
      for (const s of [-1, 1]) {
        parts.push(tube(0.03, 0.035, 0.24, { color: d, pos: [s * 0.07, 4.85, 1.38] }, 4));
        parts.push(cone(0.05, 0.18, { color: c, pos: [s * 0.16, 4.72, 1.36], rot: [0, 0, -s * 1.3] }));
      }
      parts.push(tube(0.02, 0.03, 0.9, { color: c, pos: [0, 2.0, -1.05], rot: [0.25, 0, 0] }, 4), cone(0.05, 0.18, { color: d, pos: [0, 1.5, -1.17], rot: [Math.PI, 0, 0] }));
      parts.push(...spots(body, br, sides([[1, 0.35, 0.6], [1, -0.2, 0.35], [1, 0.45, 0.05], [1, -0.25, -0.2], [1, 0.3, -0.5], [1, -0.1, -0.8], [0.6, 0.8, 0.3], [0.6, 0.8, -0.35]]), [0.17, 0.14], '#94582a'));
      break;
    }
    case 'zebra': {
      // tělo z pruhů: krátké válce podél osy z s eliptickým profilem, střídavě bílé a černé
      const W = '#f0f0ea', B = '#1c1c1c', L = 0.88, R = 0.34, n = 7, z0 = -0.75, dz = 1.5 / n;
      const rad = (z: number) => R * Math.sqrt(Math.max(0.05, 1 - (z / L) ** 2));
      for (let i = 0; i < n; i++) {
        const a = z0 + i * dz, b = a + dz;
        parts.push(tube(rad(b), rad(a), dz, { color: i % 2 ? B : W, pos: [0, 1.15, (a + b) / 2], rot: [Math.PI / 2, 0, 0], scale: [0.88, 1, 1] }));
      }
      parts.push(cone(rad(0.75), 0.14, { color: W, pos: [0, 1.15, 0.82], rot: [Math.PI / 2, 0, 0], scale: [0.88, 1, 1] }, 6));
      parts.push(cone(rad(-0.75), 0.14, { color: W, pos: [0, 1.15, -0.82], rot: [-Math.PI / 2, 0, 0], scale: [0.88, 1, 1] }, 6));
      parts.push(...quad(0.17, 0.52, 0.9, 0.07, 0.045, '#e8e8e2', B));
      for (let i = 0; i < 3; i++) parts.push(tube(0.12 - i * 0.012, 0.15 - i * 0.012, 0.25, { color: i % 2 ? B : W, pos: [0, 1.38 + i * 0.17, 0.82 + i * 0.12], rot: [0.62, 0, 0] }));
      parts.push(box(0.05, 0.62, 0.1, { color: B, pos: [0, 1.6, 0.86], rot: [0.62, 0, 0] }));
      parts.push(ell(0.11, 0.13, 0.3, { color: W, pos: [0, 1.82, 1.18], rot: [0.95, 0, 0] }));
      parts.push(ell(0.085, 0.08, 0.09, { color: B, pos: [0, 1.62, 1.38] }, 5, 4));
      for (const s of [-1, 1]) parts.push(cone(0.045, 0.16, { color: W, pos: [s * 0.08, 2.03, 1.02], rot: [-0.3, 0, -s * 0.3] }));
      parts.push(tube(0.015, 0.025, 0.6, { color: B, pos: [0, 0.95, -0.9], rot: [0.3, 0, 0] }, 4));
      break;
    }
    case 'gorilla': {
      const c = '#2a2827', f = '#1a1716';
      parts.push(ell(0.45, 0.55, 0.38, { color: c, pos: [0, 1.05, 0.05], rot: [0.5, 0, 0] }, 8, 5));
      parts.push(ell(0.36, 0.22, 0.32, { color: '#67635f', pos: [0, 1.12, -0.22], rot: [0.5, 0, 0] }));
      parts.push(ell(0.24, 0.26, 0.24, { color: c, pos: [0, 1.6, 0.4] }));
      parts.push(box(0.36, 0.08, 0.1, { color: c, pos: [0, 1.7, 0.58] }));
      parts.push(ell(0.15, 0.13, 0.08, { color: f, pos: [0, 1.55, 0.6] }));
      // dlouhé paže (chůze po kotnících) a krátké nohy
      parts.push(...leg(-0.44, 0.4, 1.0, 0.13, 0.09, c, 1, f), ...leg(0.44, 0.4, 1.0, 0.13, 0.09, c, -1, f));
      parts.push(...leg(-0.25, -0.22, 0.6, 0.16, 0.11, c, -1, f), ...leg(0.25, -0.22, 0.6, 0.16, 0.11, c, 1, f));
      break;
    }
    case 'sealion': {
      const c = '#4b3a2c', d = '#3a2c22';
      parts.push(ell(0.32, 0.28, 0.9, { color: c, pos: [0, 0.32, -0.1] }, 8, 5));
      parts.push(ell(0.24, 0.3, 0.3, { color: c, pos: [0, 0.6, 0.6], rot: [-0.5, 0, 0] }));
      parts.push(ell(0.15, 0.15, 0.22, { color: d, pos: [0, 0.84, 0.86] }));
      parts.push(ell(0.08, 0.07, 0.1, { color: '#2a1f18', pos: [0, 0.8, 1.07] }, 5, 4));
      for (const s of [-1, 1]) parts.push(ell(0.26, 0.03, 0.12, { color: d, pos: [s * 0.38, 0.14, 0.45], rot: [0, -s * 0.3, s * 0.3], extra: { aLeg: [s, 0.3, 0.45] } }));
      for (const s of [-1, 1]) parts.push(ell(0.1, 0.03, 0.22, { color: d, pos: [s * 0.13, 0.12, -1.02], rot: [0, s * 0.4, 0] }));
      break;
    }
    case 'penguin': {
      const k = '#1b1b1d';
      parts.push(ell(0.17, 0.3, 0.16, { color: k, pos: [0, 0.38, 0] }, 7, 5));
      parts.push(ell(0.14, 0.25, 0.1, { color: '#f4f4f0', pos: [0, 0.35, 0.075] }));
      parts.push(ell(0.1, 0.11, 0.11, { color: k, pos: [0, 0.72, 0.02] }));
      parts.push(box(0.2, 0.03, 0.02, { color: '#f4f4f0', pos: [0, 0.66, 0.1] }));
      parts.push(cone(0.03, 0.13, { color: '#3a3330', pos: [0, 0.7, 0.18], rot: [Math.PI / 2, 0, 0] }));
      for (const s of [-1, 1]) parts.push(box(0.08, 0.03, 0.13, { color: '#4a3436', pos: [s * 0.07, 0.015, 0.05], extra: { aLeg: [s, 0.1, 0.04] } }));
      for (const s of [-1, 1]) parts.push(ell(0.03, 0.15, 0.06, { color: k, pos: [s * 0.17, 0.42, 0], rot: [0, 0, s * 0.25] }));
      break;
    }
    case 'cheetah':
    case 'leopard': {
      const cheetah = id === 'cheetah';
      const c = cheetah ? '#d8b25a' : '#c49442', d = '#2e2117', light = '#efe2c2';
      const body: V3 = [0, 0.82, 0], br: V3 = cheetah ? [0.2, 0.23, 0.62] : [0.23, 0.26, 0.64];
      parts.push(ell(br[0], br[1], br[2], { color: c, pos: body }, 8, 5));
      parts.push(...quad(0.12, 0.44, 0.74, 0.06, 0.035, c, c));
      parts.push(ell(0.15, 0.13, 0.17, { color: c, pos: [0, 1.0, 0.75] }));
      parts.push(ell(0.08, 0.06, 0.08, { color: light, pos: [0, 0.95, 0.9] }, 5, 4));
      for (const s of [-1, 1]) parts.push(cone(0.05, 0.1, { color: c, pos: [s * 0.1, 1.13, 0.7] }));
      parts.push(tube(0.025, 0.035, 0.5, { color: c, pos: [0, 0.72, -0.78], rot: [-0.9, 0, 0] }, 4));
      parts.push(tube(0.02, 0.025, 0.42, { color: d, pos: [0, 0.48, -0.98], rot: [-0.2, 0, 0] }, 4));
      parts.push(...spots(body, br, sides([[1, 0.4, 0.5], [1, -0.1, 0.25], [1, 0.3, -0.05], [1, -0.25, -0.35], [1, 0.25, -0.6], [0.5, 0.9, 0.2]]), cheetah ? [0.04, 0.04] : [0.06, 0.05], d));
      break;
    }
    case 'flamingo': {
      const c = '#f39cb4', l = '#e07a96';
      parts.push(ell(0.2, 0.17, 0.32, { color: c, pos: [0, 1.0, 0] }, 7, 5));
      parts.push(ell(0.12, 0.05, 0.14, { color: '#d9708e', pos: [0, 1.06, -0.32], rot: [0.35, 0, 0] }, 5, 4));
      // esovitý krk ze tří dílů
      parts.push(tube(0.04, 0.05, 0.36, { color: c, pos: [0, 1.22, 0.32], rot: [0.6, 0, 0] }, 4));
      parts.push(tube(0.035, 0.04, 0.34, { color: c, pos: [0, 1.48, 0.36], rot: [-0.45, 0, 0] }, 4));
      parts.push(tube(0.03, 0.035, 0.22, { color: c, pos: [0, 1.7, 0.27], rot: [0.2, 0, 0] }, 4));
      parts.push(ell(0.055, 0.055, 0.08, { color: c, pos: [0, 1.82, 0.3] }, 5, 4));
      parts.push(tube(0.022, 0.03, 0.08, { color: '#f6dde3', pos: [0, 1.78, 0.39], rot: [1.9, 0, 0] }, 4), cone(0.022, 0.07, { color: '#1e1e1e', pos: [0, 1.73, 0.43], rot: [2.6, 0, 0] }));
      parts.push(...leg(-0.05, 0, 0.88, 0.02, 0.016, l, 1, l), ...leg(0.05, 0, 0.88, 0.02, 0.016, l, -1, l));
      break;
    }
    case 'polarbear': {
      const c = '#efece2', p = '#e2ddcf';
      parts.push(ell(0.5, 0.5, 1.05, { color: c, pos: [0, 1.0, -0.05] }, 8, 5));
      parts.push(ell(0.42, 0.45, 0.45, { color: c, pos: [0, 1.08, 0.6] }));
      parts.push(ell(0.24, 0.23, 0.34, { color: c, pos: [0, 1.06, 1.15], rot: [0.2, 0, 0] }));
      parts.push(ell(0.13, 0.11, 0.15, { color: c, pos: [0, 0.98, 1.45] }, 5, 4));
      parts.push(ell(0.04, 0.035, 0.03, { color: '#151515', pos: [0, 1.0, 1.6] }, 4, 3));
      for (const s of [-1, 1]) parts.push(cone(0.05, 0.08, { color: p, pos: [s * 0.15, 1.27, 1.06] }));
      parts.push(...quad(0.3, 0.68, 0.72, 0.17, 0.14, c, p));
      break;
    }
    case 'hippo': {
      const c = '#7a6668', m = '#9a8183';
      parts.push(ell(0.75, 0.6, 1.35, { color: c, pos: [0, 0.98, 0] }, 8, 5));
      parts.push(ell(0.48, 0.42, 0.5, { color: c, pos: [0, 1.12, 1.4] }));
      parts.push(ell(0.55, 0.32, 0.35, { color: m, pos: [0, 0.96, 1.82] }));
      for (const s of [-1, 1]) {
        parts.push(ell(0.09, 0.08, 0.09, { color: c, pos: [s * 0.3, 1.5, 1.42] }, 4, 3));
        parts.push(cone(0.06, 0.1, { color: c, pos: [s * 0.32, 1.55, 1.2] }));
      }
      parts.push(...quad(0.48, 0.85, 0.55, 0.22, 0.2, c, '#5e4d4f'));
      parts.push(cone(0.06, 0.25, { color: c, pos: [0, 1.0, -1.42], rot: [-Math.PI / 2 - 0.4, 0, 0] }));
      break;
    }
  }
  return mergeParts(parts);
}

/** materiál zvířat: barvy ve vrcholech + kývání nohou (uTime sdílený) */
export function animalMaterial(uTime: { value: number }, step: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.uniforms.uStep = { value: step };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aLeg;\nattribute vec2 aAnim;\nuniform float uTime;\nuniform float uStep;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (aLeg.x != 0.0) {
          float a = sin(uTime * uStep + aAnim.x) * 0.5 * aAnim.y * aLeg.x;
          float dy = transformed.y - aLeg.y, dz = transformed.z - aLeg.z;
          float c = cos(a), s = sin(a);
          transformed.y = aLeg.y + dy * c - dz * s;
          transformed.z = aLeg.z + dy * s + dz * c;
        }`);
  };
  m.customProgramCacheKey = () => 'zoo-animal';
  return m;
}
