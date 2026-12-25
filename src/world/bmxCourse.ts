import type { SportRoute } from '../missions/sportRun';
import { anchor, bankHeight, banks, contains } from './skatepark';

/**
 * Herní skladba uvnitř veřejného OSM polygonu Pražačky. Rozměry překážek jsou návrh modelu, nikoli zaměření
 * skutečného areálu; OSM zde dokládá místo a obrys, provozní podmínky dokládá správce skateparku.
 */
export const PUMP_TRACK = {
  x: 0,
  z: 4.1,
  rx: 7,
  rz: 5.4,
  width: 2.2,
  rollers: 10,
  rollerHeight: 0.20,
} as const;

/** U-rampa, pohled z boku v ose x; po obou bocích má vyvýšený coping a podélnou ochrannou stěnu. */
export const U_RAMP = {
  x: -7.1,
  z: -12.2,
  flatHalf: 1.55,
  transition: 2.4,
  deck: 0.85,
  halfWidth: 3.2,
  wallHeight: 0.82,
} as const;

export type BmxClosure = 'hours' | 'wet' | 'snow' | 'visibility';

export interface BmxSiteConditions {
  /** místní čas Prahy, 0–24 */
  readonly hour: number;
  readonly rain: number;
  readonly snow: number;
  readonly fog: number;
  readonly wet: number;
  readonly snowCover: number;
}

/** Řád veřejného skateparku: provoz 8–22 h, zavřeno za deště, na mokrém či zasněženém povrchu a při špatné viditelnosti. */
export function bmxClosure(c: BmxSiteConditions): BmxClosure | null {
  if (!Number.isFinite(c.hour) || c.hour < 8 || c.hour >= 22) return 'hours';
  if (c.snow > 0.05 || c.snowCover > 0.015) return 'snow';
  if (c.rain > 0.05 || c.wet > 0.08) return 'wet';
  if (c.fog > 0.72) return 'visibility';
  return null;
}

export function bmxSiteContains(x: number, z: number): boolean {
  return !!anchor && contains(x, z);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Povrch pumptracku vůči terénu. Neznámé body mimo betonovou stopu vrátí undefined. */
export function pumpTrackHeight(x: number, z: number): number | undefined {
  const dx = x - PUMP_TRACK.x, dz = z - PUMP_TRACK.z;
  if (Math.abs(dx) > PUMP_TRACK.rx + PUMP_TRACK.width || Math.abs(dz) > PUMP_TRACK.rz + PUMP_TRACK.width) return undefined;
  const radial = Math.hypot(dx / PUMP_TRACK.rx, dz / PUMP_TRACK.rz);
  if (Math.abs(radial - 1) > (PUMP_TRACK.width / 2 + 0.12) / Math.min(PUMP_TRACK.rx, PUMP_TRACK.rz)) return undefined;
  const theta = Math.atan2(dz / PUMP_TRACK.rz, dx / PUMP_TRACK.rx);
  const cos = Math.cos(theta), sin = Math.sin(theta);
  const cx = PUMP_TRACK.rx * cos, cz = PUMP_TRACK.rz * sin;
  const tx = -PUMP_TRACK.rx * sin, tz = PUMP_TRACK.rz * cos;
  const len = Math.hypot(tx, tz);
  const nx = -tz / len, nz = tx / len;
  const lateral = (dx - cx) * nx + (dz - cz) * nz;
  const half = PUMP_TRACK.width / 2;
  if (Math.abs(lateral) > half) return undefined;

  // Deset plynulých pumpovacích vln po okruhu, bez skoku výšky v místě uzavření křivky.
  const roller = PUMP_TRACK.rollerHeight * (0.5 - 0.5 * Math.cos(PUMP_TRACK.rollers * theta));
  const denom = Math.pow(PUMP_TRACK.rx ** 2 * sin ** 2 + PUMP_TRACK.rz ** 2 * cos ** 2, 1.5);
  const curvature = denom > 1e-9 ? PUMP_TRACK.rx * PUMP_TRACK.rz / denom : 0;
  const berm = clamp((curvature - 0.08) * 3.4, 0, 0.34);
  // Kladná křivost: vnější (pravá) hrana je výš, vnitřní zůstává nízká jako na bermě.
  return 0.055 + roller + berm * Math.max(0, -lateral / half);
}

/** Povrch U-rampy vůči terénu: ploché dno, kruhový přechod a krátká horní plošina. */
export function uRampHeight(x: number, z: number): number | undefined {
  const dx = Math.abs(x - U_RAMP.x), dz = Math.abs(z - U_RAMP.z);
  const end = U_RAMP.flatHalf + U_RAMP.transition + U_RAMP.deck;
  if (dx > end || dz > U_RAMP.halfWidth) return undefined;
  const u = Math.max(0, dx - U_RAMP.flatHalf);
  const rise = u <= U_RAMP.transition
    ? U_RAMP.transition - Math.sqrt(Math.max(0, U_RAMP.transition ** 2 - u ** 2))
    : U_RAMP.transition;
  return 0.06 + rise;
}

/** Povrch ve výřezu skateparku včetně dvou starších skate banků a BMX prvků. */
export function parkSurfaceHeight(x: number, z: number): number | undefined {
  const inBank = Math.abs(x) <= 2 && banks.some((b) => {
    const run = (z - b.z) * b.dir + 2;
    return run >= 0 && run <= 4;
  });
  let best = -Infinity;
  if (inBank) best = bankHeight(x, z);
  const pump = pumpTrackHeight(x, z);
  const ramp = uRampHeight(x, z);
  if (pump !== undefined) best = Math.max(best, pump);
  if (ramp !== undefined) best = Math.max(best, ramp);
  return Number.isFinite(best) ? best : undefined;
}

/** Jedno měřené kolo pumptracku; brány následují uzavřenou elipsu ve směru +z → −x → −z → +x. */
export function bmxLapRoute(
  originX: number,
  originZ: number,
  floorAt: (x: number, z: number) => number,
): SportRoute {
  if (!Number.isFinite(originX) || !Number.isFinite(originZ)) throw new RangeError('Neplatná poloha BMX okruhu');
  const gate = (a: readonly [number, number], b: readonly [number, number]) => {
    const ax = originX + a[0], az = originZ + a[1];
    const bx = originX + b[0], bz = originZ + b[1];
    const y = floorAt((ax + bx) / 2, (az + bz) / 2);
    return { a: { x: ax, z: az }, b: { x: bx, z: bz }, minY: y - 0.25, maxY: y + 2.2 };
  };
  const { x, z, rx, rz } = PUMP_TRACK;
  const span = 1.65;
  const start = gate([x + rx - span, z], [x + rx + span, z]);
  return {
    id: 'bmx-prazacka',
    discipline: 'bmx',
    maxStep: 2.5,
    gates: [
      start,
      gate([x, z + rz - span], [x, z + rz + span]),
      gate([x - rx + span, z], [x - rx - span, z]),
      gate([x, z - rz + span], [x, z - rz - span]),
      gate([x + rx - span, z], [x + rx + span, z]),
    ],
  };
}
