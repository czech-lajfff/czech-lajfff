// Parametry arkádového letového modelu (čistá logika): klapky, podvozek, vztlak, odpor, přiblížení.
// Rychlosti v m/s. Fyzika letadla zůstává jednoduchá (Vehicles.fly), tady jsou jen křivky a konstanty.

import * as THREE from 'three';

/** polohy klapek (index = stupeň) */
export const FLAP_LABELS = ['0°', '15°', '30°'];
export const MAX_FLAPS = FLAP_LABELS.length - 1;

/** pádová rychlost: pod ní křídlo nenese */
export function stallSpeed(flaps: number): number { return 20 - 3.5 * flaps; }

/** rychlost, při které vztlak právě unese letadlo (1 g) */
export function liftRefSpeed(flaps: number): number { return stallSpeed(flaps) + 8; }

/**
 * Vztlak jako násobek g: pod pádovou rychlostí 0, do referenční rychlosti lineárně k 1 g, nad ní jen mírně
 * roste (max. 1,3 g), aby šlo držet sestupovou rovinu bez „balónování“.
 */
export function liftFactor(speed: number, flaps: number): number {
  const vs = stallSpeed(flaps), vr = liftRefSpeed(flaps);
  if (speed <= vs) return 0;
  if (speed < vr) return (speed - vs) / (vr - vs);
  return 1 + Math.min(0.3, (speed - vr) * 0.015);
}

/** koeficient odporu (zrychlení = k · v²): klapky a vysunutý podvozek brzdí */
export function dragCoef(flaps: number, gearDown: boolean): number {
  return 0.006 + 0.0012 * flaps + (gearDown ? 0.0006 : 0);
}

/** doporučená rychlost na přiblížení (1,3 × pádová + rezerva) */
export function approachSpeed(flaps: number): number { return Math.round(stallSpeed(flaps) * 1.3 + 6); }

/** rychlost, od které lze na zemi zvednout příď */
export function rotateSpeed(flaps: number): number { return liftRefSpeed(flaps) - 4; }

/** brzdy kol: zpomalení v m/s² */
export const WHEEL_BRAKE = 5;

const turn = new THREE.Quaternion(), step = new THREE.Euler(), leftWing = new THREE.Vector3(), worldUp = new THREE.Vector3(0, 1, 0);

/**
 * Natočení letadla ve vzduchu za krok dt (mění quat). Příď míří do +Z a nahoru je +Y, takže +X je levé křídlo.
 * pitchIn > 0 = nos nahoru, rollIn > 0 (D) = pravé křídlo dolů a zatáčka vpravo, yawIn > 0 (Q) = směrovka vlevo;
 * ctrl = účinnost kormidel, stall = klesání nosu při přetažení (rad/s).
 */
export function airAttitude(quat: THREE.Quaternion, pitchIn: number, rollIn: number, yawIn: number, ctrl: number, stall: number, dt: number): void {
  // kladná rotace kolem X sklání nos dolů, kolem Z zvedá levé křídlo
  quat.multiply(turn.setFromEuler(step.set((-pitchIn * 0.6 * ctrl + stall) * dt, yawIn * 0.4 * ctrl * dt, rollIn * 1.6 * ctrl * dt, 'XYZ')));
  // zatáčení náklonem: zvednuté levé křídlo = zatáčka vpravo, tedy záporná rotace kolem svislé osy
  const bank = leftWing.set(1, 0, 0).applyQuaternion(quat).y;
  quat.premultiply(turn.setFromAxisAngle(worldUp, -bank * 0.8 * dt * ctrl));
}
