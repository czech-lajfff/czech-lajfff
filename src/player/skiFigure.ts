// Postava na běžkách: lyže, hole a póza jednoho člověka. Nezná vstup ani stav simulace, takže stejně kreslí hráče i člověka ze společné procházky.
import * as THREE from 'three';
import type { Avatar } from './Avatar';
import { BONE } from './avatarPose';
import { makeSkiGeometry, makeSkiPoleGeometry, POLE_GRIP, skiEquipmentMaterials } from './skiModel';
import { skiCycle, skiPole, type SkiTechnique } from './skiMotion';

/** kde a jak člověk jede; `y` je výška boty (povrch + `SKI_LIFT`), `distance` ujetá dráha pro rytmus kroku */
export interface SkiState { x: number; y: number; z: number; yaw: number; speed: number; distance: number; technique: SkiTechnique }

const UP = new THREE.Vector3(0, 1, 0);
/** výška skluznice nad povrchem a plochy vázání nad skluznicí */
const SKI_GAP = 0.02, SKI_TOP = 0.03;
/** o kolik bota na lyži stojí nad povrchem (m) */
export const SKI_LIFT = SKI_GAP + SKI_TOP;
/** vázání před kotníkem, polovina lyže a natočení špiček k sobě v pluhu */
const TOE = 0.1, SKI_HALF = 0.85, PLOW_YAW = 0.23;
/** boty od osy těla do stran (m), jak rychle srovnají výšku se svou lyží (m/s) a nejvýš o kolik (m) */
const FOOT_SIDE = 0.1, FOOT_RATE = 1, FOOT_MAX = 0.12;
const POSE = { classic: 'skiClassic', double: 'skiDouble', downhill: 'skiDownhill', plow: 'skiPlow' } as const;

const skiYaw = (at: SkiState, side: number): number => at.yaw + (at.technique === 'plow' ? (side ? 1 : -1) * PLOW_YAW : 0);
/** tuhá lyže leží na sněhu středem nebo oběma konci; bota i lyže berou výšku odtud, jinak by bota na hraně cesty byla v lyži */
function skiRest(x: number, z: number, sin: number, cos: number, surfaceAt: (x: number, z: number) => number): { y: number; tilt: number } {
  const behind = surfaceAt(x - sin * SKI_HALF, z - cos * SKI_HALF), ahead = surfaceAt(x + sin * SKI_HALF, z + cos * SKI_HALF);
  return { y: Math.max(surfaceAt(x, z), (behind + ahead) / 2), tilt: Math.atan2(behind - ahead, SKI_HALF * 2) };
}

/** Geometrie a materiály jsou pro všechny postavy jedny a nikdy se neuvolní: odchod jednoho člověka je ostatním nesmí vzít. */
let gear: { ski: THREE.BufferGeometry; pole: THREE.BufferGeometry; materials: ReturnType<typeof skiEquipmentMaterials> } | null = null;

export class SkiFigure {
  private readonly skis: THREE.Mesh[] = [];
  private readonly poles: THREE.Mesh[] = [];
  private readonly poleTips = [new THREE.Vector3(), new THREE.Vector3()] as const;
  /** hroty levé a pravé hole pro otisky ve sněhu; `down` = zapíchnutý */
  readonly tips = [{ x: 0, z: 0, down: false }, { x: 0, z: 0, down: false }];
  private readonly poleTop = new THREE.Vector3();
  private readonly poleAxis = new THREE.Vector3();
  private readonly footAt = new THREE.Vector3();
  /** výška levé a pravé lyže proti středu těla */
  private readonly feet: [number, number] = [0, 0];

  /** `tag` odliší jména předmětů ve scéně, hráč je má bez něj */
  constructor(private readonly scene: THREE.Scene, private readonly avatar: Avatar, tag = '') {
    gear ??= { ski: makeSkiGeometry(), pole: makeSkiPoleGeometry(), materials: skiEquipmentMaterials() };
    for (const side of ['left', 'right']) {
      const ski = new THREE.Mesh(gear.ski, gear.materials.ski), pole = new THREE.Mesh(gear.pole, gear.materials.pole);
      ski.name = `cross-country-ski-${side}${tag}`;
      pole.name = `cross-country-pole-${side}${tag}`;
      ski.visible = pole.visible = false;
      this.skis.push(ski);
      this.poles.push(pole);
      scene.add(ski, pole);
    }
  }

  /** Postaví člověka na lyže a srovná s nimi ruce i nohy; `surfaceAt` je výška kresleného povrchu (`SkiGround`). */
  update(dt: number, at: SkiState, surfaceAt: (x: number, z: number) => number): void {
    this.plant(dt, at, surfaceAt);
    this.avatar.animate(dt, at.speed, POSE[at.technique], undefined, skiCycle(at.distance, at.technique));
    this.avatar.root.position.set(at.x, at.y, at.z);
    this.avatar.root.rotation.set(0, at.yaw, 0);
    this.place(at, surfaceAt);
  }

  hide(): void {
    this.feet.fill(0);
    for (const t of this.tips) t.down = false;
    for (const item of [...this.skis, ...this.poles]) item.visible = false;
  }

  dispose(): void { this.scene.remove(...this.skis, ...this.poles); }

  /** Hroty holí a lyže na sněhu; ruce i nohy se podle nich srovnají, proto se počítají před pózou. */
  private plant(dt: number, at: SkiState, surfaceAt: (x: number, z: number) => number): void {
    const sin = Math.sin(at.yaw), cos = Math.cos(at.yaw);
    const local = this.poleTips.map((tip, side): [number, number, number] => {
      const { ahead, lift } = skiPole(at.distance, at.technique, side), out = side ? -0.34 : 0.34;
      const x = at.x + sin * ahead + cos * out, z = at.z + cos * ahead - sin * out;
      tip.set(x, surfaceAt(x, z) + lift, z);
      Object.assign(this.tips[side], { x, z, down: lift === 0 });
      return [out, tip.y - at.y, ahead];
    });
    for (let side = 0; side < 2; side++) {
      const out = side ? -FOOT_SIDE : FOOT_SIDE;
      const yaw = skiYaw(at, side), y = skiRest(at.x + sin * TOE + cos * out, at.z + cos * TOE - sin * out, Math.sin(yaw), Math.cos(yaw), surfaceAt).y + SKI_LIFT - at.y;
      const to = Math.max(-FOOT_MAX, Math.min(FOOT_MAX, y)), step = dt * FOOT_RATE;
      this.feet[side] += Math.max(-step, Math.min(step, to - this.feet[side]));
    }
    this.avatar.setSkis([local[0], local[1]], this.feet);
  }

  private place(at: SkiState, surfaceAt: (x: number, z: number) => number): void {
    const avatar = this.avatar;
    avatar.root.updateMatrixWorld(true);
    const feet = [avatar.bones[BONE.L_FOOT], avatar.bones[BONE.R_FOOT]];
    for (let side = 0; side < 2; side++) {
      // Lyže klouže po sněhu pod botou; pata se při odrazu zvedá, lyže zůstává ležet.
      const ski = this.skis[side];
      feet[side].getWorldPosition(this.footAt);
      const yaw = skiYaw(at, side);
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const cx = this.footAt.x + sin * TOE, cz = this.footAt.z + cos * TOE;
      const { y, tilt } = skiRest(cx, cz, sin, cos, surfaceAt);
      ski.position.set(cx, y + SKI_GAP, cz);
      ski.rotation.set(tilt, yaw, 0, 'YXZ');
      ski.visible = true;

      // Madlo je kousek pod horním koncem hole a leží přesně v dlani.
      const tip = this.poleTips[side], pole = this.poles[side];
      this.poleAxis.subVectors(avatar.palmAt(side, this.poleTop), tip);
      const length = Math.max(0.55, this.poleAxis.length() / (0.5 + POLE_GRIP));
      this.poleAxis.normalize();
      pole.position.copy(tip).addScaledVector(this.poleAxis, length / 2);
      pole.quaternion.setFromUnitVectors(UP, this.poleAxis);
      pole.scale.set(1, length, 1);
      pole.visible = true;
    }
  }
}
