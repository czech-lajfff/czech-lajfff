// Pomníky (F5 B4, #59): pomník mistra Jana Husa (Ladislav Šaloun, odhalen 1915, † 1946) a socha sv. Václava
// (Josef Václav Myslbek, jezdec osazen 1912, patroni do 1924–1925, † 1922; architektura podstavce Alois Dryák † 1932,
// ornamenty Celda Klouček † 1935). Obě díla jsou volná, modely jsou procedurální z primitiv. Postavy soch jsou
// z generátoru lidí (C1a, `posedFigure`: statická póza s pevnými úhly kloubů) v jednobarevném bronzu.
//
// Lokální souřadnice rámce (`TowerSite` v landmarkRules.TOWERS): x podél osy rámce, z kolmo, y = 0 pata. Postava
// z generátoru má obličej na +z a levou stranu na +x; otočení `ry` kolem svislé osy posune obličej k (sin ry, cos ry).
//
// Úrovně detailu (TowerKit.lod, prahy LOD_DIST.landmarks): 0 hlavní postavy LOD0 (≤ 800 trojúhelníků), postavy
// skupin LOD1 (≤ 250); 1 všechny postavy LOD2 (≤ 60), skály a elipsy s menším počtem stěn; 2 postavy statické úrovně
// (≤ 48), bez drobností (kopí bez praporce, bez mitry a závoje).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { posedFigure, type Level } from '../people/figure';
import { ARCHETYPES, CUT, archetypeIndex, BODIES, proportions, type Cut } from '../people/archetypes';
import { JOINT, JOINT_STRIDE, PART, POSE_PARAMS } from '../people/rig';
import { mulberry32 } from '../core/util';
import { HUS_FOOTPRINT, HUS_GARDEN, HUS_KERB, gardenInward as inward } from './landmarkRules';
import { mergeGeos } from './Bridges';

/** bronz s tmavou patinou (dávka se střední odrazivostí) */
const HUS_BRONZE = '#4d5a48';
const VAC_BRONZE = '#555a49';
/** sedlčanská žula Husova pomníku (světle šedá) a tmavší sokl s nápisy */
const HUS_GRANITE = '#8d877c';
const HUS_PLINTH = '#6e6a62';
/** tmavě hnědá leštěná žula podstavce sv. Václava */
const VAC_GRANITE = '#6e5a4c';
const VAC_GRANITE_LIGHT = '#806a5a';
const METAL = 0.3;

const arch = (body: string, cut: Cut): number => {
  const i = archetypeIndex(BODIES.findIndex((b) => b.id === body), cut);
  if (i < 0) throw new Error(`archetyp ${body}/${cut}`);
  return i;
};
export const MAN = arch('man', CUT.COAT), MAN_BROAD = arch('man-broad', CUT.COAT), WOMAN = arch('woman', CUT.COAT), WOMAN_BOB = arch('woman-bob', CUT.COAT);
export const SENIOR = arch('senior-man', CUT.COAT), WARRIOR = arch('man', CUT.JACKET), WARRIOR_BROAD = arch('man-broad', CUT.JACKET);
export const BOY = arch('boy', CUT.JACKET), GIRL = arch('girl', CUT.SKIRT);

/**
 * Póza z úhlů: `la`, `ra` = [kořen, střed] levé a pravé paže (záporný kořen = paže vpřed, záporný střed = předloktí
 * vpřed a vzhůru), `ll`, `rl` = nohy (kladný kořen = noha vzad, kladný střed = ohnuté koleno), `yaw` = natočení paží
 * dovnitř [levá, pravá], `sit` = sezení 0–1 (snížení těla o kyčel − koleno).
 */
export function statuePose(o: { la?: [number, number]; ra?: [number, number]; ll?: [number, number]; rl?: [number, number]; yaw?: [number, number]; sit?: number }): number[] {
  const p = new Array<number>(POSE_PARAMS).fill(0);
  [o.la, o.ra, o.ll, o.rl].forEach((v, limb) => { if (v) { p[limb * 2] = v[0]; p[limb * 2 + 1] = v[1]; } });
  if (o.yaw) { p[8] = o.yaw[0]; p[9] = o.yaw[1]; }
  p[12] = o.sit ?? 0;
  return p;
}

export interface Fig {
  arch: number;
  pose: number[];
  /** měřítko proti výchozí výšce těla */
  s: number;
  x: number; y: number; z: number;
  /** otočení kolem svislé osy (obličej k (sin ry, cos ry)), náklon vpřed (rx) a do boku (rz) v rámci postavy */
  ry?: number; rx?: number; rz?: number;
  /** hlavní postava (LOD0 na nejjemnější úrovni) */
  main?: boolean;
  /** roucho od kolen k zemi */
  robe?: boolean;
  /** jezdec: stehna roztažená do stran o tolik metrů (v měřítku těla), aby obkročila koně */
  straddle?: number;
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
function figMatrix(f: Fig): THREE.Matrix4 {
  return new THREE.Matrix4().compose(_v.set(f.x, f.y, f.z), _q.setFromEuler(_e.set(f.rx ?? 0, f.ry ?? 0, f.rz ?? 0, 'YXZ')), _s.set(f.s, f.s, f.s));
}

/** úroveň postavy podle úrovně detailu modelu */
function figLevel(lod: number, main: boolean): Level {
  return (lod === 0 ? (main ? 0 : 1) : lod === 1 ? 2 : 3) as Level;
}

/** geometrie postavy v póze (v souřadnicích rámce); jezdci roztáhne stehna kolem koně */
export function figureGeometry(f: Fig, level: Level): THREE.BufferGeometry {
  const g = posedFigure(f.arch, level, { angles: f.pose }, { keepRig: true });
  if (f.straddle) {
    const p = proportions(BODIES[ARCHETYPES[f.arch].body]);
    const pos = g.attributes.position, rig = g.attributes.aRig;
    for (let i = 0; i < pos.count; i++) {
      const j = Math.round(rig.getX(i)) % JOINT_STRIDE;
      if (!(j >= JOINT.L_THIGH && j <= JOINT.R_SHIN) && j !== JOINT.L_LEG && j !== JOINT.R_LEG) continue;
      const t = Math.min(1, Math.max(0, (p.hipY - pos.getY(i)) / (p.height * 0.1)));
      const side = j === JOINT.L_THIGH || j === JOINT.L_SHIN || j === JOINT.L_LEG ? 1 : -1;
      pos.setX(i, pos.getX(i) + side * f.straddle * t);
    }
    g.computeVertexNormals();
  }
  g.deleteAttribute('aRig');
  return g.applyMatrix4(figMatrix(f));
}

/** poloha ruky (těžiště dlaně, LOD0) v souřadnicích rámce: `side` 1 = levá, −1 = pravá */
export function handOf(f: Fig, side: 1 | -1): THREE.Vector3 {
  const g = posedFigure(f.arch, 0, { angles: f.pose }, { keepRig: true });
  const pos = g.attributes.position, rig = g.attributes.aRig;
  const fore = side === 1 ? JOINT.L_FOREARM : JOINT.R_FOREARM;
  const c = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < pos.count; i++) {
    if (Math.round(rig.getX(i)) % JOINT_STRIDE !== fore || Math.round(rig.getY(i)) !== PART.SKIN) continue;
    c.x += pos.getX(i); c.y += pos.getY(i); c.z += pos.getZ(i); n++;
  }
  g.dispose();
  return c.divideScalar(Math.max(1, n)).applyMatrix4(figMatrix(f));
}

/** temeno hlavy (střed hlavy a její poloměr) v souřadnicích rámce */
export function headOf(f: Fig): { c: THREE.Vector3; r: number } {
  const p = proportions(BODIES[ARCHETYPES[f.arch].body]);
  return { c: new THREE.Vector3(0, p.headY, p.headZ).applyMatrix4(figMatrix(f)), r: p.headR * f.s };
}

export function figure(k: TowerKit, f: Fig, color: string, metal = METAL): void {
  k.add(figureGeometry(f, figLevel(k.lod, !!f.main)), color, metal);
  if (f.robe) k.add(robeGeometry(f.arch, k.lod).applyMatrix4(figMatrix(f)), color, metal);
}

/** Roucho od lemu kabátu k zemi, v místních souřadnicích bez měřítka postavy. */
export function robeGeometry(archIndex: number, lod: number): THREE.BufferGeometry {
  const p = proportions(BODIES[ARCHETYPES[archIndex].body]);
  const top = p.kneeY + p.height * 0.04, seg = lod === 0 ? 10 : 6;
  return new THREE.CylinderGeometry(p.hipW * 1.32, p.hipW * 1.62, top, seg, 1, true)
    .translate(0, top / 2, -p.hipD * 0.1).scale(1, 1, 1.15);
}

/** válec mezi body a a b (kopí, berla, cep) */
export function rod(k: TowerKit, a: THREE.Vector3, b: THREE.Vector3, r: number, color: string, seg = 6, metal = METAL): void {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, k.lod >= 1 ? 4 : seg, 1, true).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  k.add(g.translate(a.x, a.y, a.z), color, metal);
}

/** elipsovitý stupeň (polosy rx, rz) mezi y0 a y1 */
function ellipse(k: TowerKit, cx: number, cz: number, rx: number, rz: number, y0: number, y1: number, color: string, metal = 0): void {
  const seg = k.lod === 0 ? 28 : k.lod === 1 ? 18 : 12;
  const g = new THREE.CylinderGeometry(1, 1, y1 - y0, seg).scale(rx, 1, rz).translate(cx, (y0 + y1) / 2, cz);
  g.deleteAttribute('uv');
  k.add(g, color, metal);
}

/**
 * bronzová skála (Šalounova vlnící se hmota, ze které vystupují postavy): zploštělý dvacetistěn s deterministicky
 * posunutými vrcholy (stejný bod = stejný posun, plocha bez děr)
 */
export function rock(k: TowerKit, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, seed: number, color: string, metal = METAL): void {
  const g = new THREE.IcosahedronGeometry(1, k.lod === 0 ? 1 : 0);
  const pos = g.attributes.position;
  const jit = new Map<string, number>();
  const rnd = mulberry32(seed);
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let j = jit.get(key);
    if (j === undefined) jit.set(key, (j = 0.82 + rnd() * 0.32));
    // spodní polovina svisle dolů (skála stojí na soklu), horní zaoblená
    const y = pos.getY(i);
    pos.setXYZ(i, pos.getX(i) * j * sx, (y < 0 ? y * 0.6 : y * j) * sy, pos.getZ(i) * j * sz);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  k.add(g.translate(cx, cy, cz), color, metal);
}

// ------------------------------------------------------------------------------------------------------------------
// Pomník mistra Jana Husa (Staroměstské náměstí). Rámec `hus`: střed = OSM uzel 8798184462 (height 8, min_height 4:
// socha Husa 4–8 m), osa z = osa schodů za pomníkem (OSM cesta 405440205 míří přesně na uzel), +z čelo pomníku
// k jihu-jihovýchodu do náměstí, +x k východu-severovýchodu. Podoba podle Památkového katalogu (ÚSKP 38167/1-11)
// a české Wikipedie: široký žulový podstavec přibližně eliptického tvaru s kamennými stupni vpředu a vzadu, Hus stojí
// uprostřed na vysokém bloku a hledí k Týnskému chrámu (hlava a tělo natočené k východu), vlevo od Husa (k Týnu)
// šest „Božích bojovníků“ za pavézou, na východním konci muž opřený o pavézu a žena kojící dítě a držící chlapce
// (národní obrození), vpravo (k místu popravy z roku 1621) tři pololežící a polosedící postavy exulantů. Na západní
// straně soklu jsou pamětní desky (OSM uzel 13471013306, 9,3 m od středu), proto polosa podstavce 12,5 × 7,8 m.
// ------------------------------------------------------------------------------------------------------------------
export const HUS = { ...HUS_FOOTPRINT, plinth: 1.6, feet: 4, top: 8 } as const;

export function husMonument(k: TowerKit): void {
  const lod = k.lod;
  // stupně a sokl
  ellipse(k, 0, 0, HUS.rx, HUS.rz, -k.under, 0.35, HUS_GRANITE);
  ellipse(k, 0, -0.1, HUS.rx - 0.6, HUS.rz - 0.6, 0.35, 0.7, HUS_GRANITE);
  ellipse(k, 0, -0.3, HUS.rx - 1.5, HUS.rz - 1.6, 0.7, HUS.plinth, HUS_PLINTH);
  // předsazená segmentová část vpředu s tesanou vodou a kovovými nádržemi
  ellipse(k, 0, HUS.rz - 2.7, 4.2, 1.9, 0.7, 1.15, HUS_GRANITE);
  if (lod < 2) ellipse(k, 0, HUS.rz - 2.4, 3.2, 1.2, 1.15, 1.3, HUS_BRONZE, METAL);
  k.wall(ellipseRing(HUS.rx, HUS.rz, 20), HUS.top);
  // nízká obruba záhonu po obvodu zahrady (HUS_GARDEN), na ní za tepla sedí lidé (src/city/stepSeats.ts);
  // z dálky (LOD 2, zástupce) jeden díl na úsečku obrysu
  {
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i + 3 < HUS_GARDEN.length; i += 2) {
      const ax = HUS_GARDEN[i], az = HUS_GARDEN[i + 1], bx = HUS_GARDEN[i + 2], bz = HUS_GARDEN[i + 3];
      const len = Math.hypot(bx - ax, bz - az), [nx, nz] = inward(ax, az, bx, bz), rot = -Math.atan2(bz - az, bx - ax);
      // po dílech nejvýš 2 m, každý stojí na zemi pod sebou (náměstí se svažuje, obruba je všude stejně vysoká)
      const n = lod >= 2 ? 1 : Math.max(1, Math.ceil(len / 2));
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n, mx = ax + (bx - ax) * t + nx * HUS_KERB.w / 2, mz = az + (bz - az) * t + nz * HUS_KERB.w / 2;
        const y = k.ground(mx, mz);
        const g = new THREE.BoxGeometry(len / n + HUS_KERB.w, HUS_KERB.top + 0.3, HUS_KERB.w).rotateY(rot)
          .translate(mx, y + (HUS_KERB.top - 0.3) / 2, mz);
        g.deleteAttribute('uv');
        geos.push(g);
      }
    }
    k.add(mergeGeos(geos), HUS_GRANITE);
  }

  // bronzová hmota: střední blok pod Husem a nízké vlny pod skupinami
  rock(k, 0, HUS.plinth, -0.6, 2.8, (HUS.feet - HUS.plinth) * 0.95, 2.2, 11, HUS_BRONZE);
  k.box(0, -0.55, 1.7, 1.5, HUS.plinth, HUS.feet, HUS_BRONZE, METAL);
  rock(k, 4.6, HUS.plinth, -0.5, 3.6, 1.5, 2.7, 12, HUS_BRONZE);
  rock(k, 8.8, HUS.plinth, -0.3, 2.6, 1.0, 2.3, 13, HUS_BRONZE);
  rock(k, -4.6, HUS.plinth, -0.4, 3.2, 0.9, 2.5, 14, HUS_BRONZE);
  rock(k, -8.4, HUS.plinth, -0.2, 2.6, 0.6, 2.1, 15, HUS_BRONZE);

  // Hus: dlouhé roucho, pravá ruka na prsou, levá podél těla, pohled k Týnu (východ = +x)
  const hus: Fig = { arch: MAN, s: 2.25, x: 0, y: HUS.feet, z: -0.5, ry: 0.5, main: true, robe: true,
    pose: statuePose({ ra: [-0.25, -1.75], yaw: [0, 0.55], la: [0.05, -0.15] }) };
  figure(k, hus, HUS_BRONZE);
  if (lod < 2) {
    // plášť přes ramena až k zemi (vzadu)
    const h = headOf(hus);
    const cloak = new THREE.CylinderGeometry(h.r * 2.6, h.r * 4.2, HUS.top - HUS.feet - h.r * 3.2, lod === 0 ? 10 : 6, 1, true, Math.PI * 0.55, Math.PI * 0.9);
    cloak.translate(0, (HUS.top - HUS.feet - h.r * 3.2) / 2, -0.12).rotateY(hus.ry!).translate(hus.x, HUS.feet, hus.z);
    k.add(cloak, HUS_BRONZE, METAL);
  }

  // Boží bojovníci (vlevo od Husa, k Týnu): šest postav za pavézou, zbraně vzhůru
  const y = HUS.plinth + 0.8, s = 1.45;
  const warriors: Fig[] = [
    { arch: WARRIOR_BROAD, s, x: 2.7, y: y + 0.3, z: -0.9, ry: 0.35, pose: statuePose({ ra: [-2.6, -0.3], la: [-0.4, -0.9], rl: [0.25, 0.3], ll: [-0.3, 0.1] }) },
    { arch: WARRIOR, s, x: 3.8, y: y + 0.2, z: 0.4, ry: 0.15, pose: statuePose({ ra: [-0.6, -1.2], la: [-0.5, -1.3], yaw: [0.3, 0.3] }) },
    { arch: WARRIOR_BROAD, s, x: 4.9, y: y + 0.1, z: -1.2, ry: -0.1, pose: statuePose({ ra: [-2.9, 0], la: [-2.7, -0.2], ll: [0.3, 0.4] }) },
    { arch: WARRIOR, s, x: 5.6, y, z: 0.6, ry: 0.1, pose: statuePose({ ra: [-1.0, -0.8], la: [0.2, -0.3], rl: [-0.35, 0.2] }) },
    { arch: SENIOR, s, x: 6.6, y, z: -0.8, ry: -0.25, pose: statuePose({ ra: [-1.4, -0.9], la: [-0.2, -0.6] }) },
    { arch: WARRIOR, s, x: 7.2, y: y - 0.1, z: 0.9, ry: 0.4, pose: statuePose({ ra: [-0.3, -1.4], la: [-0.3, -1.4], yaw: [0.4, 0.4], ll: [0.35, 0.5] }) },
  ];
  for (const w of warriors) figure(k, w, HUS_BRONZE);
  if (lod < 2) {
    // cepy a palcát v rukou zvednutých paží (bojovník 1 a 3) a velká pavéza před skupinou
    for (const [w, side] of [[warriors[0], -1], [warriors[2], -1], [warriors[2], 1]] as [Fig, 1 | -1][]) {
      const hnd = handOf(w, side);
      rod(k, hnd.clone().add(new THREE.Vector3(0, -0.5, 0)), hnd.clone().add(new THREE.Vector3(0.1, 1.2, 0.05)), 0.045, HUS_BRONZE);
    }
    const pav = new THREE.BoxGeometry(1.25, 1.75, 0.12).rotateX(-0.12).rotateY(0.15).translate(4.4, y + 0.85, 1.9);
    k.add(pav, HUS_BRONZE, METAL);
  }

  // národní obrození (východní konec): muž opřený o pavézu, žena kojící dítě a chlapec u ní
  const man: Fig = { arch: MAN_BROAD, s: 1.3, x: 9.3, y: HUS.plinth + 0.3, z: -0.4, ry: -0.35, pose: statuePose({ ra: [-0.7, -0.6], la: [-0.8, -0.5], rl: [0.2, 0.2] }) };
  const mother: Fig = { arch: WOMAN, s: 1.3, x: 9.9, y: HUS.plinth + 0.35, z: 1.3, ry: -0.6, robe: false,
    pose: statuePose({ la: [-0.55, -1.6], ra: [-0.4, -1.7], yaw: [0.55, 0.45], ll: [-1.5, 1.5], rl: [-1.5, 1.5], sit: 1 }) };
  const boy: Fig = { arch: BOY, s: 1.3, x: 10.9, y: HUS.plinth + 0.2, z: 0.4, ry: -0.9, pose: statuePose({ ra: [-0.6, -0.4], la: [0.1, -0.2] }) };
  for (const f of [man, mother, boy]) figure(k, f, HUS_BRONZE);
  if (lod < 2) {
    k.add(new THREE.BoxGeometry(1.1, 1.6, 0.12).rotateZ(0.22).rotateY(-0.35).translate(8.6, HUS.plinth + 0.75, 0.55), HUS_BRONZE, METAL);
    // dítě v náručí matky
    const babyAt = handOf(mother, 1).add(handOf(mother, -1)).multiplyScalar(0.5);
    k.add(new THREE.SphereGeometry(0.2, lod === 0 ? 8 : 5, lod === 0 ? 5 : 3).scale(1.5, 0.9, 0.9).translate(babyAt.x, babyAt.y + 0.05, babyAt.z), HUS_BRONZE, METAL);
  }

  // exulanti (vpravo od Husa, k místu popravy): pololežící a polosedící postavy, sklopené hlavy
  const exiles: Fig[] = [
    { arch: SENIOR, s: 1.32, x: -3.4, y: HUS.plinth + 0.35, z: 0.2, ry: -0.3, rx: 0.3, pose: statuePose({ ll: [-1.4, 1.4], rl: [-1.6, 1.6], la: [-0.6, -1.4], ra: [-0.3, -1.0], yaw: [0.4, 0.3], sit: 1 }) },
    { arch: WOMAN_BOB, s: 1.32, x: -5.8, y: HUS.plinth + 0.25, z: -0.3, ry: -0.6, rx: 0.2, rz: -1.05, pose: statuePose({ ll: [-0.6, 1.0], rl: [-0.3, 0.6], la: [-1.0, -0.8], ra: [-2.3, 0.3] }) },
    { arch: MAN, s: 1.32, x: -8.0, y: HUS.plinth + 0.2, z: 0.4, ry: -0.9, rx: 0.4, robe: false, pose: statuePose({ ll: [-1.5, 1.6], rl: [-1.2, 1.4], la: [-0.9, -1.2], ra: [-0.9, -1.3], yaw: [0.5, 0.5], sit: 1 }) },
  ];
  for (const f of exiles) figure(k, f, HUS_BRONZE);
  if (lod === 0) figure(k, { arch: GIRL, s: 1.25, x: -6.9, y: HUS.plinth + 0.2, z: 1.2, ry: -0.4, rx: 0.15, pose: statuePose({ la: [-0.4, -1.0], ra: [0.1, -0.2] }) }, HUS_BRONZE);
}

/** obrys elipsy (lokální x, z) pro kolize */
export function ellipseRing(rx: number, rz: number, n: number): number[] {
  const p: number[] = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; p.push(Math.cos(a) * rx, Math.sin(a) * rz); }
  return p;
}

// ------------------------------------------------------------------------------------------------------------------
// Socha sv. Václava (horní konec Václavského náměstí). Rámec `wenceslas` podle OSM části podstavce 462522672
// (0–5 m, 7,93 × 3,55 m), +x = čelo pomníku k severozápadu dolů po náměstí (OSM `direction` 315 sochy 4785809411),
// +z k severovýchodu. OSM: jezdec 462522674 v 5–10 m nad podstavcem (4 × 1,4 m, střed x 0,25), schodišťová plošina
// 172997075 (11,1 × 6,8 m, h 1, x −5,74 až 5,37), patroni jako uzly: sv. Ludmila vlevo vpředu [3,27; 1,24],
// sv. Prokop vpravo vpředu [3,14; −1,46], sv. Anežka vlevo vzadu [−3,43; 1,14], sv. Vojtěch vpravo vzadu
// [−3,53; −1,35]. Jezdecká socha je vysoká 5,5 m, s kopím 7,2 m (prague.eu), podstavec z tmavě hnědé leštěné žuly.
// ------------------------------------------------------------------------------------------------------------------
export const WENCESLAS = { pedestal: 5, horseX: 0.25, scale: 2, terrace: 1.6 } as const;

/** kůň v krokovém postoji (měřítko 1, obličej +x, počátek na zemi pod středem trupu), pravá přední noha zvednutá */
function horse(k: TowerKit, m: THREE.Matrix4, color: string): void {
  const lod = k.lod;
  const add = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); k.add(g.applyMatrix4(m), color, METAL); };
  const sw = lod === 0 ? 12 : lod === 1 ? 8 : 6, sh = lod === 0 ? 8 : lod === 1 ? 6 : 4;
  const ell = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => add(new THREE.SphereGeometry(1, sw, sh).scale(rx, ry, rz).translate(x, y, z));
  const seg = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides = lod === 0 ? 8 : lod === 1 ? 6 : 4) => {
    const d = b.clone().sub(a), len = d.length();
    const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1, lod >= 1).translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    add(g.translate(a.x, a.y, a.z));
  };
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // trup, hruď a záď
  ell(0, 1.3, 0, 0.82, 0.4, 0.31);
  ell(0.62, 1.36, 0, 0.36, 0.42, 0.29);
  if (lod < 2) ell(-0.6, 1.38, 0, 0.42, 0.41, 0.32);
  // krk s hřívou a sklopená hlava (shromážděný krok)
  seg(v(0.72, 1.45, 0), v(1.12, 2.12, 0), 0.27, 0.16);
  if (lod < 2) add(new THREE.BoxGeometry(0.08, 0.78, 0.1).rotateZ(-0.55).translate(0.86, 1.95, 0));
  seg(v(1.1, 2.18, 0), v(1.46, 1.66, 0), 0.13, 0.09);
  if (lod === 0) for (const s of [1, -1]) seg(v(1.06, 2.22, s * 0.06), v(1.02, 2.38, s * 0.07), 0.035, 0.005, 4);
  // nohy: stehno (předloktí) a holeň s kopytem; pravá přední (z > 0, kůň čelem k +x) zvednutá v kroku
  const legs: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
    [v(0.62, 1.05, -0.16), v(0.64, 0.55, -0.16), v(0.62, 0.06, -0.16)],
    [v(0.62, 1.05, 0.16), v(0.86, 0.66, 0.16), v(0.74, 0.3, 0.16)],
    [v(-0.66, 1.08, -0.17), v(-0.8, 0.52, -0.17), v(-0.7, 0.06, -0.17)],
    [v(-0.62, 1.08, 0.17), v(-0.72, 0.52, 0.17), v(-0.56, 0.06, 0.17)],
  ];
  for (const [a, b, c] of legs) {
    seg(a, b, 0.12, 0.075);
    seg(b, c, 0.06, 0.05);
    if (lod < 2) seg(c.clone().add(v(0, -0.06, 0)), c.clone().add(v(0, 0.06, 0)), 0.075, 0.065, lod === 0 ? 6 : 4);
  }
  // ohon
  seg(v(-1.0, 1.5, 0), v(-1.14, 0.72, 0), 0.08, 0.05);
  // čaprak pod sedlem
  if (lod < 2) add(new THREE.BoxGeometry(0.62, 0.05, 0.7).translate(-0.02, 1.69, 0));
}

export function wenceslasMonument(k: TowerKit): void {
  const lod = k.lod, W = WENCESLAS;
  // schodišťová plošina (OSM 172997075) ve dvou stupních, spodní blok podstavce s patrony v rozích a dřík
  k.box(-0.185, 0, 11.11, 6.84, -k.under, 0.3, VAC_GRANITE);
  k.box(-0.185, 0, 10.3, 6.04, 0.3, 0.6, VAC_GRANITE);
  k.box(0, 0, 7.93, 3.55, 0.6, W.terrace, VAC_GRANITE_LIGHT);
  k.box(W.horseX, 0, 5.0, 2.4, W.terrace, W.terrace + 0.45, VAC_GRANITE);
  k.box(W.horseX, 0, 4.6, 2.0, W.terrace + 0.45, W.pedestal - 0.45, VAC_GRANITE_LIGHT);
  k.box(W.horseX, 0, 5.1, 2.5, W.pedestal - 0.45, W.pedestal, VAC_GRANITE);
  // bronzový nápisový pás (Klouček) na obou bocích a čele
  if (lod < 2) k.box(W.horseX, 0, 4.64, 2.04, 3.55, 3.95, VAC_BRONZE, METAL);
  k.wall([-5.74, -3.42, 5.37, -3.42, 5.37, 3.42, -5.74, 3.42], W.pedestal + 5);

  // jezdec na koni v měřítku 2 (jezdecká socha 5,5 m, s kopím 7,2 m nad podstavcem)
  const m = new THREE.Matrix4().compose(_v.set(W.horseX, W.pedestal, 0), _q.identity(), _s.set(W.scale, W.scale, W.scale));
  horse(k, m, VAC_BRONZE);
  // jezdec sedí (stehna vpřed, holeně svisle), obličej po ose koně (+x), pravá ruka drží kopí s praporcem, levá otěže
  const P = proportions(BODIES[ARCHETYPES[MAN].body]);
  const saddle = 1.72;
  const riderLocal: Fig = { arch: MAN, s: 1, x: -0.12, y: saddle - P.hipY + 0.03, z: 0, ry: Math.PI / 2, main: true, straddle: 0.27,
    pose: statuePose({ ll: [-0.95, 1.05], rl: [-0.95, 1.05], ra: [-0.55, -1.15], la: [-0.45, -1.2], yaw: [0.15, 0.05] }) };
  const rider: Fig = { ...riderLocal, s: W.scale, x: W.horseX + riderLocal.x * W.scale, y: W.pedestal + riderLocal.y * W.scale };
  figure(k, rider, VAC_BRONZE);
  const head = headOf(rider);
  // přilba (kužel) a plášť splývající přes záď koně
  k.add(new THREE.ConeGeometry(head.r * 1.12, head.r * 1.7, lod === 0 ? 8 : 5).translate(head.c.x, head.c.y + head.r * 0.85, head.c.z), VAC_BRONZE, METAL);
  if (lod < 2) {
    const sh = W.pedestal + (saddle + P.shoulderY - P.hipY) * W.scale;
    const cloak = new THREE.BoxGeometry(0.06, 1.75, 1.0).rotateZ(-0.62).translate(W.horseX - 0.95, sh - 0.7, 0);
    k.add(cloak, VAC_BRONZE, METAL);
  }
  // kopí v pravé ruce svisle, hrot 7,2 m nad podstavcem, praporec pod hrotem
  const hand = handOf(rider, -1);
  const tip = new THREE.Vector3(hand.x + 0.15, W.pedestal + 7.2, hand.z);
  rod(k, new THREE.Vector3(hand.x - 0.05, hand.y - 1.6, hand.z), tip, 0.045, VAC_BRONZE);
  k.add(new THREE.ConeGeometry(0.09, 0.4, 4).translate(tip.x, tip.y - 0.1, tip.z), VAC_BRONZE, METAL);
  if (lod < 2) k.add(new THREE.BoxGeometry(0.9, 0.55, 0.03).translate(tip.x - 0.48, tip.y - 0.75, tip.z), VAC_BRONZE, METAL);

  // patroni v rozích spodního bloku na nízkých soklech, natočení diagonálně ven
  const s = 1.5, y = W.terrace + 0.4;
  for (const [x, z] of [[3.27, 1.24], [3.14, -1.46], [-3.43, 1.14], [-3.53, -1.35]]) k.box(x, z, 0.95, 0.95, W.terrace, y, VAC_GRANITE);
  const front = Math.PI / 2, back = -Math.PI / 2;
  const ludmila: Fig = { arch: WOMAN, s, x: 3.27, y, z: 1.24, ry: front - 0.45, main: true, robe: true, pose: statuePose({ la: [-0.35, -1.3], ra: [-0.15, -0.5], yaw: [0.35, 0.2] }) };
  const prokop: Fig = { arch: SENIOR, s, x: 3.14, y, z: -1.46, ry: front + 0.45, main: true, robe: true, pose: statuePose({ ra: [-0.35, -1.0], la: [-0.25, -0.9], yaw: [0.5, 0.1] }) };
  const agnes: Fig = { arch: WOMAN_BOB, s, x: -3.43, y, z: 1.14, ry: back + 0.45, main: true, robe: true, pose: statuePose({ la: [-0.3, -1.55], ra: [-0.3, -1.55], yaw: [0.62, 0.62] }) };
  const vojtech: Fig = { arch: MAN, s, x: -3.53, y, z: -1.35, ry: back - 0.45, main: true, robe: true, pose: statuePose({ ra: [-0.5, -2.0], la: [-0.3, -0.9], yaw: [0.1, 0.25] }) };
  for (const f of [ludmila, prokop, agnes, vojtech]) figure(k, f, VAC_BRONZE);
  if (lod < 2) {
    // závoje sv. Ludmily a sv. Anežky, opatská berla sv. Prokopa, mitra a biskupská berla sv. Vojtěcha
    for (const f of [ludmila, agnes]) {
      const h = headOf(f);
      k.add(new THREE.CylinderGeometry(h.r * 1.15, h.r * 2.1, h.r * 3.6, lod === 0 ? 8 : 5, 1, true).translate(h.c.x, h.c.y - h.r * 1.0, h.c.z), VAC_BRONZE, METAL);
    }
    const ph = handOf(prokop, -1);
    rod(k, new THREE.Vector3(ph.x, y, ph.z), new THREE.Vector3(ph.x, ph.y + 1.0, ph.z), 0.035, VAC_BRONZE);
    const vh = headOf(vojtech);
    k.add(new THREE.CylinderGeometry(vh.r * 0.35, vh.r * 1.0, vh.r * 1.9, 4).translate(vh.c.x, vh.c.y + vh.r * 1.5, vh.c.z), VAC_BRONZE, METAL);
    const vl = handOf(vojtech, 1);
    rod(k, new THREE.Vector3(vl.x, y, vl.z), new THREE.Vector3(vl.x, vl.y + 1.1, vl.z), 0.035, VAC_BRONZE);
    if (lod === 0) k.add(new THREE.TorusGeometry(0.13, 0.03, 4, 8, Math.PI * 1.4).translate(vl.x, vl.y + 1.22, vl.z), VAC_BRONZE, METAL);
  }
}

// ------------------------------------------------------------------------------------------------------------------
// Pomník Karla IV. (Křižovnické náměstí u Staroměstské mostecké věže). Návrh Ernst Julius Hähnel (1844, † 1891),
// odlila norimberská dílna J. D. Burgschmieta (1848, odhalen 1851); volné dílo. Rámec `charles4`: střed = OSM uzel
// 1239562332 (memorial=statue), +x = čelo pomníku k západu ke Karlovu mostu (Commons, kategorie „Statue of Charles IV
// at Křižovnické náměstí“: snímky z jihu a od mostecké věže). Podoba podle prague.eu a české Wikipedie: novogotický
// litinový pomník s patinou, socha Karla IV. téměř 4 m vysoká drží zakládací listinu univerzity a opírá se o meč,
// na podstavci sedící alegorie čtyř fakult (teologie, práva, lékařství a artistické), na nárožích horní části
// Arnošt z Pardubic, Jan Očko z Vlašimi, Beneš z Vartemberka a Matyáš z Arrasu pod fiálami; kolem litinová mříž.
// Rozměry podstavce a mříže odhadnuté z fotografií proti výšce sochy.
// ------------------------------------------------------------------------------------------------------------------
const K4_IRON = '#56675d';
const K4_STONE = '#77736b';
export const CHARLES4 = { fence: 6.4, fenceH: 1.15, lower: 1.9, upper: 4.4, plinth: 5.05, statue: 3.7 } as const;

export function charles4Monument(k: TowerKit): void {
  const lod = k.lod, C = CHARLES4;
  // kamenné stupně a litinový podstavec: spodní hranol s římsou, užší horní část s nárožními fiálami
  k.box(0, 0, 4.6, 4.6, -k.under, 0.3, K4_STONE);
  k.box(0, 0, 3.9, 3.9, 0.3, 0.6, K4_STONE);
  k.box(0, 0, 2.4, 2.4, 0.6, C.lower, K4_IRON, METAL);
  k.box(0, 0, 2.8, 2.8, C.lower, C.lower + 0.2, K4_IRON, METAL);
  k.box(0, 0, 1.7, 1.7, C.lower + 0.2, C.upper, K4_IRON, METAL);
  k.box(0, 0, 1.3, 1.3, C.upper, C.plinth - 0.15, K4_IRON, METAL);
  k.box(0, 0, 1.55, 1.55, C.plinth - 0.15, C.plinth, K4_IRON, METAL);
  const sides = lod === 0 ? 6 : 4;
  for (const su of [1, -1]) for (const sv of [1, -1]) {
    // štíhlé fiály na nárožích horní části
    k.prism(su * 0.85, sv * 0.85, 0.12, 4, C.lower + 0.2, C.upper + 0.3, K4_IRON, 0.12, METAL);
    k.spire(su * 0.85, sv * 0.85, 0.14, 4, C.upper + 0.3, C.upper + 1.0, K4_IRON, METAL);
    // nárožní postava pod baldachýnem s fiálou
    if (lod < 2) {
      k.box(su * 1.2, sv * 1.2, 0.55, 0.55, C.lower + 0.2, C.lower + 0.35, K4_IRON, METAL);
      k.box(su * 1.2, sv * 1.2, 0.6, 0.6, 3.75, 3.9, K4_IRON, METAL);
      k.spire(su * 1.2, sv * 1.2, 0.3, sides, 3.9, 4.75, K4_IRON, METAL);
    }
  }
  // alegorie fakult: sedící ženy na nárožích spodního hranolu, obličej šikmo ven
  const seated = statuePose({ ll: [-1.5, 1.5], rl: [-1.5, 1.5], la: [-0.5, -1.4], ra: [-0.35, -0.9], yaw: [0.4, 0.2], sit: 1 });
  const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  corners.forEach(([su, sv], i) => {
    k.box(su * 1.3, sv * 1.3, 0.75, 0.75, 0.6, 1.15, K4_IRON, METAL);
    figure(k, { arch: i % 2 ? WOMAN_BOB : WOMAN, s: 1.15, x: su * 1.62, y: 0.6, z: sv * 1.62, ry: Math.atan2(su, sv), robe: false, main: lod === 0 && su > 0, pose: seated }, K4_IRON);
  });
  // nárožní postavy horní části (dva arcibiskupové, šlechtic, stavitel) stojící pod baldachýny
  if (lod < 2) corners.forEach(([su, sv], i) => {
    figure(k, { arch: i === 3 ? MAN : SENIOR, s: 0.82, x: su * 1.2, y: C.lower + 0.35, z: sv * 1.2, ry: Math.atan2(su, sv), robe: i < 2,
      pose: statuePose({ ra: [-0.3, -1.2], la: [-0.2, -0.8], yaw: [0.4, 0.3] }) }, K4_IRON);
  });

  // Karel IV.: dlouhý plášť, koruna, v pravé ruce zakládací listina, levou se opírá o meč; čelem k mostu (+x)
  const P = proportions(BODIES[ARCHETYPES[MAN].body]);
  const s = C.statue / (P.height * 1.06);
  const karel: Fig = { arch: MAN, s, x: 0, y: C.plinth, z: 0, ry: Math.PI / 2, main: true, robe: true,
    pose: statuePose({ ra: [-0.75, -1.0], la: [0.12, -0.35], yaw: [0.05, 0.25] }) };
  figure(k, karel, K4_IRON);
  const head = headOf(karel);
  k.add(new THREE.CylinderGeometry(head.r * 1.05, head.r * 0.95, head.r * 0.75, lod === 0 ? 10 : 6, 1, true).translate(head.c.x, head.c.y + head.r * 0.95, head.c.z), K4_IRON, METAL);
  if (lod < 2) {
    // plášť přes ramena k zemi (vzadu a po stranách)
    const top = P.shoulderY * s, r0 = head.r * 2.3, r1 = head.r * 3.4;
    const cloak = new THREE.CylinderGeometry(r0, r1, top, lod === 0 ? 10 : 6, 1, true, Math.PI * 0.5, Math.PI);
    cloak.translate(0, top / 2, -0.08).rotateY(karel.ry!).translate(0, C.plinth, 0);
    k.add(cloak, K4_IRON, METAL);
    // listina (svitek) v pravé ruce a meč u levé ruky, hrot na podstavci
    const rh = handOf(karel, -1);
    k.add(new THREE.BoxGeometry(0.1, 0.55, 0.42).translate(rh.x + 0.06, rh.y + 0.05, rh.z), K4_IRON, METAL);
    const lh = handOf(karel, 1);
    rod(k, new THREE.Vector3(lh.x + 0.05, C.plinth + 0.05, lh.z), new THREE.Vector3(lh.x, lh.y + 0.1, lh.z), 0.04, K4_IRON);
    k.add(new THREE.BoxGeometry(0.06, 0.06, 0.42).translate(lh.x, lh.y - 0.12, lh.z), K4_IRON, METAL);
  }

  // litinová mříž: sloupky v rozích, horní a dolní madlo, pruty (na dálku jen madla)
  const F = C.fence / 2, H = C.fenceH;
  const bars = lod === 0 ? 16 : lod === 1 ? 6 : 0;
  for (const [ax, az, bx, bz] of [[-F, -F, F, -F], [F, -F, F, F], [F, F, -F, F], [-F, F, -F, -F]]) {
    const cx = (ax + bx) / 2, cz = (az + bz) / 2, alongX = az === bz;
    k.box(cx, cz, alongX ? C.fence : 0.05, alongX ? 0.05 : C.fence, H - 0.06, H, K4_IRON, METAL);
    k.box(cx, cz, alongX ? C.fence : 0.05, alongX ? 0.05 : C.fence, 0.12, 0.18, K4_IRON, METAL);
    for (let i = 1; i < bars; i++) {
      const t = i / bars;
      k.box(ax + (bx - ax) * t, az + (bz - az) * t, 0.03, 0.03, 0.18, H - 0.06, K4_IRON, METAL);
    }
    k.box(ax, az, 0.12, 0.12, 0, H + 0.2, K4_IRON, METAL);
  }
  k.wall([-F, -F, F, -F, F, F, -F, F], C.plinth + C.statue);
}

// ------------------------------------------------------------------------------------------------------------------
// Kašna se sochou sv. Jiří na III. nádvoří Hradu (bronz 1373, volné dílo). Rámec `svJiri`: střed nádrže OSM 317356456
// v rovině průčelí, +x = kůň k východu. Hladinu kreslí Environment.ts z OSM, tady je její kamenná obruba. Podstavec a
// zábradlí jsou z 20. století, proto jen obecný hranol a kruh. Výšky odhadnuté z fotografií na Commons. Bez praporce.
// ------------------------------------------------------------------------------------------------------------------
/** `turn` = natočení čtvercové nádrže proti rámci, `half` = polovina strany hladiny, `rim` = výška obruby */
export const SV_JIRI = { turn: 1.0757, half: 1.52, rim: 0.42, top: 2.65, scale: 0.8, rail: 2.75 } as const;

export function svJiriFountain(k: TowerKit): void {
  const { lod } = k, J = SV_JIRI, granite = '#4c4b48', stone = '#77736b';
  const cos = Math.cos(J.turn), sin = Math.sin(J.turn), r = J.half + 0.12;
  for (let i = 0; i < 4; i++) {
    const g = new THREE.BoxGeometry(2 * r + 0.3, J.rim + k.under, 0.3).translate(0, (J.rim - k.under) / 2, r).rotateY((i * Math.PI) / 2 - J.turn);
    k.add(g, stone);
  }
  k.wall([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => [(u * cos - v * sin) * (r + 0.15), (u * sin + v * cos) * (r + 0.15)]), J.rim);
  // podstavec s římsou
  k.box(0, 0, 1.75, 1.15, -k.under, J.top - 0.22, granite);
  k.box(0, 0, 2.05, 1.45, J.top - 0.22, J.top, granite);
  k.wall([-0.875, -0.575, 0.875, -0.575, 0.875, 0.575, -0.875, 0.575], J.top);
  if (lod < 2) {
    k.add(new THREE.TorusGeometry(J.rail, 0.03, lod ? 3 : 5, lod ? 16 : 32).rotateX(Math.PI / 2).translate(0, 0.55, 0), HUS_BRONZE, METAL);
    if (!lod) for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6, x = J.rail * Math.cos(a), z = J.rail * Math.sin(a);
      rod(k, new THREE.Vector3(x, -0.1, z), new THREE.Vector3(x, 0.55, z), 0.025, HUS_BRONZE);
    }
  }
  // skaliska a drak pod kopyty: tělo podél podstavce, krk se zdvihá před koněm, ocas vzadu
  const lump = (x: number, y: number, z: number, rx: number, ry: number, rz: number) =>
    k.add(new THREE.SphereGeometry(1, lod ? 6 : 9, lod ? 4 : 6).scale(rx, ry, rz).translate(x, J.top + y, z), HUS_BRONZE, METAL);
  lump(0, 0.05, 0, 0.92, 0.24, 0.55); lump(0.1, 0.2, 0.2, 0.55, 0.16, 0.18);
  if (lod < 2) {
    lump(0.62, 0.2, -0.1, 0.24, 0.26, 0.26); lump(-0.6, 0.18, 0.15, 0.24, 0.2, 0.24);
    const neck = [[0.6, 0.25, 0.2], [0.88, 0.42, 0.16], [0.98, 0.68, 0.08], [1.24, 0.76, 0.04]].map(([x, y, z]) => new THREE.Vector3(x, J.top + y, z));
    for (let i = 0; i < 3; i++) rod(k, neck[i], neck[i + 1], 0.1 - i * 0.022, HUS_BRONZE);
    const tail = [[-0.5, 0.22, 0.22], [-0.85, 0.2, 0.3], [-0.98, 0.42, 0.24]].map(([x, y, z]) => new THREE.Vector3(x, J.top + y, z));
    for (let i = 0; i < 2; i++) rod(k, tail[i], tail[i + 1], 0.07 - i * 0.03, HUS_BRONZE);
  }
  // kůň se vzpíná: trup je mírně zdvižený vpředu, jezdec v sedle drží v pravici vztyčené kopí
  const rear = 0.14, y = J.top + 0.2, s = J.scale;
  horse(k, new THREE.Matrix4().compose(_v.set(0, y, 0), _q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), rear), _s.set(s, s, s)), HUS_BRONZE);
  _q.identity();
  const P = proportions(BODIES[ARCHETYPES[WARRIOR].body]), saddle = 1.72;
  const rider: Fig = { arch: WARRIOR, s: s * 1.12, x: s * (-0.12 - saddle * Math.sin(rear)), y: y + (saddle + 0.03 - P.hipY * 1.12) * s, z: 0, ry: Math.PI / 2, main: true, straddle: 0.27,
    pose: statuePose({ ll: [-0.75, 0.6], rl: [-0.75, 0.6], ra: [-2.2, -0.7], la: [-0.45, -1.2], yaw: [0.15, 0.05] }) };
  figure(k, rider, HUS_BRONZE);
  const hand = handOf(rider, -1);
  rod(k, new THREE.Vector3(hand.x - 0.12, hand.y - 0.95, hand.z), new THREE.Vector3(hand.x + 0.1, hand.y + 0.75, hand.z), 0.022, HUS_BRONZE);
}
