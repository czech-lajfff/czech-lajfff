import { Vector4 } from 'three';
import type { CarSpec, EmergencyKind } from './carSpecs';

export type ServiceKind = EmergencyKind | 'responseVan';
export function isServiceKind(k: string | null): k is ServiceKind {
  return k === 'ambulance' || k === 'fire' || k === 'police' || k === 'responseVan';
}

/** Dvojzáblesk střídavě vlevo (+x, bit 1) a vpravo (bit 2), stejný rytmus jako vozy v provozu; čas od zapnutí. */
export function beaconSides(seconds: number): number {
  const on = (shift: number) => { const p = (seconds * 1.25 + shift) % 1; return p < 0.16 || (p > 0.24 && p < 0.4); };
  return (on(0) ? 1 : 0) + (on(0.5) ? 2 : 0);
}

/** Světová poloha rampy a jas; používá ji karoserie i noční povrch ulice. */
export const playerBeacon = { value: new Vector4(0, 0, 0, 0) };

/** Maximum nearby traffic beacons sampled by surface shaders in addition to the player's vehicle. */
export const MAX_TRAFFIC_BEACONS = 3;
export const BEACON_SPILL_RADIUS = 12;
export const trafficBeacons = Array.from({ length: MAX_TRAFFIC_BEACONS }, () => new Vector4(0, 0, 0, 0));
export const incidentBeaconUniforms = {
  uIncidentBeacons: { value: [playerBeacon.value, ...trafficBeacons] },
};

/** Vzdálenost (m), ve které světlo majáku klesne na polovinu. */
export const BEACON_SPILL_HALF = 3;
/** Pokles světla majáku na povrchu, stejný jako v shaderu lampLight.ts (metry): s druhou mocninou, u okraje dosahu plynule k nule. */
export function beaconSpill(distance: number, radius = BEACON_SPILL_RADIUS): number {
  if (!Number.isFinite(distance) || !Number.isFinite(radius) || distance < 0 || radius <= 0 || distance >= radius) return 0;
  const edge = 1 - (distance * distance) / (radius * radius);
  return (edge * edge) / (1 + (distance * distance) / (BEACON_SPILL_HALF * BEACON_SPILL_HALF));
}

/** Clear moving traffic emitters before the next visibility-capped render pass. */
export function clearTrafficBeacons(): void {
  for (const beacon of trafficBeacons) beacon.set(0, 0, 0, 0);
}

/** Výška rampy: podrobná sanitka Ultra ji má na střeše kabiny, ne na hraně skříně. */
export const beaconY = (spec: Pick<CarSpec, 'body' | 'beacon'>, ultra: boolean): number =>
  ultra && spec.body === 'ambulance' ? 2.37 : spec.beacon!.y;

/** Místo zadního majáku [x, y] na zádi skříně; jen vozy, kterým skříň zakrývá rampu nad kabinou. */
export function rearBeacon(spec: Pick<CarSpec, 'body' | 'width' | 'shape'>): [number, number] | null {
  return spec.body === 'ambulance' || spec.body === 'fire' ? [spec.width / 2 - 0.3, spec.shape.roof - 0.14] : null;
}
