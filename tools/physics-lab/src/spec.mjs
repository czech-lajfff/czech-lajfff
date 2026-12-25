// Společné parametry pro všechny enginy. SI jednotky, y nahoru, vpřed = +z při natočení 0 (stejně jako ve hře).
export const G = 9.80665;
export const DT = 1 / 60;

/**
 * Referenční auto: Škoda Octavia Combi 1.5 TSI mHEV DSG (ADAC Autotest AT6469: 1 414 kg, obrysový průměr 11,2 m,
 * 100–0 km/h 35,1 m, 0–100 km/h 8,6 s z výroby). Těžiště, setrvačnost a podvozek výrobce neuvádí, jsou to typické
 * hodnoty třídy; převody jsou přibližné.
 */
export const CAR = {
  mass: 1500, half: [0.915, 0.52, 2.345], cg: 0.56, clearance: 0.16,
  inertia: [2300, 2550, 560], // příčná osa (klopení vpřed), svislá, podélná (náklon)
  wheelbase: 2.686, track: 1.54, front: 0.5, wheelR: 0.317, wheelW: 0.2, wheelI: 1.1,
  maxSteer: 0.575,
  suspHz: 1.4, suspDamp: 0.35, bump: 0.09, lenMin: 0.1, antiRoll: 14000,
  torque: 250, power: 110000, eff: 0.88, gears: [3.765, 2.273, 1.531, 1.133, 0.88, 0.70, 0.60], final: 4.438, rpm: [1500, 5900],
  cdA: 0.27 * 2.2, roll: 0.011, brakeG: 1.6, brakeFront: 0.68,
};
/** Vysoká dodávka: poloha těžiště dává SSF ≈ 1,12 (průměr velkých dodávek podle NHTSA). */
export const VAN = { ...CAR, mass: 2300, half: [0.96, 0.95, 2.6], cg: 0.76, inertia: [5200, 5400, 1500], wheelbase: 3.1, track: 1.70, wheelR: 0.34, suspHz: 1.6, antiRoll: 30000 };
export const BIKE = {
  mass: 92, half: [0.2, 0.5, 0.55], cg: 1.05, clearance: 0.62, inertia: [14, 6, 12],
  leanK: 4000, leanD: 600, // vyrovnávání jezdcem (N·m/rad, N·m·s/rad), tlumení omezuje krok 1/60 s
  wheelbase: 1.05, track: 0, front: 0.42, wheelR: 0.34, wheelW: 0.04, wheelI: 0.12, maxSteer: 0.8,
  suspHz: 3.2, suspDamp: 0.6, bump: 0.03, lenMin: 0.05, antiRoll: 0, cdA: 0.6, roll: 0.006, brakeG: 0.9, brakeFront: 0.65,
};

/**
 * Vrchol a skluz přilnavosti (peak, slide) a skluz, při němž je vrchol. Suchý a mokrý asfalt a sníh jsou kalibrované
 * na brzdných dráhách z testů pneumatik, dlažba je střed rozpětí ČVUT; podrobně v README.
 */
export const SURF = {
  asfaltSucho: { name: 'asfalt, sucho', peak: 1.25, slide: 0.90 },
  asfaltMokro: { name: 'asfalt, mokro', peak: 0.78, slide: 0.55 },
  dlazbaSucho: { name: 'dlažba, sucho', peak: 0.75, slide: 0.60 },
  dlazbaMokro: { name: 'dlažba, mokro', peak: 0.40, slide: 0.30 },
  snih: { name: 'sníh, zimní pneumatiky', peak: 0.36, slide: 0.32 },
  snihLeto: { name: 'sníh, letní pneumatiky', peak: 0.21, slide: 0.19 },
};
/** boční přilnavost proti podélné: běžné auto zatočí s 0,85–0,95 g, ale brzdí s 1,1 g */
export const LAT = 0.8;
export const SLIP_PEAK = 0.12, ALPHA_PEAK = Math.tan(8 * Math.PI / 180);

/** Tvar pneumatiky: poměr k vrcholu přilnavosti podle normovaného celkového skluzu (1 = vrchol). */
export function tyre(sigma, slideRatio) {
  if (sigma <= 1) return 1.5 * sigma - 0.5 * sigma ** 3;
  return slideRatio + (1 - slideRatio) * Math.exp(-(sigma - 1) / 2);
}
/** Tažná síla na kolech z momentu, výkonu a nejlepšího převodu (N). */
export function driveForce(s, v) {
  if (!s.gears) return Math.min(260, 260 / Math.max(0.5, v)); // kolo: 260 W, nejvýš 260 N
  let best = 0;
  for (const g of s.gears) {
    const rpm = v / s.wheelR * g * s.final * 60 / (2 * Math.PI);
    if (rpm > s.rpm[1]) continue;
    const w = Math.max(rpm, s.rpm[0]) * 2 * Math.PI / 60;
    best = Math.max(best, Math.min(s.torque, s.power / w) * g * s.final * s.eff / s.wheelR);
  }
  return best;
}
/** Úhly předních kol podle Ackermanna; kladné natočení = doleva (+x). [levé, pravé] */
export function ackermann(s, steer) {
  if (Math.abs(steer) < 1e-6 || !s.track) return [steer, steer];
  const R = s.wheelbase / Math.tan(steer);
  return [Math.atan(s.wheelbase / (R - s.track / 2)), Math.atan(s.wheelbase / (R + s.track / 2))];
}
/** Kola: [x, z, přední]. Auto: PL, PP, ZL, ZP; kolo: přední, zadní. */
export function wheelPos(s) {
  const zf = s.wheelbase * (1 - s.front), zr = -s.wheelbase * s.front;
  return s.track ? [[s.track / 2, zf, 1], [-s.track / 2, zf, 1], [s.track / 2, zr, 0], [-s.track / 2, zr, 0]] : [[0, zf, 1], [0, zr, 0]];
}
export function suspension(s) {
  const w = 2 * Math.PI * s.suspHz, sag = G / w ** 2, rest = s.lenMin + s.bump;
  // rest = délka při stání, max = volná délka pružiny; attach = výška uchycení nad těžištěm
  return { w, sag, rest, max: rest + sag, attach: s.wheelR - s.cg + rest };
}
/** Posun karosářského kvádru od těžiště: spodek ve výšce `clearance`. */
export const boxOffset = (s) => s.clearance + s.half[1] - s.cg;

// kostra sražené postavy: 14 těl a 13 kloubů jako src/physics/AvatarFall.ts, hmotnosti podle dospělého 75 kg
const part = (parent, joint, from, to, r, mass, hinge) => ({ parent, joint, from, to, r, mass, hinge });
export const SKELETON = [
  part(-1, null, [0, 0.95, 0], [0, 1.08, 0], 0.13, 11),
  part(0, [0, 1.12, 0], [0, 1.16, 0], [0, 1.28, 0], 0.12, 13, [-0.35, 0.55]),
  part(1, [0, 1.34, 0], [0, 1.36, 0], [0, 1.42, 0], 0.13, 14, [-0.3, 0.4]),
  part(2, [0, 1.52, 0], [0, 1.60, 0], [0, 1.68, 0], 0.095, 5.5, [-0.6, 0.6]),
  part(2, [0.19, 1.44, 0], [0.21, 1.40, 0], [0.23, 1.20, 0], 0.05, 2.1),
  part(4, [0.23, 1.15, 0], [0.23, 1.11, 0], [0.24, 0.90, 0], 0.045, 1.7, [-2.4, 0.08]),
  part(2, [-0.19, 1.44, 0], [-0.21, 1.40, 0], [-0.23, 1.20, 0], 0.05, 2.1),
  part(6, [-0.23, 1.15, 0], [-0.23, 1.11, 0], [-0.24, 0.90, 0], 0.045, 1.7, [-2.4, 0.08]),
  part(0, [0.1, 0.92, 0], [0.1, 0.84, 0], [0.1, 0.58, 0], 0.075, 7.6, [-1.6, 0.45]),
  part(8, [0.1, 0.50, 0], [0.1, 0.44, 0], [0.1, 0.16, 0], 0.055, 3.4, [-0.08, 2.4]),
  part(9, [0.1, 0.09, 0], [0.1, 0.045, 0.02], [0.1, 0.045, 0.16], 0.04, 1, [-0.65, 0.55]),
  part(0, [-0.1, 0.92, 0], [-0.1, 0.84, 0], [-0.1, 0.58, 0], 0.075, 7.6, [-1.6, 0.45]),
  part(11, [-0.1, 0.50, 0], [-0.1, 0.44, 0], [-0.1, 0.16, 0], 0.055, 3.4, [-0.08, 2.4]),
  part(12, [-0.1, 0.09, 0], [-0.1, 0.045, 0.02], [-0.1, 0.045, 0.16], 0.04, 1, [-0.65, 0.55]),
];

// --- malá vektorová výbava ---
export const V = {
  add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  scale: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  rot: (q, v) => {
    const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
  },
  yaw: (h) => [0, Math.sin(h / 2), 0, Math.cos(h / 2)],
  axis: (a, t) => { const s = Math.sin(t / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(t / 2)]; },
  mul: (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
  /** otočení osy y do směru d */
  fromY: (d) => { const [x, y, z] = V.norm(d); if (y < -0.99999) return [1, 0, 0, 0]; const q = [z, 0, -x, 1 + y], l = Math.hypot(...q); return q.map((c) => c / l); },
};
export function rng(seed) { let s = seed | 0; return () => { s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
