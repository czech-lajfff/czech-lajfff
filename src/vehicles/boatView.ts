// Pohled z očí na otevřených plavidlech (šlapadlo, kajak, raft, loďka): oči jsou tam, kde má postava hlavu při právě
// nastavené póze, takže se u záběru hýbou s trupem. Čistá logika, test tests/unit/boatView.test.ts.
import * as THREE from 'three';
import { BONE, type AvatarDims } from '../player/avatarPose';

/** plavidla, ve kterých klávesa V přepíná pohled z očí; na paddleboardu V mění klek a stoj */
const EYE_CRAFT = new Set(['paddle', 'kayak', 'rowboat']);
export const hasEyeView = (kind: string): boolean => EYE_CRAFT.has(kind);
/** veslař sedí zády ke směru plavby */
export const facing = (kind: string): number => (kind === 'rowboat' ? Math.PI : 0);

/** sklon pohledu, na který se oči samy srovnají: veslař vidí ruce na rukojetích vesel, ostatní palubu před sebou */
export const eyePitch = (kind: string): number => (kind === 'rowboat' ? 0.42 : 0.22);

/** oči nad krkem a před ním (podíl výšky postavy) */
const EYE_UP = 0.112, EYE_FORWARD = 0.05;
const turn = new THREE.Quaternion(), step = new THREE.Vector3();

/**
 * Oči v souřadnicích postavy. Kosti se skládají bez měřítka: v pohledu z očí je trup (nebo hlava) stažený do bodu
 * a světová poloha kosti hlavy by vyšla v pase.
 */
export function posedEye(bones: readonly THREE.Object3D[], d: Pick<AvatarDims, 'height'>, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0); turn.identity();
  for (const b of [BONE.PELVIS, BONE.SPINE, BONE.CHEST, BONE.HEAD]) {
    out.add(step.copy(bones[b].position).applyQuaternion(turn));
    turn.multiply(bones[b].quaternion);
  }
  return out.add(step.set(0, EYE_UP * d.height, EYE_FORWARD * d.height).applyQuaternion(turn));
}
