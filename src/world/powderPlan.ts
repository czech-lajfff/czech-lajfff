// Prašná brána: společné rozměry běžného i podrobného modelu. Tvar a výšky podle 3D modelu IPR Praha (list Praha 6-1)
// a fotografií; výšky z OSM (tělo 44 m, střecha 65 m) jsou asi o 9 m vyšší než skutečnost. +x k náměstí Republiky,
// −x do Celetné, −z k Obecnímu domu.
import measured from '../data/powderRoof.json';

export type XZ = [number, number];

/** poloviční rozměry tělesa v líci zdi */
export const BODY = { x: 6.9, z: 7.05 };
/** průjezd: líce pilířů, patka a vrchol lomeného oblouku */
export const GATE = { z0: -4.1, z1: 4.45, hs: 4.6, apex: 9.5 };
/** výšky nad patou (m) */
export const Y = {
  band: 9.95, bandTop: 10.8, kings: 11.3, lowSpring: 14.4, lowTop: 16.35, window: 13.4, windowTop: 17.7, gable: 21.8,
  niche: 16.9, nicheSpring: 19.5, nicheTop: 21.2, string: 22.5, peak: 24.3, upper: 24.7, upperTop: 28.6,
  pendant: 30.9, spring: 31.5, tip: 34.4, cornice: 35.3, walk: 35.4, parapet: 38.1, cone: measured.cone, ball: 47.5,
  eaves: measured.eaves, ridge: measured.ridge, crest: 56.7, vane: 60.6, stairs: 15,
};
/** Horní hrana ochozu je současně spodním okrajem pláště pod okapem.
 * V dálce plášť odpadá a plocha dosahuje přímo k okapu. */
export const WALK_TOP = { medium: Y.walk + 0.1, ultra: Y.walk + 0.05, distant: Y.eaves };
/** svislé osy průčelí (m od středu stěny) */
export const AXIS = { low: 4.05, lowW: 3.8, win: 2.0, niche: [2.95, 5.35], nicheW: 2.1, upper: 1.95, upperW: 1.65, saints: [-3.75, 0, 3.75], pier: 4.15, side: 0.8 };
/** horní arkáda: šest oslích hřbetů na každé stěně */
export const TOP_ARCHES = 6;
/** nárožní věžičky */
export const TURRETS: XZ[] = [[-6.75, -6.9], [6.75, -6.9], [6.75, 6.9], [-6.75, 6.9]];
export const TURRET_R = 1.05;
/** okap osmiboké střechy a hřeben podél z */
export const EAVES: XZ[] = measured.outline.map(([x, z]) => [x, z]);
export const RIDGE = measured.ends;

/** Vodorovná poloha středu širší střešní plochy ve výšce vikýře. */
export function roofSideX(side: number, y: number): number {
  const edge = side < 0 ? (EAVES[7][0] + EAVES[0][0]) / 2 : (EAVES[3][0] + EAVES[4][0]) / 2;
  const midpoint = (RIDGE.x0 + RIDGE.x1) / 2;
  return edge + (midpoint - edge) * (y - Y.eaves) / (Y.ridge - Y.eaves);
}
/** vikýře na širších stěnách střechy: výška paty */
export const DORMERS = [40.6, 48.4];
/** Krytý most do Obecního domu (OSM 225234255): půdorys, oblouk nad ulicí, lodžie se třemi oblouky, římsa a atika.
 *  Výšky jsou odečtené z fotografií podle pásů věže, přesnost asi ±0,5 m. */
export const BRIDGE = {
  x0: -1.05, x1: 5.45, z0: -13.95, z1: -7.05, arch: { z0: -13.3, z1: -7.5, hs: 4.5, crown: 7.4 },
  sill: 8.9, bay: 1.38, w: 1.16, spring: 10.35, cornice: 11.7, parapet: 12.7, pier: 2.35,
};
/** schodišťová věžička u přechodu do Obecního domu a arkýř nad ní */
export const STAIR = { x: -3.8, z: -7.6, r: 1.3 };
export const ORIEL = { u: 4.6, y0: 18.5, y1: 23.2, top: 25.6 };
/** stěny: průčelí mají `rich`; yaw natočí +z ven */
export const FACES = [
  { x: BODY.x, z: 0, yaw: Math.PI / 2, w: BODY.z * 2, rich: true, gate: -(GATE.z0 + GATE.z1) / 2 },
  { x: 0, z: -BODY.z, yaw: Math.PI, w: BODY.x * 2, rich: false, gate: 0 },
  { x: -BODY.x, z: 0, yaw: -Math.PI / 2, w: BODY.z * 2, rich: true, gate: (GATE.z0 + GATE.z1) / 2 },
  { x: 0, z: BODY.z, yaw: 0, w: BODY.x * 2, rich: false, gate: 0 },
];

/** oslí hřbet: obrys oblouku od pravé paty přes hrot k levé; `seg` úseků na rameno */
export function ogee(w: number, spring: number, tip: number, seg = 6): XZ[] {
  const a = w / 2, h = tip - spring, right: XZ[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg; // dole vypuklý čtvrtoblouk, nahoře vydutý přechod do hrotu
    if (t <= 0.6) { const f = t / 0.6 * 1.05; right.push([a * Math.cos(f), spring + h * 0.62 * Math.sin(f)]); }
    else { const s = (t - 0.6) / 0.4, x0 = a * Math.cos(1.05), y0 = h * 0.62 * Math.sin(1.05); right.push([x0 * (1 - s) ** 1.5, spring + y0 + (h - y0) * s ** 1.5]); }
  }
  right[seg] = [0, tip];
  return [...right, ...right.slice(0, seg).reverse().map(([x, y]): XZ => [-x, y])];
}

/** lomený oblouk průjezdu: od pravé paty přes vrchol k levé, vodorovná osa kolem středu brány */
export function gateArch(grow = 0, seg = 8): XZ[] {
  const a = (GATE.z1 - GATE.z0) / 2, k = GATE.apex - GATE.hs, c = (k * k - a * a) / (2 * a), R = a + c + grow, top = Math.acos(c / R), out: XZ[] = [];
  for (let i = 0; i <= seg; i++) { const f = top * i / seg; out.push([R * Math.cos(f) - c, GATE.hs + R * Math.sin(f)]); }
  return [...out, ...out.slice(0, seg).reverse().map(([x, y]): XZ => [-x, y])];
}
