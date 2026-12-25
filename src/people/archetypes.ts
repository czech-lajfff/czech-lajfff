// Archetypy postav (C1a #62): 8 těl (proporce, účes, řádek tabulky pivotů) × střihy oblečení (geometrie dílů
// navíc: sukně, bunda, kabát, čepice a šála). Archetyp = jedna napečená geometrie na LOD v BatchedMesh (rozhodnutí
// C0, cesta a). Barvy (včetně délky rukávu a nohavic) určuje paleta instance, ne archetyp. Čistá logika bez three.js.
import { mulberry32 } from '../core/util';
import { linkCodes } from './peopleSlots';
import { JOINT, JOINT_STRIDE, PIVOTS_PER_ARCH, POSE_PARAMS, STATE, WALK_HIP, pivotTable, poseParams, poseVertexAngles, strideFromHip, type Pivots } from './rig';

export type HairStyle = 'short' | 'crop' | 'long' | 'bob' | 'ponytail' | 'bun';
export type BodyKind = 'adult' | 'child' | 'senior';

/** střih oblečení (díly geometrie navíc k tělu) */
export const CUT = { CASUAL: 0, SKIRT: 1, JACKET: 2, COAT: 3, JACKET_WINTER: 4, COAT_WINTER: 5, JACKET_CAP: 6, COAT_CAP: 7, SKIRT_WITCH: 8, COAT_MITRE: 9, COAT_HORNS: 10, SKIRT_HALO: 11 } as const;
export type Cut = (typeof CUT)[keyof typeof CUT];
export const CUT_NAMES = ['casual', 'skirt', 'jacket', 'coat', 'jacket-winter', 'coat-winter', 'jacket-cap', 'coat-cap', 'skirt-witch', 'coat-mitre', 'coat-horns', 'skirt-halo'] as const;

export interface CutParts { skirt: boolean; jacket: boolean; coat: boolean; cap: boolean; scarf: boolean; /** čepice i u těla, které má v zimním střihu klobouk */ noHat?: boolean; /** co má maska na hlavě: vysoká pokrývka místo čepice, rohy na čepici, svatozář nad vlasy */ tall?: 'witch' | 'mitre' | 'horns' | 'halo' }
const CUT_PARTS: CutParts[] = [
  { skirt: false, jacket: false, coat: false, cap: false, scarf: false },
  { skirt: true, jacket: false, coat: false, cap: false, scarf: false },
  { skirt: false, jacket: true, coat: false, cap: false, scarf: false },
  { skirt: false, jacket: false, coat: true, cap: false, scarf: false },
  { skirt: false, jacket: true, coat: false, cap: true, scarf: true },
  { skirt: false, jacket: false, coat: true, cap: true, scarf: true },
  { skirt: false, jacket: true, coat: false, cap: true, scarf: true, noHat: true },
  { skirt: false, jacket: false, coat: true, cap: true, scarf: true, noHat: true },
  { skirt: true, jacket: false, coat: false, cap: true, scarf: false, noHat: true, tall: 'witch' },
  { skirt: false, jacket: false, coat: true, cap: true, scarf: false, noHat: true, tall: 'mitre' },
  { skirt: false, jacket: false, coat: true, cap: true, scarf: false, noHat: true, tall: 'horns' },
  { skirt: true, jacket: false, coat: false, cap: false, scarf: false, tall: 'halo' },
];
export function cutParts(cut: Cut): CutParts { return CUT_PARTS[cut]; }

export interface Body {
  id: string;
  /** výchozí výška v metrech (měřítko instance ji mění v rozsahu `scale`) */
  height: number;
  /** rozsah rovnoměrného měřítka instance [min, max] */
  scale: readonly [number, number];
  /** šířka ramen (1 = průměrný muž) */
  build: number;
  kind: BodyKind;
  female: boolean;
  /** bříško 0–1 */
  belly: number;
  hair: HairStyle;
  /** klobouk místo zimní čepice */
  hat?: boolean;
  /** střihy, které tělo nosí */
  cuts: readonly Cut[];
  /** váha při náhodném výběru (pražská ulice: dospělí, turisté, děti a senioři) */
  weight: number;
}

const ADULT_M: Cut[] = [CUT.CASUAL, CUT.JACKET, CUT.COAT, CUT.JACKET_WINTER, CUT.COAT_WINTER];
const ADULT_F: Cut[] = [CUT.CASUAL, CUT.SKIRT, CUT.JACKET, CUT.COAT, CUT.JACKET_WINTER, CUT.COAT_WINTER];

/** 8 těl; rozsahy výšky dohromady 1,10–1,95 m */
export const BODIES: readonly Body[] = [
  { id: 'man', height: 1.79, scale: [0.95, 1.089], build: 1, kind: 'adult', female: false, belly: 0, hair: 'short', cuts: ADULT_M, weight: 22 },
  { id: 'man-broad', height: 1.76, scale: [0.95, 1.05], build: 1.1, kind: 'adult', female: false, belly: 1, hair: 'crop', cuts: ADULT_M, weight: 10 },
  { id: 'woman', height: 1.67, scale: [0.94, 1.06], build: 0.88, kind: 'adult', female: true, belly: 0, hair: 'long', cuts: ADULT_F, weight: 20 },
  { id: 'woman-bob', height: 1.7, scale: [0.94, 1.05], build: 0.9, kind: 'adult', female: true, belly: 0, hair: 'bob', cuts: ADULT_F, weight: 13 },
  { id: 'boy', height: 1.32, scale: [0.84, 1.1], build: 0.95, kind: 'child', female: false, belly: 0, hair: 'short', cuts: [CUT.CASUAL, CUT.JACKET, CUT.JACKET_WINTER], weight: 7 },
  { id: 'girl', height: 1.24, scale: [0.89, 1.1], build: 0.92, kind: 'child', female: true, belly: 0, hair: 'ponytail', cuts: [CUT.CASUAL, CUT.SKIRT, CUT.JACKET, CUT.JACKET_WINTER], weight: 7 },
  { id: 'senior-man', height: 1.73, scale: [0.95, 1.04], build: 0.98, kind: 'senior', female: false, belly: 0.5, hair: 'crop', hat: true, cuts: ADULT_M, weight: 10 },
  { id: 'senior-woman', height: 1.61, scale: [0.95, 1.04], build: 0.9, kind: 'senior', female: true, belly: 0.3, hair: 'bun', cuts: ADULT_F, weight: 11 },
];

export const HEIGHT_RANGE = [1.1, 1.95] as const;

/** archetyp = tělo × střih (jedna geometrie na LOD) */
export interface Archetype { id: string; body: number; cut: Cut }

const archetype = (body: number, cut: Cut): Archetype => ({ id: `${BODIES[body].id}/${CUT_NAMES[cut]}`, body, cut });
/** Těla s kloboukem mají na konci i zimní střihy s obyčejnou čepicí; v nabídce vzhledu hráče (`Body.cuts`) nejsou. */
export const ARCHETYPES: readonly Archetype[] = [
  ...BODIES.flatMap((b, body) => b.cuts.map((cut) => archetype(body, cut))),
  ...BODIES.flatMap((b, body) => b.hat ? [archetype(body, CUT.JACKET_CAP), archetype(body, CUT.COAT_CAP)] : []),
  // masky: čarodějnice (ženy a dívky), Mikuláš (muži), anděl (ženy) a čert (dospělí)
  ...BODIES.flatMap((b, body) => b.kind === 'child' ? (b.female ? [archetype(body, CUT.SKIRT_WITCH)] : [])
    : [...(b.female ? [CUT.SKIRT_WITCH, CUT.SKIRT_HALO] : [CUT.COAT_MITRE]), CUT.COAT_HORNS].map((cut) => archetype(body, cut))),
];

const INDEX = new Map(ARCHETYPES.map((a, i) => [`${a.body}:${a.cut}`, i]));
/** index archetypu, nebo −1, když tělo střih nenosí */
export function archetypeIndex(body: number, cut: Cut): number {
  return INDEX.get(`${body}:${cut}`) ?? -1;
}

/** velikost postavy proti dospělému 1,75 m; `scale` samo je jen odchylka od výšky vlastního těla (dítě 1,24 m má kolem 1) */
export const bodySize = (arch: number, scale: number): number => BODIES[ARCHETYPES[arch].body].height * scale / 1.75;

/**
 * Archetyp, jehož geometrii postava použije v úrovni detailu `lod`, když se má kreslit méně různých geometrií
 * (prohlížeč bez WEBGL_multi_draw: každá různá geometrie v dávce = vlastní draw call, core/multiDrawFallback.ts).
 * LOD0 beze změny. LOD1: střih zjednodušený na třídu (lehké, bunda nebo kabát, zimní). LOD2 (malé postavy v dálce):
 * navíc tělo podle skupiny (dospělý muž, dospělá žena, dítě). Klobouk se od LOD1 kreslí jako čepice. Paleta a pivoty zůstávají postavy.
 */
export function reducedArchetype(arch: number, lod: number): number {
  if (lod <= 0) return arch;
  const a = ARCHETYPES[arch];
  const cls: Cut = cutParts(a.cut).cap ? (lod < 2 && BODIES[a.body].hat ? CUT.JACKET_CAP : CUT.JACKET_WINTER) : a.cut === CUT.JACKET || a.cut === CUT.COAT ? CUT.JACKET : CUT.CASUAL;
  let body = a.body;
  if (lod >= 2) {
    const b = BODIES[a.body];
    body = BODIES.findIndex((q) => q.kind === (b.kind === 'child' ? 'child' : 'adult') && (b.kind === 'child' || q.female === b.female));
  }
  const i = archetypeIndex(body, cls);
  return i >= 0 ? i : arch;
}

export interface Proportions extends Pivots {
  height: number;
  headR: number; headY: number; headZ: number; chinY: number; neckR: number;
  shoulderX: number; armR: number; armTilt: number; upperArm: number; forearm: number; wristY: number; handLen: number;
  hipX: number; legR: number; ankleY: number; footLen: number; footW: number;
  crotchY: number; beltY: number; waistY: number; chestY: number;
  /** poloviční šířky trupu (x) a hloubky (z) */
  hipW: number; waistW: number; chestW: number; hipD: number; waistD: number; chestD: number;
  /** posun břicha a hrudi dopředu (z) */
  bellyZ: number; chestZ: number;
}

/**
 * Anatomické proporce těla ve výchozí výšce (dospělý: hlava ~1/7,3 výšky, rameno 0,815 H, kyčelní kloub 0,51 H,
 * koleno 0,285 H; dítě větší hlava a kratší nohy; senior mírně shrbený s hlavou vpředu). Paže visí s mírným
 * odtažením (`armTilt`), aby ruce minuly boky; pivoty loktu jsou proto ve výšce skloněného nadloktí.
 */
export function proportions(b: Body): Proportions {
  const H = b.height, child = b.kind === 'child', senior = b.kind === 'senior', f = b.female;
  const headR = H * (child ? 0.082 : 0.064);
  const headY = H - headR * 1.06;
  const shoulderY = H * (child ? 0.785 : senior ? 0.806 : 0.815);
  const armTilt = f ? 0.13 : 0.1;
  const upperArm = H * (child ? 0.165 : 0.186), forearm = H * (child ? 0.135 : 0.146);
  const elbowY = shoulderY - upperArm * Math.cos(armTilt);
  const wristY = elbowY - forearm * Math.cos(armTilt);
  const hipY = H * (child ? 0.48 : 0.51);
  const hipX = H * (child ? 0.048 : 0.052) * (f ? 1.05 : 1);
  const legR = H * (child ? 0.042 : 0.04) * (f ? 1.04 : 1) * (1 + 0.12 * b.belly);
  const shoulderX = H * (child ? 0.1 : 0.106) * b.build;
  const hipW = hipX + legR * (f ? 1.15 : 1.02);
  const waistW = Math.max(hipW * (f ? 0.8 : 0.9), shoulderX * 0.62) * (1 + 0.22 * b.belly);
  const chestW = shoulderX * (f ? 0.84 : 0.88);
  return {
    height: H,
    headR, headY, headZ: senior ? H * 0.014 : H * 0.004, chinY: headY - headR * 0.95, neckR: headR * (f ? 0.38 : 0.42),
    shoulderY, shoulderZ: 0, elbowY, elbowZ: 0, wristY,
    shoulderX, armR: H * (child ? 0.027 : 0.025) * (0.85 + 0.15 * b.build), armTilt, upperArm, forearm, handLen: H * 0.105,
    hipY, kneeY: H * (child ? 0.26 : 0.285), hipX, legR, ankleY: H * 0.042, footLen: H * 0.15, footW: legR * 1.45,
    crotchY: hipY - H * 0.045, beltY: hipY + H * 0.06, waistY: H * (child ? 0.6 : 0.62), chestY: H * (child ? 0.69 : 0.72),
    hipW, waistW, chestW,
    hipD: hipW * (f ? 0.78 : 0.7), waistD: waistW * (0.62 + 0.2 * b.belly), chestD: chestW * (f ? 0.72 : 0.64),
    bellyZ: H * 0.025 * b.belly, chestZ: f && !child ? H * 0.012 : 0,
  };
}

/** tabulka pivotů po tělech (`aRig.x = tělo * JOINT_STRIDE + kloub`) */
export const PIVOTS = pivotTable(BODIES.map(proportions));

/**
 * Úchop pravé ruky v póze „drží předmět“ (`HOLD_ANGLES`, deštník C2a) po tělech: [x, y, z] na tělo v souřadnicích
 * postavy při měřítku 1 (počátek na zemi, obličej +z). Bod leží v dlani (`handLen` × 0,45 pod zápěstím) a pohne se
 * s předloktím stejně jako vrcholy dlaně ve shaderu.
 */
export const HOLD_HAND: Float32Array = (() => {
  const out = new Float32Array(BODIES.length * 3);
  const par = new Float64Array(POSE_PARAMS);
  BODIES.forEach((b, body) => {
    const p = proportions(b);
    const reach = p.upperArm + p.forearm + p.handLen * 0.45;
    const v = [-(p.shoulderX + reach * Math.sin(p.armTilt)), p.shoulderY - reach * Math.cos(p.armTilt), p.shoulderZ];
    poseParams(PIVOTS, body, { state: STATE.STAND, hold: true }, par);
    poseVertexAngles(PIVOTS, body * JOINT_STRIDE + JOINT.R_FOREARM, par, v, [0, 1, 0]);
    out.set(v, body * 3);
  });
  return out;
})();

/** pravá dlaň v klidové póze (vstup pro `posePoint`) */
export const REST_HAND: Float32Array = (() => {
  const out = new Float32Array(BODIES.length * 3);
  BODIES.forEach((b, body) => {
    const p = proportions(b), reach = p.upperArm + p.forearm + p.handLen * 0.45;
    out.set([-(p.shoulderX + reach * Math.sin(p.armTilt)), p.shoulderY - reach * Math.cos(p.armTilt), p.shoulderZ], body * 3);
  });
  return out;
})();

/** Bod předávající ruky v póze natažené paže. */
export const CARRY_HAND: Float32Array = (() => {
  const out = new Float32Array(BODIES.length * 3);
  const par = new Float64Array(POSE_PARAMS);
  BODIES.forEach((b, body) => {
    const p = proportions(b), reach = p.upperArm + p.forearm + p.handLen * 0.45;
    const v = [-(p.shoulderX + reach * Math.sin(p.armTilt)), p.shoulderY - reach * Math.cos(p.armTilt), p.shoulderZ];
    poseParams(PIVOTS, body, { state: STATE.STAND, carry: true }, par);
    poseVertexAngles(PIVOTS, body * JOINT_STRIDE + JOINT.R_FOREARM, par, v, [0, 1, 0]);
    out.set(v, body * 3);
  });
  return out;
})();

/** dlaň držené ruky po tělech a kódech `LINK` 1–4 (měřítko 1): [tělo × 4 + kód − 1] × xyz */
export const LINK_HAND: Float32Array = (() => {
  const out = new Float32Array(BODIES.length * 12), par = new Float64Array(POSE_PARAMS);
  BODIES.forEach((b, body) => {
    const p = proportions(b), reach = p.upperArm + p.forearm + p.handLen * 0.45;
    for (let link = 1; link <= 4; link++) {
      const right = link > 2, v = [(right ? -1 : 1) * (p.shoulderX + reach * Math.sin(p.armTilt)), p.shoulderY - reach * Math.cos(p.armTilt), p.shoulderZ];
      poseParams(PIVOTS, body, { state: STATE.STAND, link }, par);
      poseVertexAngles(PIVOTS, body * JOINT_STRIDE + (right ? JOINT.R_FOREARM : JOINT.L_FOREARM), par, v, [0, 1, 0]);
      out.set(v, (body * 4 + link - 1) * 3);
    }
  });
  return out;
})();

/** výška ramene postavy (m) */
export function shoulderHeight(arch: number, scale: number): number { return PIVOTS[ARCHETYPES[arch].body * PIVOTS_PER_ARCH * 4] * scale; }

/**
 * Kam postavit druhého, aby se dlaně potkaly, když ho první drží `side` rukou a oba míří stejně: `x` do strany
 * (kladné vlevo od prvního), `z` dopředu, `gap` = rozdíl výšky dlaní (m).
 */
export function handHoldOffset(a: { arch: number; scale: number }, b: { arch: number; scale: number }, side: 'left' | 'right'): { x: number; z: number; gap: number } {
  const [la, lb] = linkCodes(shoulderHeight(a.arch, a.scale), shoulderHeight(b.arch, b.scale), side);
  const i = (ARCHETYPES[a.arch].body * 4 + la - 1) * 3, j = (ARCHETYPES[b.arch].body * 4 + lb - 1) * 3, H = LINK_HAND;
  return { x: H[i] * a.scale - H[j] * b.scale, z: H[i + 2] * a.scale - H[j + 2] * b.scale, gap: H[i + 1] * a.scale - H[j + 1] * b.scale };
}

/** délka dvojkroku po tělech při měřítku 1 (`strideFromHip`; fáze chůze podle dráhy bez klouzání) */
export const STRIDE: Float32Array = Float32Array.from(BODIES, (b) => strideFromHip(proportions(b).hipY));

/** délka dvojkroku postavy archetypu `arch` v měřítku `scale` */
export function strideOf(arch: number, scale: number): number {
  return STRIDE[ARCHETYPES[arch].body] * scale;
}

/** délka kroku v úzké sukni proti běžné */
export const NARROW_STEP = 0.92;

/** Osobní rytmus chodce. Kratší švih potřebuje na stejnou dráhu více kroků,
 * proto se mění amplituda i délka dvojkroku, nikoli jen rychlost animace. */
export function walkingGait(seed: number, arch: number, scale: number, narrow = false) {
  const r = mulberry32(seed ^ 0x673cf423);
  const body = BODIES[ARCHETYPES[arch].body];
  const own = (body.kind === 'senior' ? 0.72 : 0.82) + 0.18 * r();
  // úzká sukně krok zkrátí; fáze jde podle dráhy, takže chodec stejnou rychlostí udělá víc kroků
  const amp = narrow ? Math.asin(NARROW_STEP * Math.sin(WALK_HIP * own)) / WALK_HIP : own;
  const stride = strideFromHip(proportions(body).hipY * scale, amp);
  return { amp, stride, phase: r() * 2 * Math.PI };
}
