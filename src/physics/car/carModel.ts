// Jízdní model auta bez enginu a bez three.js: parametry, pneumatika, hnací síla, geometrie řízení, pružina.
// Jednotky SI, y nahoru, vpřed = +z a vlevo = +x při natočení 0 (stejně jako ve hře).
import { GRAVITY_MPS2 as G } from '../../vehicles/roadPhysics';

export interface CarModel {
  mass: number;
  /** poloviny karoserie (šířka, výška, délka) a světlá výška */
  half: readonly [number, number, number];
  clearance: number;
  /** výška těžiště nad vozovkou a jeho posun vpřed od středu karoserie */
  cg: number; cgZ: number;
  /** setrvačnost kolem příčné (klopení), svislé (stáčení) a podélné osy (náklon), kg·m² */
  inertia: readonly [number, number, number];
  wheelbase: number; track: number;
  /** podíl váhy na přední nápravě */
  front: number;
  wheelR: number; wheelI: number;
  /** největší úhel řízení v ose vozu (rad) */
  maxSteer: number;
  /** vlastní frekvence a poměrný útlum pružení, zdvih od stání k dorazu, nejkratší délka, stabilizátor (N/m) */
  suspHz: number; suspDamp: number; bump: number; lenMin: number; antiRoll: number;
  /** motor: moment (N·m), výkon (W), účinnost, převody a otáčky (1/min) */
  torque: number; power: number; eff: number; gears: readonly number[]; final: number; rpm: readonly [number, number];
  cdA: number; roll: number;
  /** nejvyšší brzdná síla v násobcích tíhy a její podíl vpředu */
  brakeG: number; brakeFront: number;
  /** díl hnací síly na přední nápravě: 1 přední pohon, 0,5 všechna kola, 0 zadní */
  driveFront: number;
  /** násobek přilnavosti proti osobní pneumatice */
  grip: number;
}

/** Referenční auto: Škoda Octavia Combi 1.5 TSI (ADAC Autotest); těžiště, setrvačnost a podvozek jsou typické hodnoty třídy. Rejd dává výrobcem udaný průměr stopy 10,4 m. */
export const FAMILY_CAR: CarModel = {
  mass: 1500, half: [0.915, 0.52, 2.345], clearance: 0.16, cg: 0.56, cgZ: 0, inertia: [2300, 2550, 560],
  wheelbase: 2.686, track: 1.54, front: 0.5, wheelR: 0.317, wheelI: 1.1, maxSteer: 0.63,
  suspHz: 1.4, suspDamp: 0.35, bump: 0.09, lenMin: 0.1, antiRoll: 14000,
  torque: 250, power: 110000, eff: 0.88, gears: [3.765, 2.273, 1.531, 1.133, 0.88, 0.70, 0.60], final: 4.438, rpm: [1500, 5900],
  cdA: 0.594, roll: 0.011, brakeG: 1.6, brakeFront: 0.68, driveFront: 1, grip: 1,
};
/** Vysoká dodávka: těžiště dává SSF ≈ 1,12 (průměr velkých dodávek podle NHTSA). */
export const TALL_VAN: CarModel = {
  ...FAMILY_CAR, mass: 2300, half: [0.96, 0.95, 2.6], cg: 0.76, inertia: [5200, 5400, 1500], wheelbase: 3.1, track: 1.70,
  wheelR: 0.34, suspHz: 1.6, antiRoll: 30000,
};

/** Přilnavost: vrchol a hodnota při plném prokluzu. Asfalt a sníh podle brzdných drah z testů pneumatik (docs/PHYSICS.md). */
export interface Grip { peak: number; slide: number }
export const GRIP = {
  asphaltDry: { peak: 1.25, slide: 0.90 }, asphaltWet: { peak: 0.78, slide: 0.55 },
  settDry: { peak: 0.75, slide: 0.60 }, settWet: { peak: 0.40, slide: 0.30 },
  snow: { peak: 0.36, slide: 0.32 }, snowSummerTyres: { peak: 0.21, slide: 0.19 },
} as const satisfies Record<string, Grip>;

/** boční přilnavost proti podélné: běžné auto zatočí s 0,85–0,95 g, ale brzdí s 1,1 g */
export const LAT = 0.8;
/** skluz a směrová úchylka na vrcholu přilnavosti */
export const SLIP_PEAK = 0.12, ALPHA_PEAK = Math.tan(8 * Math.PI / 180);

/** Díl vrcholové přilnavosti podle normovaného celkového skluzu (1 = vrchol); za vrcholem klesá pozvolna. */
export function tyre(sigma: number, slideRatio: number): number {
  if (sigma <= 1) return 1.5 * sigma - 0.5 * sigma ** 3;
  return slideRatio + (1 - slideRatio) * Math.exp(-(sigma - 1) / 2);
}

/** Tažná síla na kolech při plném plynu a nejlepším převodu (N). */
export function driveForce(m: CarModel, v: number): number {
  let best = 0;
  for (const g of m.gears) {
    const rpm = v / m.wheelR * g * m.final * 60 / (2 * Math.PI);
    if (rpm > m.rpm[1]) continue;
    best = Math.max(best, Math.min(m.torque, m.power / (Math.max(rpm, m.rpm[0]) * 2 * Math.PI / 60)) * g * m.final * m.eff / m.wheelR);
  }
  return best;
}

/** Odpor vzduchu a valení (N). */
export const dragForce = (m: CarModel, v: number): number => 0.6 * m.cdA * v * v + m.roll * m.mass * G;

/** Úhel levého (side = 1) nebo pravého (−1) předního kola podle Ackermanna; kladný = doleva. */
export function wheelSteer(m: CarModel, steer: number, side: number): number {
  if (Math.abs(steer) < 1e-6) return steer;
  return Math.atan(m.wheelbase / (m.wheelbase / Math.tan(steer) - side * m.track / 2));
}

export function suspension(m: CarModel) {
  const w = 2 * Math.PI * m.suspHz, sag = G / w ** 2, rest = m.lenMin + m.bump;
  // rest = délka při stání, max = volná délka pružiny, attach = výška uchycení nad těžištěm
  return { rate: w ** 2, damp: 2 * m.suspDamp * w, rest, max: rest + sag, attach: m.wheelR - m.cg + rest };
}

/** Největší rovnovážné příčné zrychlení (m/s²) pneumatik. */
export const lateralGrip = (g: Grip): number => g.peak * LAT * G;
