// Low-poly modely mobiliáře z OSM (TileData.furn): počátek = střed spodní podstavy, model hledí do +z (k cestě),
// přístřešek zastávky otevřenou stranou.
// Obecné tvary bez konkrétního výrobce a bez reklam. Lavička a koš jsou stejné modely jako u drobných objektů
// (physics/propModels.ts). Kolizní obdélník FURN_FOOT kopíruje půdorys; stropy trojúhelníků hlídá
// tests/unit/furniture.test.ts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FURN_KINDS } from '../data/worldCodec.mjs';
import { box, cyl, disc, colored, propGeometry } from '../physics/propModels';

export type FurnKind = 'bench' | 'waste_basket' | 'bollard' | 'bicycle_parking' | 'drinking_water' | 'advertising_column' | 'picnic_table' | 'recycling' | 'shelter' | 'cafe_table' | 'parasol' | 'planter' | 'table_tennis';
export const FURN = FURN_KINDS as FurnKind[];

export { FURN_FOOT } from './furnitureFoot';

const IRON = '#2a2e30';
const CAFE_METAL = '#2b2d2f', CAFE_TOP = '#d9d4c8', CAFE_WOOD = '#7b5434', PARASOL = '#ece4cf', PARASOL_UNDER = '#cfc6ae';
/** přístřešek zastávky: tmavá kovová kostra, střecha, lavička, boční panel bez reklamy; sklo zvlášť (shelterGlass) */
const FRAME = '#3a4044', ROOF = '#4a5257', PANEL = '#dfe4e5';

/**
 * Čtyři boky komolého jehlanu bez podstav (8 trojúhelníků): šířka a hloubka `w` × `d` platí pro užší konec,
 * `k` je poměr druhého konce k němu (< 1 = dole užší než nahoře, > 1 = dole širší).
 */
function frustum(w: number, d: number, k: number, h: number, x: number, y: number, c: string): THREE.BufferGeometry {
  const up = k < 1, r = Math.SQRT1_2;
  const g = new THREE.CylinderGeometry(r, r * k, h, 4, 1, true);
  g.rotateY(Math.PI / 4);
  g.scale(up ? w : w / k, 1, up ? d : d / k);
  g.translate(x, y + h / 2, 0);
  return colored(g, c);
}

/** tříděný odpad zleva: plast, papír, sklo barevné, sklo čiré */
const RECYCLING = ['#d6ac1e', '#2d5fa6', '#2f7a3d', '#e7e7e2'], LID = '#2d3133';
/** boky nádoby na odpad: dole se zužuje a tmavne */
function binBody(x: number, c: string, h: number): THREE.BufferGeometry {
  const g = frustum(0.94, 0.9, 0.9, h, x, 0, c), p = g.getAttribute('position'), col = g.getAttribute('color');
  for (let v = 0; v < p.count; v++) if (p.getY(v) < 0.01) col.setXYZ(v, col.getX(v) * 0.55, col.getY(v) * 0.55, col.getZ(v) * 0.55);
  return g;
}
/** společné víko tří tmavých nádob pro hrubý model: boky se zkosením a horní plocha (10 trojúhelníků) */
function binLids(): THREE.BufferGeometry {
  const x = -0.51, g = frustum(3.02, 0.96, 1, 0.13, x, 1.15, LID), p = g.getAttribute('position');
  for (let v = 0; v < p.count; v++) if (p.getY(v) > 1.27) p.setXYZ(v, p.getX(v) - Math.sign(p.getX(v) - x) * 0.1, p.getY(v), p.getZ(v) * 0.8);
  const top = new THREE.PlaneGeometry(2.82, 0.768); top.rotateX(-Math.PI / 2); top.translate(x, 1.28, 0);
  return mergeGeometries([g, colored(top, LID)])!;
}

/** deska bez hran pro hrubý model (4 trojúhelníky): přední a zadní stěna `thick` od sebe, ať se při stínování neperou */
function slab(w: number, h: number, thick: number, x: number, y: number, z: number, yaw: number, c: string): THREE.BufferGeometry[] {
  return [0, Math.PI].map((back) => {
    const g = new THREE.PlaneGeometry(w, h); g.translate(0, 0, thick / 2); g.rotateY(yaw + back); g.translate(x, y, z);
    return colored(g, c);
  });
}

/** čtvercová vodorovná deska bez hran pro hrubý model: horní a spodní stěna (4 trojúhelníky) */
function flats(size: number, x: number, top: number, bottom: number, z: number, c: string): THREE.BufferGeometry[] {
  return [[top, -1], [bottom, 1]].map(([y, turn]) => {
    const g = new THREE.PlaneGeometry(size, size); g.rotateX(turn * Math.PI / 2); g.translate(x, y, z);
    return colored(g, c);
  });
}

/** kvádr nebo válec bez spodní stěny (jen pro díly, které leží na zemi); `hidden` = odkud výš končí díl uvnitř jiného */
function openBottom(g: THREE.BufferGeometry, hidden = Infinity): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry(), keep: number[] = [], p = g.getAttribute('position');
  for (let i = 0; i < p.count; i += 3) {
    const y = [p.getY(i), p.getY(i + 1), p.getY(i + 2)];
    if (Math.max(...y) > 0.001 && Math.min(...y) < hidden) keep.push(i, i + 1, i + 2);
  }
  for (const name of ['position', 'normal', 'color']) {
    const a = g.getAttribute(name).array;
    out.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(keep.flatMap((i) => [a[3 * i], a[3 * i + 1], a[3 * i + 2]])), 3));
  }
  return out;
}

function geometryOf(kind: FurnKind): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  switch (kind) {
    case 'table_tennis': {
      parts.push(box(1.525, 0.09, 2.74, 0, 0.715, 0, '#748983'));
      for (const z of [-0.77, 0.77]) parts.push(box(1.2, 0.67, 0.24, 0, 0.335, z, '#9b9b8e'));
      // Síť sahá 15,25 cm za obě postranní čáry; její horní hrana je 15,25 cm nad deskou.
      parts.push(box(1.83, 0.1525, 0.025, 0, 0.83625, 0, '#545c5d'));
      for (const x of [-0.9025, 0.9025]) parts.push(box(0.025, 0.1525, 0.04, x, 0.83625, 0, '#3c4243'));
      // Bílé postranní a koncové čáry široké 20 mm; středová čára pro čtyřhru má 3 mm.
      for (const x of [-0.7525, 0.7525]) parts.push(box(0.02, 0.002, 2.74, x, 0.761, 0, '#efeee6'));
      parts.push(box(0.003, 0.002, 2.74, 0, 0.761, 0, '#efeee6'));
      for (const z of [-1.36, 1.36]) parts.push(box(1.525, 0.002, 0.02, 0, 0.761, z, '#efeee6'));
      break;
    }
    case 'bench': return propGeometry('bench');
    case 'waste_basket': return propGeometry('bin');
    case 'bollard': {
      // litinový sloupek s kulatou hlavicí
      parts.push(cyl(0.1, 0.11, 0.8, 6, 0, 0.4, 0, IRON));
      parts.push(cyl(0.115, 0.115, 0.05, 6, 0, 0.7, 0, '#3a3f42'));
      const top = new THREE.SphereGeometry(0.1, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2); top.translate(0, 0.8, 0); parts.push(colored(top, IRON));
      break;
    }
    case 'bicycle_parking': {
      // tři oblouky z trubky kolmo k cestě (kola se staví k cestě)
      for (const x of [-0.8, 0, 0.8]) {
        for (const z of [-0.35, 0.35]) parts.push(cyl(0.025, 0.025, 0.75, 4, x, 0.375, z, '#8c9296'));
        parts.push(box(0.05, 0.05, 0.75, x, 0.76, 0, '#8c9296'));
      }
      break;
    }
    case 'drinking_water': {
      // pítko: litinový sloup s miskou a podstavcem
      parts.push(box(0.4, 0.06, 0.4, 0, 0.03, 0, '#5d6468'));
      parts.push(cyl(0.12, 0.15, 0.9, 6, 0, 0.5, 0, '#33474a'));
      parts.push(cyl(0.2, 0.14, 0.1, 6, 0, 0.98, 0.04, '#3e5558', false));
      parts.push(disc(0.17, 6, 1.035, '#6f7a7c'));
      break;
    }
    case 'advertising_column': {
      // reklamní sloup: tmavý sokl, světlý plakátový plášť bez obsahu, římsa a kupolka
      parts.push(cyl(0.66, 0.66, 0.4, 10, 0, 0.2, 0, '#2f4438'));
      parts.push(cyl(0.6, 0.6, 2.1, 10, 0, 1.45, 0, '#d8d1bd'));
      parts.push(cyl(0.7, 0.7, 0.14, 10, 0, 2.57, 0, '#2f4438', false));
      const cap = new THREE.ConeGeometry(0.62, 0.38, 10, 1, true); cap.translate(0, 2.83, 0); parts.push(colored(cap, '#3b5546'));
      break;
    }
    case 'picnic_table': {
      const wood = '#8a6440';
      parts.push(box(1.8, 0.05, 0.8, 0, 0.76, 0, wood));
      for (const z of [-0.6, 0.6]) parts.push(box(1.8, 0.04, 0.28, 0, 0.45, z, wood));
      for (const x of [-0.7, 0.7]) {
        parts.push(box(0.06, 0.74, 0.06, x, 0.37, 0, IRON));
        parts.push(box(0.06, 0.06, 1.5, x, 0.43, 0, IRON));
      }
      break;
    }
    case 'shelter': {
      // přístřešek MHD (obecný tvar): 4 × 1,5 m, sloupky vzadu a vpředu, plochá střecha s přesahem, lavička u zadní
      // stěny, vpravo prosvětlený panel bez reklamy; skleněná zadní a levá stěna jsou ve shelterGlass
      for (const x of [-1.95, 1.95]) for (const z of [-0.68, 0.62]) parts.push(box(0.07, 2.4, 0.07, x, 1.2, z, FRAME));
      parts.push(box(0.07, 2.4, 0.07, 0, 1.2, -0.68, FRAME));
      parts.push(box(4.2, 0.1, 1.7, 0, 2.45, 0, ROOF));
      parts.push(box(4.0, 0.05, 0.05, 0, 2.15, -0.68, FRAME));
      parts.push(box(4.0, 0.05, 0.05, 0, 0.12, -0.68, FRAME));
      parts.push(box(0.12, 1.9, 1.2, 1.95, 1.15, -0.03, PANEL));
      parts.push(box(2.2, 0.05, 0.36, -0.5, 0.46, -0.46, '#8a9296'));
      for (const x of [-1.4, 0.4]) parts.push(box(0.05, 0.44, 0.3, x, 0.22, -0.48, FRAME));
      break;
    }
    case 'cafe_table': {
      // stolek zahrádky (kulatá světlá deska na kovové noze) a dvě dřevěné židle podél fasády
      parts.push(openBottom(cyl(0.22, 0.24, 0.03, 8, 0, 0.015, 0, CAFE_METAL, false)));
      parts.push(cyl(0.03, 0.03, 0.7, 6, 0, 0.37, 0, CAFE_METAL));
      parts.push(cyl(0.36, 0.36, 0.03, 12, 0, 0.735, 0, CAFE_TOP, false));
      for (const sx of [-1, 1]) {
        parts.push(box(0.42, 0.04, 0.42, sx * 0.62, 0.45, 0, CAFE_WOOD));
        parts.push(box(0.04, 0.42, 0.4, sx * 0.83, 0.69, 0, CAFE_WOOD));
        // nohy končí na zemi a v sedáku: obě čela jsou neviditelná
        for (const lx of [0.44, 0.8]) for (const lz of [-0.18, 0.18]) parts.push(openBottom(box(0.03, 0.45, 0.03, sx * lx, 0.225, lz, CAFE_METAL), 0.449));
      }
      break;
    }
    case 'parasol': {
      // slunečník bez potisku: těžká patka, tyč, osmiboká stříška se svislým lemem a spodní stranou. Ta leží ve spodní hraně
      // lemu: jednostranný lem tak zespodu nemá vidět rub. Spodek patky na zemi není vidět a tyči stačí tři stěny: tím je lem
      // zaplacený ve stropu 48 trojúhelníků
      parts.push(openBottom(box(0.45, 0.1, 0.45, 0, 0.05, 0, '#3b3e40')));
      parts.push(cyl(0.025, 0.025, 2.35, 3, 0, 1.22, 0, '#d8d8d2'));
      parts.push(cyl(1.35, 1.35, 0.12, 8, 0, 2.06, 0, PARASOL));
      const top = new THREE.ConeGeometry(1.35, 0.42, 8, 1, true); top.translate(0, 2.33, 0); parts.push(colored(top, PARASOL));
      parts.push(disc(1.35, 8, 2.0, PARASOL_UNDER, true));
      break;
    }
    case 'planter': {
      // truhlík s keříky na okraji zahrádky
      parts.push(box(1.0, 0.45, 0.45, 0, 0.225, 0, '#5b5f61'));
      parts.push(box(0.92, 0.34, 0.36, 0, 0.62, 0, '#4d7a35'));
      break;
    }
    case 'recycling': {
      // stanoviště tříděného odpadu: plast, papír, sklo barevné a sklo čiré vedle sebe; nádoba se dole zužuje
      // a tmavne, víko má zkosený obrys a na přední stěně je vhoz
      RECYCLING.forEach((c, i) => {
        const x = -1.53 + i * 1.02, lid = i === 3 ? '#c9c9c3' : LID;
        parts.push(binBody(x, c, 1.15), frustum(0.98, 0.96, 1 / 0.8, 0.13, x, 1.15, lid));
        const top = new THREE.PlaneGeometry(0.98 * 0.8, 0.96 * 0.8); top.rotateX(-Math.PI / 2); top.translate(x, 1.28, 0); parts.push(colored(top, lid));
        const slot = new THREE.PlaneGeometry(0.36, 0.07); slot.translate(x, 0.98, 0.449); parts.push(colored(slot, '#141617'));
      });
      break;
    }
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

/** hrubý model na dálku (od FURN_NEAR_M): kvádry a nízké válce, siluety a barvy jako zblízka */
function farGeometryOf(kind: FurnKind): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  switch (kind) {
    case 'table_tennis':
      parts.push(box(1.525, 0.09, 2.74, 0, 0.715, 0, '#748983'));
      for (const z of [-0.77, 0.77]) parts.push(box(1.2, 0.67, 0.24, 0, 0.335, z, '#9b9b8e'));
      parts.push(box(1.83, 0.1525, 0.025, 0, 0.83625, 0, '#545c5d'));
      break;
    case 'bench':
      // sedák až k zemi (bočnice z dálky splývají), opěradlo navazuje na sedák, ať nevisí ve vzduchu
      parts.push(box(1.7, 0.48, 0.36, 0, 0.24, 0.02, '#6e4a2c'));
      parts.push(box(1.7, 0.42, 0.05, 0, 0.67, -0.17, '#8a5a32', -0.17));
      break;
    case 'waste_basket':
      parts.push(box(0.5, 0.68, 0.5, 0, 0.48, 0, '#3b5444'));
      parts.push(box(0.07, 1.1, 0.07, 0, 0.55, -0.31, '#1d2621'));
      break;
    case 'bollard': parts.push(cyl(0.1, 0.11, 0.85, 4, 0, 0.425, 0, IRON, false)); break;
    case 'bicycle_parking':
      for (const x of [-0.8, 0, 0.8]) parts.push(box(0.04, 0.78, 0.75, x, 0.39, 0, '#8c9296'));
      break;
    case 'drinking_water': parts.push(cyl(0.14, 0.16, 1.03, 5, 0, 0.515, 0, '#33474a', false)); break;
    case 'advertising_column': {
      parts.push(cyl(0.6, 0.6, 2.5, 6, 0, 1.25, 0, '#d8d1bd'));
      const cap = new THREE.ConeGeometry(0.68, 0.5, 6, 1, true); cap.translate(0, 2.75, 0); parts.push(colored(cap, '#3b5546'));
      break;
    }
    case 'picnic_table':
      parts.push(box(1.8, 0.05, 0.8, 0, 0.76, 0, '#8a6440'));
      for (const z of [-0.6, 0.6]) parts.push(box(1.8, 0.04, 0.28, 0, 0.45, z, '#8a6440'));
      break;
    case 'shelter':
      // z dálky: střecha, čtyři rohové sloupky (tříboké, ať se vejdou do 48 trojúhelníků) a panel. Skleněné stěny se
      // nekreslí, je přes ně vidět jako zblízka; sklo by z dálky stálo draw call navíc.
      parts.push(box(4.2, 0.1, 1.7, 0, 2.45, 0, ROOF));
      for (const x of [-1.95, 1.95]) for (const z of [-0.68, 0.62]) parts.push(cyl(0.04, 0.04, 2.4, 3, x, 1.2, z, FRAME));
      parts.push(box(0.12, 1.9, 1.2, 1.95, 1.15, -0.03, PANEL));
      break;
    case 'cafe_table':
      parts.push(...flats(0.66, 0, 0.75, 0.72, 0, CAFE_TOP));
      // noha dvěma kolmými deskami: ploché desky jsou z boku nevidět, z každého směru tak zbude aspoň jedna
      for (const yaw of [Math.PI / 4, -Math.PI / 4]) parts.push(...slab(0.06, 0.72, 0.03, 0, 0.36, 0, yaw, CAFE_METAL));
      // židle: pod sedákem je vidět skrz, dvě nohy na úhlopříčce, každá natočená jinak, sedák a opěradlo
      for (const sx of [-1, 1]) {
        for (const side of [-1, 1]) parts.push(...slab(0.06, 0.45, 0.03, sx * (0.62 + side * 0.18), 0.225, side * sx * 0.18, side * Math.PI / 4, CAFE_METAL));
        parts.push(...flats(0.42, sx * 0.62, 0.47, 0.43, 0, CAFE_WOOD));
        parts.push(...slab(0.4, 0.42, 0.04, sx * 0.83, 0.69, 0, Math.PI / 2, CAFE_WOOD));
      }
      break;
    case 'parasol': {
      parts.push(box(0.05, 2.3, 0.05, 0, 1.15, 0, '#d8d8d2'));
      const top = new THREE.ConeGeometry(1.35, 0.42, 6, 1, true); top.translate(0, 2.33, 0); parts.push(colored(top, PARASOL));
      parts.push(disc(1.35, 6, 2.12, PARASOL_UNDER, true));
      break;
    }
    case 'planter':
      parts.push(box(1.0, 0.45, 0.45, 0, 0.225, 0, '#5b5f61'));
      parts.push(box(0.92, 0.34, 0.36, 0, 0.62, 0, '#4d7a35'));
      break;
    case 'recycling':
      // boky nádob stejné jako zblízka (dole užší a tmavší); tři tmavá víka jako jeden pruh, bílé nádoby sahají až nahoru
      RECYCLING.forEach((c, i) => parts.push(binBody(-1.53 + i * 1.02, c, i === 3 ? 1.28 : 1.15)));
      parts.push(binLids());
      break;
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

/** průhledné sklo přístřešku (zadní a levá stěna), jen plný model; null = druh bez skla */
function glassOf(kind: FurnKind): THREE.BufferGeometry | null {
  if (kind !== 'shelter') return null;
  const g = mergeGeometries([box(3.82, 1.98, 0.02, 0, 1.14, -0.68, '#ffffff'), box(0.02, 1.98, 1.22, -1.95, 1.14, -0.03, '#ffffff')])!;
  g.computeVertexNormals();
  return g;
}

export interface FurnMesh { pos: Float32Array; nrm: Float32Array; col: Float32Array; verts: number; glass: { pos: Float32Array; nrm: Float32Array; verts: number } | null }

const cache: (FurnMesh[] | null)[] = [null, null];
/** neindexované pole vrcholů každého druhu (pro slučování do jedné geometrie u kamery); lod 1 = hrubý model */
export function furnitureMeshes(lod: 0 | 1 = 0): FurnMesh[] {
  return cache[lod] ??= FURN.map((k) => {
    const g0 = lod ? farGeometryOf(k) : geometryOf(k), g = g0.index ? g0.toNonIndexed() : g0;
    const pos = g.getAttribute('position').array as Float32Array, nrm = g.getAttribute('normal').array as Float32Array;
    const col = g.getAttribute('color').array as Float32Array;
    const gl0 = lod ? null : glassOf(k), gl = gl0 && (gl0.index ? gl0.toNonIndexed() : gl0);
    const glass = gl ? { pos: Float32Array.from(gl.getAttribute('position').array as Float32Array), nrm: Float32Array.from(gl.getAttribute('normal').array as Float32Array), verts: gl.getAttribute('position').count } : null;
    return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), verts: pos.length / 3, glass };
  });
}

/** geometrie druhu (testy); lod 1 = hrubý model */
export function furnitureGeometry(kind: FurnKind, lod: 0 | 1 = 0): THREE.BufferGeometry { return lod ? farGeometryOf(kind) : geometryOf(kind); }
