// Sochy a sousoší Karlova mostu (data src/data/charlesBridge.ts). Obecné stylizované postavy z generátoru lidí
// (`figure` z monumentModels.ts): počet a uspořádání postav podle skutečných soch, ne podoba řezeb. Pískovcové
// sochy jsou zčernalé, podstavce světlejší zvětralý pískovec; sv. Jan Nepomucký je bronzový se zlatými hvězdami.
//
// Lokální rámec: y = 0 deska mostu, +z = čelo sochy k chodníku (k ose mostu), x podél mostu. Podstavec stojí na
// rozšíření parapetu nad pilířem a vnitřní líc má v rovině vnitřního líce parapetu (umístění v Landmarks.ts).
// Úrovně detailu jako u pomníků (TowerKit.lod): 0 hlavní postava LOD0, doprovod LOD1; 1 postavy LOD2; 2 statické.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import type { CharlesStatue } from '../data/charlesBridge';
import { BOY, MAN, SENIOR, WARRIOR, WOMAN, figure, handOf, headOf, rock, rod, statuePose, type Fig } from './monumentModels';
import { PEDESTAL_DEPTH, pedestalWidth } from './charlesLayout';
export { PEDESTAL_DEPTH } from './charlesLayout';
import { addCharlesFigure, pedestalBoxes, type CharlesFigure } from './charlesFigures';
import { mulberry32 } from '../core/util';

/** zčernalý pískovec soch, světlejší podstavec a římsa, bronz a zlacení */
export const STATUE_STONE = '#3e3a34';
const PEDESTAL = '#776c5e';
/** díl pod soklem je součástí pilíře: barva i řady kvádrů jako zdivo mostu (`CHARLES_STONE.wall`), spáry kreslí withAshlar */
const PIER = '#70665a';
/** barvy podstavců s kvádry pro `ASHLAR_WALLS` */
export const PEDESTAL_STONES = [PIER, PEDESTAL, '#574f45', '#857a66'];
const CORNICE = '#675d50';
/** hladký pískovec podstavce sv. Jana Nepomuckého; mimo `ASHLAR_WALLS`, spáry se na něj nekreslí */
const SMOOTH = '#786c5a';
/** kartuše téhož podstavce: pole světlejší než kámen, lem ještě světlejší, aby z dálky nevypadala jako skvrna */
const CARTOUCHE = '#8d806a', CARTOUCHE_RIM = '#aa9c82';
/** dřík a římsa podle kamene v Ultra: pískovec, zčernalý pískovec, světlý kámen */
const SHAFTS = [[PEDESTAL, CORNICE], [PEDESTAL_STONES[2], '#4a433a'], [PEDESTAL_STONES[3], '#756b58']];
/** tmavý bronz se šedozelenou patinou podle fotografií; materiál a zlaté hvězdy sv. Jana Nepomuckého sdílí i jeho oživlá podoba. */
export const NEPOMUK_BRONZE = '#4f6053';
export const NEPOMUK_GOLD = '#c99a3c';
const BRONZE = NEPOMUK_BRONZE;
const GOLD = NEPOMUK_GOLD;
const METAL = 0.3;

/** výška horní plochy podstavce nad deskou mostu */
export const PEDESTAL_TOP = 3.0;
/** měřítko postav (≈ 2,7 m, sochy na mostě jsou nadživotní) */
const S = 1.55;
export const NEPOMUK_SCALE = S;

const ARCH: Record<string, number> = { M: MAN, m: MAN, S: SENIOR, s: SENIOR, W: WOMAN, w: WOMAN };

/** podstavec: sokl, dřík a římsa (vnitřní líc v z = D/2) */
function pedestal(k: TowerKit, w: number): void {
  const d = PEDESTAL_DEPTH;
  k.box(0, 0, w, d, -k.under, 0.9, PIER);
  k.box(0, 0, w - 0.35, d - 0.35, 0.9, PEDESTAL_TOP - 0.3, PEDESTAL);
  k.box(0, 0, w + 0.1, d + 0.1, PEDESTAL_TOP - 0.3, PEDESTAL_TOP, CORNICE);
  if (k.lod === 0) k.box(0, 0, w - 0.1, d - 0.1, 0.9, 1.05, CORNICE);
  pedestalWall(k, w);
}
/** kolize podstavce i sochy na něm */
function pedestalWall(k: TowerKit, w: number): void {
  const d = PEDESTAL_DEPTH;
  k.wall([-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2], PEDESTAL_TOP + 3);
}

/** vynechá stěny kvádru zakryté jinými díly; pořadí v BoxGeometry: +x, −x, +y, −y, +z, −z */
function dropFaces(m: THREE.Mesh, ...faces: number[]): void {
  const index = m.geometry.index!;
  m.geometry.setIndex(Array.from(index.array).filter((_, i) => !faces.includes(Math.floor(i / 6))));
}

/**
 * Podstavec sv. Jana Nepomuckého ve výškách z Ultra (ultra/landmarks/charles.ts): nižší křídla s bronzovými reliéfy po stranách,
 * vyšší střed s kartuší pod sochou. Hladký kámen bez spár kvádrů.
 */
function nepomukPedestal(k: TowerKit, w: number): void {
  k.box(0, 0, 3.4, PEDESTAL_DEPTH, -k.under, 1.16, PIER);
  const wings = k.box(0, 0.05, 3.26, 1.35, 1.16, k.lod ? 2.35 : 2.2, SMOOTH);
  const middle = k.box(0, 0, 1.15, 1.45, 1.16, k.lod ? PEDESTAL_TOP : 2.85, SMOOTH);
  const reliefs = k.lod < 2 ? [-1.09, 1.09].map((x) => k.box(x, 0.74, 0.88, 0.06, 1.41, 2.07, BRONZE, METAL)) : [];
  if (k.lod === 0) {
    k.box(0, 0.05, 3.36, 1.45, 2.2, 2.35, CORNICE);
    k.box(0, 0, 1.27, 1.57, 2.85, PEDESTAL_TOP, CORNICE);
    // kartuše před římsou křídel: lem a o centimetr vystouplejší pole; trojúhelníky navíc ušetří zakryté stěny
    k.add(new THREE.CircleGeometry(1, 12).scale(0.31, 0.51, 1).translate(0, 2.02, 0.785), CARTOUCHE_RIM);
    k.add(new THREE.CircleGeometry(1, 12).scale(0.25, 0.45, 1).translate(0, 2.02, 0.797), CARTOUCHE);
    for (const m of [wings, middle]) dropFaces(m, 2, 3);
    for (const m of reliefs) dropFaces(m, 5);
  }
  pedestalWall(k, w);
}

/** Build the same free-standing pedestal without its statue (used while a saint walks in God mode). */
export function charlesStatuePedestal(k: TowerKit, st: CharlesStatue): void {
  if (st.kind === 'bruncvik') return;
  if (st.kind === 'nepomuk') nepomukPedestal(k, pedestalWidth(st)); else pedestal(k, pedestalWidth(st));
}

/** postoje světců: žehnající, s rukama sepjatýma, s rukou na prsou, s rukama rozpaženýma */
const POSES = [
  statuePose({ ra: [-1.9, -0.5], la: [-0.2, -0.4] }),
  statuePose({ la: [-0.5, -1.45], ra: [-0.5, -1.45], yaw: [0.6, 0.6] }),
  statuePose({ ra: [-0.25, -1.75], yaw: [0, 0.55], la: [0.05, -0.3] }),
  statuePose({ la: [-1.2, -0.3], ra: [-1.2, -0.3], yaw: [-0.5, -0.5] }),
];
export const NEPOMUK_POSE = statuePose({ la: [-0.55, -1.5], ra: [-0.45, -1.6], yaw: [0.5, 0.45] });
const HOLD = NEPOMUK_POSE;
const KNEEL = statuePose({ ll: [-1.5, 1.5], rl: [-1.5, 1.5], la: [-0.5, -1.5], ra: [-0.5, -1.5], yaw: [0.6, 0.6], sit: 1 });
const CRUCIFIED = statuePose({ la: [-1.45, -0.05], ra: [-1.45, -0.05], yaw: [-1.5, -1.5] });

function stoneFig(k: TowerKit, f: Fig): void { figure(k, f, STATUE_STONE, 0); }

/** dítě v náručí (sedí na předloktích hlavní postavy) */
function childInArms(k: TowerKit, main: Fig, color: string, metal: number): void {
  if (k.lod >= 2) return;
  const at = handOf(main, 1).add(handOf(main, -1)).multiplyScalar(0.5);
  figure(k, { arch: BOY, s: main.s * 0.42, x: at.x, y: at.y - 0.12 * main.s, z: at.z, ry: main.ry ?? 0, pose: statuePose({ ll: [-1.4, 1.4], rl: [-1.4, 1.4], la: [-0.4, -0.6], sit: 1 }) }, color, metal);
}

/** kříž s Kristem (střed paty kříže v x, z), zlatý nápis do oblouku kolem hlavy */
function crucifix(k: TowerKit, x: number, z: number, y0: number, h: number, lean = 0): void {
  const top = y0 + h;
  k.box(x, z, 0.2, 0.2, y0, top, STATUE_STONE);
  k.box(x, z, 2.1, 0.2, top - 1.15, top - 0.95, STATUE_STONE);
  const christ: Fig = { arch: MAN, s: 1.25, x, y: top - 3.35, z: z + 0.16, rz: lean, main: true, pose: CRUCIFIED };
  figure(k, christ, BRONZE, METAL);
  if (k.lod < 2) {
    const ring = new THREE.TorusGeometry(0.85, 0.05, 4, k.lod === 0 ? 20 : 10, Math.PI * 1.2).rotateZ(-Math.PI * 0.1);
    k.add(ring.translate(x, top - 0.6, z + 0.25), GOLD, 0.6);
  }
}

/** socha zjednodušená z Ultra na podstavcích ve skutečných výškách */
function carved(k: TowerKit, st: CharlesStatue, f: CharlesFigure): void {
  if (st.kind === 'bruncvik') bruncvikColumn(k);
  else if (st.kind === 'nepomuk') charlesStatuePedestal(k, st);
  else {
    for (const { box: [x, z, w, d, y0, y1, stone = 0], kind } of pedestalBoxes(f.boxes, k.lod)) {
      k.box(x, z, w, d, kind === 'pier' ? -k.under : y0, y1, kind === 'pier' ? PIER : SHAFTS[stone][kind === 'shaft' ? 0 : 1]);
    }
    pedestalWall(k, pedestalWidth(st));
  }
  addCharlesFigure(k, f, { bronze: BRONZE, gold: GOLD, metal: METAL }, st.kind === 'nepomuk');
}

/** `carving` = podoba z charlesFigures.ts; bez ní obecné postavy z generátoru lidí */
export function charlesStatue(k: TowerKit, st: CharlesStatue, carving?: CharlesFigure): void {
  if (carving) return carved(k, st, carving);
  const rnd = mulberry32(st.id % 100000);
  if (st.kind === 'bruncvik') return bruncvik(k);
  const w = pedestalWidth(st);
  charlesStatuePedestal(k, st);
  const y = PEDESTAL_TOP;
  if (st.rock) rock(k, 0, y, -0.25, w * 0.42, 0.75, 0.75, st.id % 997, STATUE_STONE, 0);
  const ry = y + (st.rock ? 0.35 : 0);
  const cast = st.cast ?? 'M';

  switch (st.kind) {
    case 'saint': {
      const main: Fig = { arch: ARCH[cast[0]], s: S, x: 0, y: ry, z: 0, main: true, robe: true,
        pose: cast.includes('c') ? HOLD : POSES[Math.floor(rnd() * POSES.length)] };
      stoneFig(k, main);
      if (cast.includes('c')) childInArms(k, main, STATUE_STONE, 0);
      const side = [...cast.slice(1)].filter((c) => c !== 'c');
      side.forEach((c, i) => {
        const dir = i % 2 ? 1 : -1, row = Math.floor(i / 2);
        const small = c === 'a';
        const f: Fig = small
          ? { arch: BOY, s: 0.95, x: dir * (0.85 + row * 0.5), y: ry, z: 0.35 - row * 0.4, ry: -dir * 0.5, pose: POSES[(i + 1) % POSES.length] }
          : { arch: ARCH[c], s: S * 0.92, x: dir * (1.05 + row * 0.6), y: ry - 0.05, z: -0.25 - row * 0.3, ry: -dir * 0.45, robe: true, pose: POSES[(i + 2) % POSES.length] };
        stoneFig(k, f);
      });
      break;
    }
    case 'group': {
      const n = cast.length, span = w - 1.0;
      [...cast].forEach((c, i) => {
        const x = n === 1 ? 0 : -span / 2 + (span * i) / (n - 1);
        const back = i % 2 ? -0.35 : 0.05;
        stoneFig(k, { arch: ARCH[c], s: c === c.toUpperCase() ? S : S * 0.85, x, y: ry + (back < 0 ? 0.25 : 0), z: back, ry: -x * 0.18, main: i === Math.floor(n / 2), robe: true, pose: POSES[(i + st.id) % POSES.length] });
      });
      break;
    }
    case 'calvary': {
      crucifix(k, 0, -0.45, y, 4.6);
      stoneFig(k, { arch: WOMAN, s: S * 0.92, x: -1.1, y, z: 0.2, ry: 0.5, robe: true, pose: POSES[1] });
      stoneFig(k, { arch: MAN, s: S * 0.92, x: 1.1, y, z: 0.2, ry: -0.5, robe: true, pose: POSES[2] });
      break;
    }
    case 'luitgarda': {
      crucifix(k, 0.55, -0.4, ry, 4.2, 0.18);
      stoneFig(k, { arch: WOMAN, s: S, x: -0.55, y: ry + 0.05, z: 0.15, ry: 0.85, main: true, robe: false, pose: KNEEL });
      break;
    }
    case 'pieta': {
      const mary: Fig = { arch: WOMAN, s: S, x: 0, y: ry, z: -0.15, main: true, robe: false, pose: statuePose({ ll: [-1.5, 1.5], rl: [-1.5, 1.5], la: [-0.55, -0.7], ra: [-0.9, -0.3], yaw: [0.2, -0.2], sit: 1 }) };
      stoneFig(k, mary);
      if (k.lod < 2) rock(k, 0, ry, -0.35, 0.7, 0.85, 0.5, 31, STATUE_STONE, 0);
      // Kristus na klíně napříč
      // Kristus na klíně napříč: chodidla vpravo, hlava vlevo o něco níž (postava se otáčí kolem chodidel)
      stoneFig(k, { arch: MAN, s: S * 0.7, x: 1.0, y: ry + 0.85, z: 0.35, rz: Math.PI / 2 + 0.3, ry: -0.25, pose: statuePose({ la: [0.1, 0], ra: [-0.3, 0], ll: [0.3, 0.6] }) });
      stoneFig(k, { arch: MAN, s: S * 0.9, x: -1.25, y: ry, z: -0.2, ry: 0.4, robe: true, pose: POSES[1] });
      break;
    }
    case 'nepomuk': {
      // bronzová socha (Brokoff podle Rauchmüllera, 1683), na podstavci bronzové reliéfy, které lidé pro štěstí hladí
      const jan: Fig = { arch: MAN, s: S, x: 0, y, z: 0, main: true, robe: true, pose: HOLD };
      figure(k, jan, BRONZE, METAL);
      const a = handOf(jan, 1), b = handOf(jan, -1);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      rod(k, mid.clone().add(new THREE.Vector3(0.15, -0.35, 0.05)), mid.clone().add(new THREE.Vector3(-0.35, 0.75, 0.12)), 0.035, BRONZE, 4, METAL);
      if (k.lod < 2) {
        const h = headOf(jan);
        for (let i = 0; i < 5; i++) {
          const ang = Math.PI * (0.1 + (0.8 * i) / 4);
          const star = new THREE.OctahedronGeometry(0.11, 0).scale(1, 1, 0.4);
          k.add(star.translate(h.c.x + Math.cos(ang) * h.r * 2.6, h.c.y + Math.sin(ang) * h.r * 2.6, h.c.z - 0.05), GOLD, 0.7);
        }
      }
      break;
    }
  }
}

/**
 * Bruncvík: rytíř se zlatým mečem na sloupu u pilíře pod mostem (strana Kampy). Pata rámce = deska mostu, sloup
 * sahá `under` dolů k pilíři, rytíř stojí v úrovni parapetu.
 */
function bruncvik(k: TowerKit): void {
  const top = BRUNCVIK_TOP;
  bruncvikColumn(k);
  const knight: Fig = { arch: WARRIOR, s: S * 0.95, x: 0, y: top, z: 0, main: true, pose: statuePose({ ra: [-1.0, -0.9], la: [-0.4, -1.1] }) };
  stoneFig(k, knight);
  if (k.lod < 2) {
    const h = handOf(knight, -1);
    rod(k, h.clone().add(new THREE.Vector3(0, -0.2, 0)), h.clone().add(new THREE.Vector3(0.05, 1.3, 0.25)), 0.04, GOLD, 4, 0.7);
    const sh = handOf(knight, 1);
    k.add(new THREE.BoxGeometry(0.55, 0.8, 0.08).translate(sh.x + 0.1, sh.y - 0.1, sh.z + 0.15), STATUE_STONE);
  }
}
const BRUNCVIK_TOP = 0.6;
function bruncvikColumn(k: TowerKit): void {
  const top = BRUNCVIK_TOP;
  k.prism(0, 0, 0.75, 8, -k.under, -k.under + 1.2, PEDESTAL);
  k.prism(0, 0, 0.45, 8, -k.under + 1.2, top - 0.35, PEDESTAL, 0.4);
  k.box(0, 0, 1.15, 1.15, top - 0.35, top, CORNICE);
  k.wall([-0.6, -0.6, 0.6, -0.6, 0.6, 0.6, -0.6, 0.6], top + 3);
}
