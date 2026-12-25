// Pohled z místa řidiče tramvaje: oči nad sedadlem v kabině prvního článku a displej na pultu. V Ultra platí poloha
// článku, který se právě kreslí, jinak uzel vozu s jednoduchým vnitřkem (rideCabin.ts). Test tests/unit/driverView.test.ts.
import * as THREE from 'three';
import type { RideRig } from '../player/avatarPose';
import { leverHands } from '../player/crewPose';
import { DISPLAY, facing, HAND_REST, LEVER, TRAM_EYE } from '../vehicles/ultra/tramDesk';
import type { UltraCabin } from './CabinPeople';
import { rideGeometry, rideSpec } from './rideCabin';

export const DRIVEN_TRAM = 'articulated';
/** mírný sklon pohledu na trať a pult */
export const DRIVER_PITCH = 0.1;

/** čelo a podlaha jednoduchého vozu: [y, z], ke kterým se vztahují míry pultu */
export function plainFront(): readonly [number, number] {
  const s = rideSpec(DRIVEN_TRAM);
  return [s.floor, s.sections[0].z1 + 0.75];
}

const tmp = new THREE.Matrix4(), ahead = new THREE.Vector3();
/** soustava kabiny: počátek na podlaze pod čelem vozu, +z dopředu */
export function cabFrame(node: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
  const front = (node.userData.ultraCabin as UltraCabin | undefined)?.front;
  if (front) return out.multiplyMatrices(front.matrix, tmp.makeTranslation(0, front.floor, front.half));
  const [y, z] = plainFront();
  node.updateMatrixWorld();
  return out.multiplyMatrices(node.matrixWorld, tmp.makeTranslation(0, y, z));
}

export interface DriverEye { pos: THREE.Vector3; heading: number; /** sklon pohledu podle stoupání trati */ pitch: number }
export function driverEye(frame: THREE.Matrix4, out: DriverEye): DriverEye {
  out.pos.set(...TRAM_EYE).applyMatrix4(frame);
  ahead.setFromMatrixColumn(frame, 2);
  out.heading = Math.atan2(ahead.x, ahead.z);
  out.pitch = DRIVER_PITCH - Math.asin(THREE.MathUtils.clamp(ahead.y, -1, 1));
  return out;
}

/** kořen sedící postavy hráče: oči při poloze páky uprostřed vyjdou do `TRAM_EYE` */
export const DRIVER_ROOT = [0, TRAM_EYE[1] - 0.894, TRAM_EYE[2] - 0.066] as const;
const seat = (p: readonly [number, number, number]): [number, number, number] => [p[0] - DRIVER_ROOT[0], p[1] - DRIVER_ROOT[1], p[2] - DRIVER_ROOT[2]];
const lever = { at: seat(LEVER.at), reach: LEVER.reach + 0.008 }, rest = seat(HAND_REST);
/** póza řidiče: levá ruka na páce, pravá leží u tlačítek, nohy na podlaze; `pull` = poloha páky −1 (brzda) až 1 (jízda) */
export const deskRig = (pull: number): RideRig => ({
  crank: null, crankR: 0, grip: null, recline: 0.04, footwell: [-DRIVER_ROOT[1], 0.42], hands: leverHands({ ...lever, tilt: pull * LEVER.swing }, rest),
});

const plane = facing(DISPLAY.at, DISPLAY.tilt, DISPLAY.turn).multiply(tmp.makeTranslation(0, 0, 0.002)).scale(new THREE.Vector3(...DISPLAY.size, 1)).clone();
/** plocha displeje na pultu; jednoduchý vůz má pult níž a bez podstavce */
export const displayMatrix = (frame: THREE.Matrix4, out: THREE.Matrix4, plain = false): THREE.Matrix4 =>
  out.multiplyMatrices(tmp.makeTranslation(0, plain ? -0.14 : 0, 0).premultiply(frame), plane);

let inside: THREE.BufferGeometry | null = null;
/** vůz s vnitřkem pro pohled řidiče mimo Ultra; postaví se až při prvním pohledu z kabiny */
export const drivenInside = (): THREE.BufferGeometry => inside ??= rideGeometry(DRIVEN_TRAM);
