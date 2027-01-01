// Zaoblené lokty a kolena podrobné postavy (LOD0): válce končetin končí přesně v kloubu a mezeru v ohybu vyplní polokoule.
// Přesahující konce by se jinak v ohybu protlačily do špičatých cípů a místo kolena by byl hranol. Stejné klouby má hráč i chodci.
import * as THREE from 'three';
import { ARCHETYPES, BODIES, cutParts, proportions, type HairStyle, type Proportions } from './archetypes';
import { buildFigure, LEVEL } from './figure';
import { JOINT, JOINT_STRIDE, PART } from './rig';

const LIMBS = [
  [JOINT.L_UPPER_ARM, JOINT.L_FOREARM], [JOINT.R_UPPER_ARM, JOINT.R_FOREARM], [JOINT.L_THIGH, JOINT.L_SHIN], [JOINT.R_THIGH, JOINT.R_SHIN],
] as const;
interface Limb { /** kloub v klidové póze */ x: number; y: number; /** směr končetiny dolů */ ax: number; ay: number }
const limbOf = (p: Proportions, i: number): Limb => {
  const s = i % 2 ? -1 : 1;
  if (i > 1) return { x: s * p.hipX, y: p.kneeY, ax: 0, ay: -1 };
  const ax = s * Math.sin(p.armTilt), ay = -Math.cos(p.armTilt);
  return { x: s * p.shoulderX + ax * p.upperArm, y: p.shoulderY + ay * p.upperArm, ax, ay };
};
const jointOf = (code: number): number => { const c = Math.floor(code + 0.01); return c - Math.floor(c / JOINT_STRIDE) * JOINT_STRIDE; };

/** polokoule kloubu v soustavě končetiny: sedí na horním okraji předloktí nebo lýtka, má stejné hrany i poloměr */
function ball(p: Proportions, i: number, l: Limb): THREE.BufferGeometry {
  const arm = i < 2, r = arm ? p.armR * 0.9 : p.legR * 0.76;
  const profile = Array.from({ length: 3 }, (_, k) => new THREE.Vector2(r * Math.cos(k * Math.PI / 4), r * Math.sin(k * Math.PI / 4)));
  const g = new THREE.LatheGeometry(profile, 6), pos = g.attributes.position, index = g.index!, kept: number[] = [];
  // u vrcholu má každá výseč jeden trojúhelník nulový
  const pole = (v: number) => pos.getY(v) > r * 0.999;
  for (let k = 0; k < index.count; k += 3) {
    const t = [index.getX(k), index.getX(k + 1), index.getX(k + 2)];
    if (t.filter(pole).length < 2) kept.push(...t);
  }
  g.setIndex(kept);
  return g.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.atan2(l.ax, -l.ay)).setPosition(l.x, l.y, 0));
}

/**
 * Síť LOD0 z `buildFigure` se zaoblenými klouby (původní síť uvolní). Koleno pod dlouhým rouchem polokouli nepotřebuje.
 * Vynechá i spodek boty: leží přesně na širší podrážce, takže není vidět ani při zvednuté patě.
 */
function roundLimbs(g: THREE.BufferGeometry, p: Proportions): THREE.BufferGeometry {
  const pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig, open = LIMBS.map(() => true), codes = LIMBS.map(() => 0);
  const knee = new Uint8Array(pos.count), cut = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const joint = jointOf(rig.getX(i)), part = Math.round(rig.getY(i)), limb = LIMBS.findIndex(([a, b]) => a === joint || b === joint);
    if (limb < 0 || part === PART.SHOES || part === PART.SOLE) continue;
    const l = limbOf(p, limb), over = joint === LIMBS[limb][0], x = pos.getX(i), y = pos.getY(i), s = (x - l.x) * l.ax + (y - l.y) * l.ay;
    if (!over) codes[limb] = rig.getX(i);
    if (!over && s < 0 && limb > 1 && Math.abs(pos.getZ(i)) > p.legR * 1.5) open[limb] = false;
    if (over ? s > 0 : s < 0) {
      // spodek stehna má stejný poloměr jako začátek lýtka, jinak by na natažené noze byl vidět schod
      const k = limb > 1 && over ? 0.76 / 0.74 : 1;
      pos.setXYZ(i, l.x + (x - l.ax * s - l.x) * k, y - l.ay * s, pos.getZ(i) * k); cut[i] = 1;
    }
    if (limb > 1 && !over && s > 0.01 && s < p.height * 0.06) knee[i] = 1;
  }
  const index = g.index!, kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    // víčka zkrácených válců jsou uvnitř kloubu, hranatou čéšku nahradí polokoule
    if (t.some((v) => knee[v]) || t.every((v) => cut[v])) continue;
    if (Math.round(rig.getY(t[0])) === PART.SHOES && t.every((v) => Math.abs(pos.getY(v)) < 1e-4)) continue;
    kept.push(...t);
  }
  const balls = LIMBS.flatMap((_, i) => (open[i] ? [{ g: ball(p, i, limbOf(p, i)), code: codes[i], part: i < 2 ? PART.SLEEVE : PART.SHIN }] : []));
  const total = balls.reduce((n, b) => n + b.g.attributes.position.count, pos.count), P = new Float32Array(total * 3), N = new Float32Array(total * 3), R = new Float32Array(total * 3);
  P.set(pos.array as Float32Array); N.set(nor.array as Float32Array); R.set(rig.array as Float32Array);
  let at = pos.count;
  for (const b of balls) {
    const q = b.g.attributes.position, n = q.count;
    P.set(q.array as Float32Array, at * 3); N.set(b.g.attributes.normal.array as Float32Array, at * 3);
    for (let i = 0; i < n; i++) { R[(at + i) * 3] = b.code; R[(at + i) * 3 + 1] = b.part; }
    for (const v of b.g.index!.array) kept.push(v + at);
    at += n; b.g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N, 3)); out.setAttribute('aRig', new THREE.BufferAttribute(R, 3));
  out.setIndex(kept); out.computeBoundingBox();
  out.boundingSphere = g.boundingSphere?.clone() ?? null;
  if (!out.boundingSphere) out.computeBoundingSphere();
  g.dispose();
  return out;
}

/** dno trupu masky v kabátu nebo sukni není vidět; ostatním zůstává, protože na kole a vsedě je zdola vidět */
function dropFloor(g: THREE.BufferGeometry): void {
  const pos = g.attributes.position, rig = g.attributes.aRig, index = g.index!, kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)], y = t.map((v) => pos.getY(v)), flat = Math.max(...y) - Math.min(...y) < 1e-4;
    const down = flat && (pos.getZ(t[1]) - pos.getZ(t[0])) * (pos.getX(t[2]) - pos.getX(t[0])) - (pos.getX(t[1]) - pos.getX(t[0])) * (pos.getZ(t[2]) - pos.getZ(t[0])) < 0;
    if (!down || Math.round(rig.getY(t[0])) !== PART.BOTTOM) kept.push(...t);
  }
  g.setIndex(kept);
}

/** podrobná postava (LOD0) archetypu se zaoblenými klouby; `hair` přepíše účes těla, `trim` viz `buildFigure` */
export function roundFigure(arch: number, hair?: HairStyle, trim = true): THREE.BufferGeometry {
  const a = ARCHETYPES[arch], cut = cutParts(a.cut), g = roundLimbs(buildFigure(arch, LEVEL.LOD0, hair, false, true, trim), proportions(BODIES[a.body]));
  if (cut.tall && (cut.skirt || cut.coat)) dropFloor(g);
  return g;
}
