// Low-poly modely svislých dopravních značek (#213): sloupek a tabule z plochých tvarů s barvami vrcholů.
// Počátek = pata sloupku, líc hledí do +z. Symboly jsou zjednodušené, rozměry podle zmenšené řady
// značek v zastavěném území (trojúhelník 700 mm, kruh 500–600 mm), spodní hrana tabule ve výšce ~2,1 m.
// Chodecký semafor: hlava se dvěma čočkami; rozsvícenou čočku kreslí TrafficRender (PED_LAMPS).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cyl, colored } from '../physics/propModels';
import { SIGN_KINDS, type SignKind } from './signs';

const POLE = '#8f969a', BACK = '#a3a8ab', BLUE = '#1f4f9e', RED = '#c41f2b', WHITE = '#f1f1ee', YELLOW = '#f0c000';
const BLACK = '#1b1c1d', HOUSING = '#222425', LENS = '#141516', FLUO = '#c9e12c', BUTTON = '#f2c818';

/** výška středu tabule */
const PLATE_Y = 2.45;
/** líc tabule před osou sloupku (sloupek ⌀ 60 mm) */
const FRONT = 0.035;
/** odstup vrstev symbolu (aby se na dálku nepraly) */
const LAYER = 0.008;

/** hlava chodeckého semaforu: střed a polohy čoček (červená nahoře, zelená dole) v prostoru modelu */
export const PED_HEAD_Y = 2.4;
export const PED_LAMPS = { red: [0, 2.53, 0.105], green: [0, 2.27, 0.105] } as const;
/** poloměr čočky chodeckého semaforu */
export const PED_LENS_R = 0.085;

/**
 * plochý mnohoúhelník v rovině xy posunutý o (cx, cy), líc do +z (facing 1) nebo do −z (facing −1);
 * z = vzdálenost od osy sloupku na straně líce
 */
function poly(pts: [number, number][], cx: number, cy: number, z: number, c: string, facing: 1 | -1 = 1): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))));
  if (facing < 0) g.rotateY(Math.PI);
  g.translate(cx, cy, z * facing);
  return colored(g, c);
}
const circle = (r: number, seg: number, cy: number, z: number, c: string, facing: 1 | -1 = 1) => {
  const g = new THREE.CircleGeometry(r, seg);
  if (facing < 0) g.rotateY(Math.PI);
  g.translate(0, cy, z * facing);
  return colored(g, c);
};
const rect = (w: number, h: number): [number, number][] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
/** rovnostranný trojúhelník se stranou a, těžiště v 0; down = špičkou dolů */
const tri = (a: number, down = false): [number, number][] => {
  const h = a * Math.sqrt(3) / 2, s = down ? -1 : 1;
  const p: [number, number][] = [[-a / 2, -h / 3 * s], [a / 2, -h / 3 * s], [0, (2 * h / 3) * s]];
  return down ? [p[1], p[0], p[2]] : p;
};
const ngon = (n: number, r: number, rot = 0): [number, number][] => Array.from({ length: n }, (_, i) => [Math.cos(rot + i / n * Math.PI * 2) * r, Math.sin(rot + i / n * Math.PI * 2) * r]);

/** Obrysy písmen STOP v mřížce 3 × 5. Mezery uvnitř O a P nechávají prosvítat červenou tabuli. */
export const STOP_LETTERS: [number, number][][][] = [
  [[[0, 0], [3, 0], [3, 3], [1, 3], [1, 4], [3, 4], [3, 5], [0, 5], [0, 2], [2, 2], [2, 1], [0, 1]]],
  [[[1, 0], [2, 0], [2, 4], [3, 4], [3, 5], [0, 5], [0, 4], [1, 4]]],
  [
    [[0, 0], [3, 0], [3, 1], [0, 1]], [[0, 4], [3, 4], [3, 5], [0, 5]],
    [[0, 1], [1, 1], [1, 4], [0, 4]], [[2, 1], [3, 1], [3, 4], [2, 4]],
  ],
  [
    [[0, 0], [1, 0], [1, 5], [0, 5]], [[1, 4], [3, 4], [3, 5], [1, 5]],
    [[1, 2], [3, 2], [3, 3], [1, 3]], [[2, 3], [3, 3], [3, 4], [2, 4]],
  ],
];

/** sloupek do výšky top (s krytkou) */
function pole(top: number, far: boolean): THREE.BufferGeometry[] {
  return far ? [cyl(0.03, 0.03, top, 4, 0, top / 2, 0, POLE)] : [cyl(0.03, 0.03, top, 6, 0, top / 2, 0, POLE), cyl(0.033, 0.033, 0.03, 6, 0, top + 0.015, 0, '#5d6266', false)];
}

/** symbol značky na líci (vrstvy od podkladu); far = jen podklad a hlavní tvar */
function face(kind: SignKind, facing: 1 | -1, far: boolean): THREE.BufferGeometry[] {
  const Y = PLATE_Y, z0 = FRONT, z1 = FRONT + LAYER, z2 = FRONT + 2 * LAYER;
  const out: THREE.BufferGeometry[] = [];
  switch (kind) {
    case 'crossing': // IP6: modrý čtverec ve fluorescenčním žlutozeleném rámu (v Praze u přechodů běžný), bílý trojúhelník, chodec a zebra
      out.push(poly(rect(0.74, 0.74), 0, Y, z0 - LAYER, FLUO, facing));
      out.push(poly(rect(0.6, 0.6), 0, Y, z0, BLUE, facing));
      out.push(poly(tri(0.5), 0, Y - 0.02, z1, WHITE, facing));
      if (!far) {
        out.push(poly(rect(0.045, 0.15), 0.01, Y, z2, BLACK, facing));
        out.push(circle(0.03, 6, Y + 0.1, z2, BLACK, facing));
        for (const x of [-0.12, -0.04, 0.04, 0.12]) out.push(poly(rect(0.05, 0.025), x, Y - 0.1, z2, BLACK, facing));
      }
      break;
    case 'giveWay': // P4: trojúhelník špičkou dolů, červený okraj
      out.push(poly(tri(0.7, true), 0, Y, z0, RED, facing));
      out.push(poly(tri(0.46, true), 0, Y + 0.01, z1, WHITE, facing));
      break;
    case 'stop': // P6: červený osmiúhelník s bílým nápisem
      out.push(poly(ngon(8, 0.32, Math.PI / 8), 0, Y, z0, RED, facing));
      if (!far) for (const [i, letter] of STOP_LETTERS.entries()) {
        for (const outline of letter) {
          out.push(poly(outline.map(([x, y]) => [(x - 1.5 + (i - 1.5) * 3.8) * 0.03, (y - 2.5) * 0.03]),
            0, Y, z1, WHITE, facing));
        }
      }
      break;
    case 'mainRoad': // P2: kosočtverec, bílý okraj, žlutý střed
      out.push(poly(ngon(4, 0.34), 0, Y, z0, WHITE, facing));
      out.push(poly(ngon(4, 0.22), 0, Y, z1, YELLOW, facing));
      break;
    case 'oneWay': // IP4b: modrý obdélník, bílá šipka vzhůru
      out.push(poly(rect(0.5, 0.62), 0, Y, z0, BLUE, facing));
      out.push(poly(rect(0.1, 0.3), 0, Y - 0.1, z1, WHITE, facing));
      out.push(poly([[-0.15, 0], [0.15, 0], [0, 0.2]], 0, Y + 0.04, z1, WHITE, facing));
      break;
    case 'noEntry': // B2: červený kruh, bílý vodorovný pruh
      out.push(circle(0.3, far ? 10 : 18, Y, z0, RED, facing));
      out.push(poly(rect(0.42, 0.1), 0, Y, z1, WHITE, facing));
      break;
    case 'pedSignal': break;
  }
  return out;
}

/** rub tabule (šedý plech) stejného obrysu těsně za lícem, hledí do −z (sloupek je za ním) */
function back(kind: SignKind): THREE.BufferGeometry[] {
  const Y = PLATE_Y, z = -(FRONT - 0.005);
  switch (kind) {
    case 'giveWay': return [poly(tri(0.7, true), 0, Y, z, BACK, -1)];
    case 'stop': return [poly(ngon(8, 0.32, Math.PI / 8), 0, Y, z, BACK, -1)];
    case 'mainRoad': return [poly(ngon(4, 0.34), 0, Y, z, BACK, -1)];
    case 'oneWay': return [poly(rect(0.5, 0.62), 0, Y, z, BACK, -1)];
    case 'noEntry': return [circle(0.3, 12, Y, z, BACK, -1)];
    default: return [];
  }
}

function geometryOf(kind: SignKind, far: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 'pedSignal') {
    // chodecký semafor: sloupek, tmavá hlava se dvěma čočkami a stínítky
    parts.push(...pole(2.75, far));
    parts.push(box(0.26, 0.56, 0.2, 0, PED_HEAD_Y, 0, HOUSING));
    if (!far) for (const [, y, z] of [PED_LAMPS.red, PED_LAMPS.green]) {
      parts.push(circle(PED_LENS_R, 10, y, z - 0.003, LENS));
      parts.push(box(0.22, 0.015, 0.12, 0, y + 0.1, z + 0.055, HOUSING));
    }
    // žluté tlačítko pro chodce (i zvukový signál pro nevidomé) na straně chodníku
    parts.push(box(0.13, 0.25, 0.09, 0, 1.15, -0.075, BUTTON));
  } else {
    // IP6 je oboustranná (u přechodu ji vidí obě strany), ostatní mají šedý rub
    const top = PLATE_Y + (kind === 'giveWay' ? 0.2 : kind === 'oneWay' ? 0.3 : 0.29);
    parts.push(...pole(top, far));
    parts.push(...face(kind, 1, far));
    if (kind === 'crossing') parts.push(...face(kind, -1, far));
    else parts.push(...back(kind));
  }
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  return g;
}

export interface SignMesh { pos: Float32Array; nrm: Float32Array; col: Float32Array; verts: number }

const cache: (SignMesh[] | null)[] = [null, null];
/** neindexovaná pole vrcholů každého druhu (index = SIGN_KINDS); lod 1 = hrubý model */
export function signMeshes(lod: 0 | 1 = 0): SignMesh[] {
  return cache[lod] ??= SIGN_KINDS.map((k) => {
    const g = geometryOf(k, lod === 1);
    const pos = g.getAttribute('position').array as Float32Array, nrm = g.getAttribute('normal').array as Float32Array;
    const col = g.getAttribute('color').array as Float32Array;
    return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), verts: pos.length / 3 };
  });
}

/** geometrie druhu (testy) */
export function signGeometry(kind: SignKind, lod: 0 | 1 = 0): THREE.BufferGeometry { return geometryOf(kind, lod === 1); }
