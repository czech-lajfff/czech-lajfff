// Mariánský sloup na Staroměstském náměstí (1650–1652, sochy Jan Jiří Bendl a dílna, † 1680; kopie 2020–2024).
// Obnovený sloup opakuje volné barokní dílo, model je zjednodušený a obecný.
//
// Rozměry: cs.wikipedia.org, heslo Mariánský sloup (Staroměstské náměstí): výška necelých 16 m, dřík 6 m, socha 2 m,
// svatozář z dvanácti hvězd, kamenné stupně a kuželková balustráda s koulemi, na nárožních soklech čtyři andělé
// v boji (vpředu vlevo s kopím nad ďáblem, vpředu vpravo s křížem nad ďáblem, vzadu vlevo nad lvíčetem, vzadu vpravo
// nad drakem). Půdorys podle OSM: stupně 815041625 (7,4 × 7,6 m), podstavec s nárožími 815041620 a 815041621 (3 × 3 m).
// Ostatní výšky jsou odměřené z fotografií poměrem k dříku.
//
// Rámec `marianColumn` (landmarkRules.TOWERS): +x k východu-severovýchodu, +z k jihu-jihovýchodu, y = 0 dlažba. Panna
// Marie i nápis na podstavci hledí k −z (severoseverozápad, k Pařížské).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { MAN, WOMAN, figure, figureGeometry, handOf, rod, statuePose, type Fig } from './monumentModels';

const STONE = '#b9aa8d', CAP = '#93866f', PINK = '#bf9a88', FIGURE = '#c9bea8', MARY = '#8e8270';
const WING = '#6b4c3c', GOLD = '#d8b04a', GRILLE = '#8a6e35';

/** výšky a šířky (m); sdílí je i podrobný model Ultra */
export const COLUMN = {
  /** stupně: počet, výška a hloubka jednoho, strana nejnižšího */
  steps: 4, rise: 0.15, tread: 0.3, side: 7.4,
  /** balustráda: osa a horní hrana, poloměr koulí na soklech */
  rail: 2.4, railTop: 1.65, ball: 0.15,
  /** nárožní sokly andělů: střed od osy, šířka, horní plocha */
  angel: 1.12, angelW: 0.95, angelTop: 3.2,
  /** podstavec s nápisem: šířka a horní hrana římsy */
  plinthW: 1.25, plinthTop: 6.1,
  /** dřík */
  shaft0: 6.5, shaft1: 12.5, r0: 0.39, r1: 0.33,
  /** hlavice, soklík pod sochou, temeno sochy, vrchol svatozáře */
  capital: 13.45, foot: 13.8, head: 15.6, top: 15.9,
} as const;
/** nárožní andělé: strana x a z, zbraň */
export const ANGELS = [
  { x: 1, z: -1, arm: 'spear' }, { x: -1, z: -1, arm: 'cross' }, { x: 1, z: 1, arm: 'sword' }, { x: -1, z: 1, arm: 'dragon' },
] as const;

export function marianColumn(k: TowerKit): void {
  const C = COLUMN, near = k.lod === 0, detail = k.lod < 2;
  const base = C.steps * C.rise;
  if (detail) for (let i = 0; i < C.steps; i++) {
    const w = C.side - i * C.tread * 2;
    k.box(0, 0, w, w, i ? i * C.rise : -k.under, (i + 1) * C.rise, CAP);
  } else k.box(0, 0, C.side - 0.9, C.side - 0.9, -k.under, base, CAP);
  // balustráda: z dálky plný pás, zblízka madlo, sokl a kuželky
  const R = C.rail, rail = [-R, -R, R, -R, R, R, -R, R];
  if (!near) k.parapet(rail, base, C.railTop, 0.24, STONE);
  else {
    k.parapet(rail, base, base + 0.16, 0.3, STONE);
    k.parapet(rail, C.railTop - 0.15, C.railTop, 0.3, STONE);
    for (let s = 0; s < 4; s++) for (const i of [-3.1, -1.4, 1.4, 3.1]) {
      const u = i * R * 0.225, x = s % 2 ? (s - 2) * R : u, z = s % 2 ? u : (s - 1) * R;
      k.add(new THREE.CylinderGeometry(0.1, 0.13, C.railTop - base - 0.31, 4, 1, true).translate(x, (C.railTop + base + 0.01) / 2, z), STONE);
    }
    for (const [x, z] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]) {
      k.box(x * R, z * R, 0.4, 0.4, base, C.railTop + 0.05, STONE);
      k.add(new THREE.OctahedronGeometry(C.ball * 1.25).translate(x * R, C.railTop + 0.2, z * R), CAP);
    }
  }
  // nárožní sokly a jádro mezi nimi, podstavec s nápisem
  k.box(0, 0, 2.5, 2.5, base, C.angelTop - 0.05, STONE);
  for (const a of ANGELS) {
    k.box(a.x * C.angel, a.z * C.angel, C.angelW, C.angelW, base, C.angelTop - 0.2, STONE);
    if (detail) k.box(a.x * C.angel, a.z * C.angel, C.angelW + 0.2, C.angelW + 0.2, C.angelTop - 0.2, C.angelTop, CAP);
  }
  k.box(0, 0, C.plinthW, C.plinthW, C.angelTop - 0.05, C.plinthTop - 0.3, STONE);
  k.box(0, 0, C.plinthW + 0.4, C.plinthW + 0.4, C.plinthTop - 0.3, C.plinthTop, CAP);
  if (near) {
    k.box(0, 0, C.plinthW + 0.25, C.plinthW + 0.25, C.angelTop - 0.05, C.angelTop + 0.3, CAP);
    for (const s of [-1, 1]) k.box(0, s * 1.24, 0.75, 0.06, base + 0.9, C.angelTop - 0.5, GRILLE);
    k.box(0, -C.plinthW / 2, 0.85, 0.05, C.angelTop + 0.6, C.plinthTop - 0.6, CAP);
  }
  // sloup: patka, hladký dřík, korintská hlavice
  const sides = near ? 12 : k.lod === 1 ? 10 : 6;
  k.lathe([[0.56, C.plinthTop], [0.56, C.plinthTop + 0.14], [0.45, C.shaft0 - 0.08], [C.r0, C.shaft0], [C.r1, C.shaft1]], sides, PINK, 0);
  k.lathe([[C.r1 + 0.05, C.shaft1 - 0.03], [C.r1 + 0.04, C.shaft1 + 0.45], [0.56, C.capital - 0.15]], sides, CAP, 0);
  k.box(0, 0, 1.0, 1.0, C.capital - 0.15, C.capital, CAP);
  k.box(0, 0, 0.62, 0.62, C.capital, C.foot, CAP);
  // Panna Marie se sepjatýma rukama, natočená k −z
  const mary: Fig = { arch: WOMAN, s: 1.1, x: 0, y: C.foot, z: 0, ry: Math.PI, robe: true, pose: statuePose({ la: [-0.75, -1.35], ra: [-0.75, -1.35], yaw: [0.65, 0.65] }) };
  figure(k, mary, MARY, 0);
  if (detail) for (let i = 0; i < 12; i++) {
    const a = (i + 0.5) / 12 * Math.PI * 1.7 - Math.PI * 0.35;
    if (near || i % 3 === 1) k.add(new THREE.TetrahedronGeometry(0.1).translate(Math.cos(a) * 0.36, C.top - 0.42 + Math.sin(a) * 0.36, 0.05), GOLD, 0.3);
  }
  // andělé: postava v půdorysu soklu, poražený protivník u nohou, křídla z tmavého kovu
  for (const [i, a] of ANGELS.entries()) {
    const x = a.x * C.angel, z = a.z * C.angel, ry = Math.atan2(a.x, a.z), y = C.angelTop;
    const f: Fig = { arch: i % 2 ? WOMAN : MAN, s: 0.92, x, y, z, ry, rx: 0.12,
      pose: statuePose({ ra: [-2.2, -0.5], la: [-0.7, -0.8], ll: [-0.7, 0.8] }) };
    if (!detail) { k.box(x, z, 0.5, 0.5, y, y + 1.3, FIGURE); continue; }
    // postavy andělů jsou v 1,7 m nad očima, stačí jim hrubší tělo než soše na sloupu
    k.add(figureGeometry(f, k.lod === 0 ? 2 : 3), FIGURE);
    const out = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry)), side = new THREE.Vector3(out.z, 0, -out.x);
    // poražený protivník jako hmota u nohou
    k.add(new THREE.IcosahedronGeometry(0.3, 0).scale(1.1, 0.8, 0.9).rotateY(ry).translate(x + out.x * 0.28, y + 0.32, z + out.z * 0.28), FIGURE);
    for (const s of [-1, 1]) {
      const root = new THREE.Vector3(x, y + 1.15, z).addScaledVector(out, -0.14);
      const tip = root.clone().addScaledVector(side, s * 0.42).addScaledVector(out, -0.4).setY(y + 1.85);
      const low = root.clone().addScaledVector(side, s * 0.34).addScaledVector(out, -0.36).setY(y + 0.8);
      const g = new THREE.BufferGeometry();
      const p = [root, tip, low].flatMap((v) => v.toArray());
      g.setAttribute('position', new THREE.Float32BufferAttribute([...p, ...p.slice(0, 3), ...p.slice(6), ...p.slice(3, 6)], 3));
      g.computeVertexNormals();
      k.add(g, WING);
    }
    if (near) {
      const h = handOf(f, -1), foe = new THREE.Vector3(x + out.x * 0.35, y + 0.4, z + out.z * 0.35);
      const back = h.clone().sub(foe).normalize();
      rod(k, foe, h.clone().addScaledVector(back, a.arm === 'spear' ? 0.7 : 0.35), 0.022, a.arm === 'cross' ? GOLD : WING, 4, a.arm === 'cross' ? 0.3 : 0);
    }
  }
  // kolize: nejnižší stupeň a podstavec se sochami
  const w = C.side / 2, p = C.angel + C.angelW / 2;
  k.wall([-w, -w, w, -w, w, w, -w, w], C.railTop);
  k.wall([-p, -p, p, -p, p, p, -p, p], C.plinthTop);
}
