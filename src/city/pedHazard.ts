/** Přímková předpověď na krátký čas, vše v metrech a sekundách. Bez vazby na vykreslení. */
export interface HazardPoint { x: number; z: number }
export interface RoadHazard extends HazardPoint {
  y: number;
  /** jednotkový vektor podélné osy (+z vozidla), rychlost je při couvání záporná */
  fx: number; fz: number; speed: number;
  halfLength: number; halfWidth: number;
  beacon: boolean;
}

// Nie a kol., Sci Rep 11, 3996 (2021): při úspěšném úhybu 0,17–0,24 s na rozhodnutí,
// dalších 1,52–1,84 s na provedení. Ve hře předvídáme s rezervou 2,2 s.
export const HAZARD_TIME = 2.2;
export const MIN_HAZARD_SPEED = 0.6; // pomalé popojíždění pod rychlostí běžné chůze
export const PED_RADIUS = 0.35;
export const HORN_RANGE = 24;
export const BEACON_RANGE = 35;

/** První vstup bodu (vyjadřujícího chodce) do rozšířeného obdélníku vozidla, nebo Infinity. */
export function impactTime(along: number, side: number, va: number, vs: number, length: number, width: number, horizon: number): number {
  let enter = 0, exit = horizon;
  if (Math.abs(va) < 1e-5) {
    if (Math.abs(along) > length) return Infinity;
  } else {
    const a = (-length - along) / va, b = (length - along) / va;
    enter = Math.max(enter, Math.min(a, b)); exit = Math.min(exit, Math.max(a, b));
  }
  if (Math.abs(vs) < 1e-5) {
    if (Math.abs(side) > width) return Infinity;
  } else {
    const a = (-width - side) / vs, b = (width - side) / vs;
    enter = Math.max(enter, Math.min(a, b)); exit = Math.min(exit, Math.max(a, b));
  }
  return enter <= exit ? enter : Infinity;
}

export const HazardAction = { None: 0, Stop: 1, Dodge: 2, Yield: 3 } as const;
export type HazardAction = (typeof HazardAction)[keyof typeof HazardAction];

/** Hrubý výběr kandidátů jednou za snímek: dráha vozu + rezerva na pohyb chodce. */
export function reactionBounds(v: RoadHazard | null, beaconCap: boolean, out: { x0: number; x1: number; z0: number; z1: number }): boolean {
  if (!v || Math.abs(v.speed) < MIN_HAZARD_SPEED) return false;
  const travel = v.speed * (v.beacon ? 3.2 : HAZARD_TIME);
  const margin = v.halfLength + v.halfWidth + 8; // zahrnuje i běžícího chodce
  const dx = travel * v.fx, dz = travel * v.fz;
  const cap = beaconCap ? BEACON_RANGE : Infinity;
  out.x0 = v.x + Math.max(-cap, Math.min(0, dx) - margin);
  out.x1 = v.x + Math.min(cap, Math.max(0, dx) + margin);
  out.z0 = v.z + Math.max(-cap, Math.min(0, dz) - margin);
  out.z1 = v.z + Math.min(cap, Math.max(0, dz) + margin);
  return true;
}

export function roadReaction(p: HazardPoint, vx: number, vz: number, v: RoadHazard): HazardAction {
  const dx = p.x - v.x, dz = p.z - v.z;
  const speed = Math.abs(v.speed);
  // Rychlé vyřazení vzdálených chodců, bez odmocniny. Maják dává delší předstih.
  const horizon = v.beacon ? 3.2 : HAZARD_TIME;
  const reach = speed * horizon + v.halfLength + 5;
  if (speed < MIN_HAZARD_SPEED || Math.abs(dx) > reach || Math.abs(dz) > reach) return HazardAction.None;
  const along = dx * v.fx + dz * v.fz, side = dx * v.fz - dz * v.fx;
  const w = v.halfWidth + PED_RADIUS + (v.beacon ? 0.85 : 0.15), l = v.halfLength + PED_RADIUS;
  // Pokud lze zůstat stát mimo dráhu, nevstupovat do ní. Už v dráze je lepší uhnout.
  if (impactTime(along, side, -v.speed, 0, l, w, horizon) !== Infinity) {
    return v.beacon ? HazardAction.Yield : HazardAction.Dodge;
  }
  const va = vx * v.fx + vz * v.fz - v.speed, vs = vx * v.fz - vz * v.fx;
  return impactTime(along, side, va, vs, l, w, horizon) === Infinity ? HazardAction.None : HazardAction.Stop;
}

/** Od dráhy kolmo stranou; šikmé varianty mohou obejít roh. Z osy lze na obě strany. */
export function dodgeTarget(p: HazardPoint, v: RoadHazard, i: number, out: HazardPoint): boolean {
  const side = (p.x - v.x) * v.fz - (p.z - v.z) * v.fx;
  const center = Math.abs(side) < 0.08;
  if (i >= (center ? 6 : 3)) return false;
  const sign = center ? (i < 3 ? 1 : -1) : Math.sign(side);
  const clear = v.halfWidth + PED_RADIUS + (v.beacon ? 1.1 : 0.45);
  const d = sign * Math.max(0.35, clear - sign * side);
  const a = i % 3 === 0 ? 0 : i % 3 === 1 ? -0.55 : 0.55;
  out.x = p.x + d * v.fz + a * v.fx;
  out.z = p.z - d * v.fx + a * v.fz;
  return true;
}

export function hearHorn(p: HazardPoint & { y: number }, v: RoadHazard): boolean {
  return Math.abs(p.y - v.y) < 2 && (p.x - v.x) ** 2 + (p.z - v.z) ** 2 < HORN_RANGE ** 2;
}

export function roadHazard(x: number, y: number, z: number, heading: number, speed: number, halfLength: number, halfWidth: number, beacon = false): RoadHazard {
  return { x, y, z, fx: Math.sin(heading), fz: Math.cos(heading), speed, halfLength, halfWidth, beacon };
}

/** Pás přechodu v souřadnicích vozidla; započítá i šikmou zebru a pomalu stojící vůz. */
export function crossingThreat(v: RoadHazard, ax: number, az: number, bx: number, bz: number, walkTime: number): boolean {
  const mx = (ax + bx) / 2 - v.x, mz = (az + bz) / 2 - v.z;
  const dx = (bx - ax) / 2, dz = (bz - az) / 2;
  const along = mx * v.fx + mz * v.fz, side = mx * v.fz - mz * v.fx;
  const sa = dx * v.fx + dz * v.fz, ss = dx * v.fz - dz * v.fx;
  // U chodníku rovnoběžného s vozem to není průjezd zebrou. Testujeme pás vozidla
  // a příslušnou část zebry, ne velký kruh kolem jejího středu.
  const width = v.halfWidth + PED_RADIUS;
  if (Math.abs(side) > Math.abs(ss) + width) return false;
  const u = Math.abs(ss) < 1e-5 ? 0 : Math.max(-1, Math.min(1, -side / ss));
  const l = v.halfLength + 1.65 + (Math.abs(ss) < 1e-5 ? Math.abs(sa) : Math.min(Math.abs(sa), Math.abs(sa / ss) * width));
  const horizon = Math.min(6, Math.max(HAZARD_TIME, walkTime + 1) + (v.beacon ? 1 : 0));
  return impactTime(along + u * sa, 0, -v.speed, 0, l, width, horizon) !== Infinity;
}

export function vehicleOccupies(p: HazardPoint & { y: number }, v: RoadHazard | null): boolean {
  if (!v || Math.abs(p.y - v.y) >= 2) return false;
  const dx = p.x - v.x, dz = p.z - v.z;
  return Math.abs(dx * v.fx + dz * v.fz) < v.halfLength + PED_RADIUS
    && Math.abs(dx * v.fz - dz * v.fx) < v.halfWidth + PED_RADIUS;
}
