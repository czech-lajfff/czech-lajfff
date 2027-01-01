// Kostra a sdílená geometrie postavy hráče a NPC (C3a #67): geometrie archetypu C1a v nejvyšší kvalitě (LOD0)
// s vahami 14 kostí, sdílená mezi instancemi stejného archetypu (počítání referencí), a materiál s paletou
// 12 barev v uniformu (jeden program pro všechny postavy, barvy instance bez vlastní geometrie).
import { applyLampLight } from '../world/lampLight';
import { smoothstep } from '../core/util';
import * as THREE from 'three';
import { BODIES, ARCHETYPES, proportions, type HairStyle } from '../people/archetypes';
import { roundFigure } from '../people/limbJoints';
import { JOINT, JOINT_STRIDE, PALETTE_SIZE, PART, LIPS, LIP_TINT } from '../people/rig';
import { handGeometry } from './simpleHand';
import { dutyKit, DUTY_WEAR, type Duty } from './dutyWear';
import { BONE, BONE_COUNT, BONE_PARENT, avatarDims, type AvatarDims } from './avatarPose';

/** rozměry kostry těla (index do BODIES) */
export function bodyDims(body: number): AvatarDims {
  return avatarDims(proportions(BODIES[body]));
}

/** klidové polohy kloubů (souřadnice postavy) po kostech */
export function restJoints(d: AvatarDims): [number, number, number][] {
  const elbowX = d.shoulderX + d.upperArm * Math.sin(d.armTilt);
  const elbowY = d.shoulderY - d.upperArm * Math.cos(d.armTilt);
  const j: [number, number, number][] = new Array(BONE_COUNT);
  j[BONE.PELVIS] = [0, d.hipY, 0];
  j[BONE.SPINE] = [0, d.beltY, 0];
  j[BONE.CHEST] = [0, d.chestY, 0];
  j[BONE.HEAD] = [0, d.neckY, 0];
  for (const side of [0, 1]) {
    const s = side ? -1 : 1;
    j[side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM] = [s * d.shoulderX, d.shoulderY, 0];
    j[side ? BONE.R_FOREARM : BONE.L_FOREARM] = [s * elbowX, elbowY, 0];
    j[side ? BONE.R_THIGH : BONE.L_THIGH] = [s * d.hipX, d.hipY, 0];
    j[side ? BONE.R_SHIN : BONE.L_SHIN] = [s * d.hipX, d.kneeY, 0];
    j[side ? BONE.R_FOOT : BONE.L_FOOT] = [s * d.hipX, d.ankleY, 0];
  }
  return j;
}

/** kosti v klidové póze (pozice vůči rodiči); vrací pole v pořadí BONE, kořen (pánev) je první */
export function makeBones(d: AvatarDims): THREE.Bone[] {
  const joints = restJoints(d);
  const bones = joints.map(() => new THREE.Bone());
  bones.forEach((b, i) => {
    const p = BONE_PARENT[i], j = joints[i];
    if (p < 0) b.position.set(j[0], j[1], j[2]);
    else { const q = joints[p]; b.position.set(j[0] - q[0], j[1] - q[1], j[2] - q[2]); bones[p].add(b); }
  });
  // stehna: natočení kolem svislé osy navenek (proti natočení pánve při chůzi), viz avatarPose.ts
  bones[BONE.L_THIGH].rotation.order = bones[BONE.R_THIGH].rotation.order = 'YXZ';
  return bones;
}

/**
 * Váhy vrcholu: nejvýš dvě kosti. Končetiny podle kloubu C1a; loket a koleno s plynulým přechodem v pásmu kolem
 * kloubu (jinak by se v ohybu rozevřely konce válců), bota na kost chodidla. Pevné díly podle výšky: pánev, páteř,
 * hrudník (s přechody), krk mezi hrudníkem a hlavou, vlasy vždy s hlavou.
 */
export function vertexWeights(d: AvatarDims, joint: number, part: number, y: number): [number, number, number] {
  const H = d.height;
  const lim = (upper: number, lower: number, pivotY: number, band: number): [number, number, number] => {
    const w = smoothstep(pivotY + band, pivotY - band, y);
    return w >= 1 ? [lower, upper, 0] : [upper, lower, w];
  };
  switch (joint) {
    case JOINT.L_UPPER_ARM: case JOINT.L_FOREARM:
    case JOINT.R_UPPER_ARM: case JOINT.R_FOREARM: {
      const L = joint === JOINT.L_UPPER_ARM || joint === JOINT.L_FOREARM;
      const elbowY = d.shoulderY - d.upperArm * Math.cos(d.armTilt);
      return lim(L ? BONE.L_UPPER_ARM : BONE.R_UPPER_ARM, L ? BONE.L_FOREARM : BONE.R_FOREARM, elbowY, H * 0.018);
    }
    case JOINT.L_THIGH: case JOINT.L_SHIN: case JOINT.R_THIGH: case JOINT.R_SHIN: {
      const L = joint === JOINT.L_THIGH || joint === JOINT.L_SHIN;
      if (part === PART.SHOES || part === PART.SOLE) return [L ? BONE.L_FOOT : BONE.R_FOOT, 0, 0];
      return lim(L ? BONE.L_THIGH : BONE.R_THIGH, L ? BONE.L_SHIN : BONE.R_SHIN, d.kneeY, H * 0.022);
    }
  }
  if (part === PART.HAIR) return [BONE.HEAD, 0, 0];
  if (y >= d.neckY) {
    // límec, šála a horní prstenec trupu zůstávají s hrudníkem, krk se ohýbá
    if (part !== PART.SKIN && y < d.chinY) return [BONE.CHEST, 0, 0];
    const w = smoothstep(d.neckY + H * 0.005, d.chinY, y);
    return [BONE.CHEST, BONE.HEAD, w];
  }
  if (y >= d.waistY) return [BONE.SPINE, BONE.CHEST, smoothstep(d.waistY, d.chestY, y)];
  return [BONE.PELVIS, BONE.SPINE, smoothstep(d.beltY - H * 0.03, d.beltY + H * 0.02, y)];
}

/** kost článku paže a nohy podle kloubu sítě chodců */
const LIMB_BONE: Partial<Record<number, number>> = {
  [JOINT.L_UPPER_ARM]: BONE.L_UPPER_ARM, [JOINT.L_FOREARM]: BONE.L_FOREARM, [JOINT.R_UPPER_ARM]: BONE.R_UPPER_ARM, [JOINT.R_FOREARM]: BONE.R_FOREARM,
  [JOINT.L_THIGH]: BONE.L_THIGH, [JOINT.L_SHIN]: BONE.L_SHIN, [JOINT.R_THIGH]: BONE.R_THIGH, [JOINT.R_SHIN]: BONE.R_SHIN,
};

/** geometrie archetypu LOD0 s vahami kostí a dílem palety (`aPart`); sdílená, neuvolňovat přes úklid scény */
function buildAvatarGeometry(arch: number, hair: HairStyle, duty: Duty | undefined, hands: boolean): THREE.BufferGeometry {
  const a = ARCHETYPES[arch];
  const d = bodyDims(a.body);
  const g = roundFigure(arch, hair, false);
  const pos = g.attributes.position, rig = g.attributes.aRig;
  const n = pos.count;
  const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4), part = new Float32Array(n), lips = new Float32Array(n), hand = new Uint8Array(n), gloves = duty && DUTY_WEAR[duty].gloves !== undefined;
  for (let i = 0; i < n; i++) {
    const code = Math.round(rig.getX(i));
    const joint = code - Math.floor(code / JOINT_STRIDE) * JOINT_STRIDE;
    const p = Math.round(rig.getY(i));
    // končetiny se dělí přesně v kloubu, každý článek drží jen svou kost
    const limb = LIMB_BONE[joint], [b0, b1, w] = limb !== undefined && p !== PART.SHOES && p !== PART.SOLE ? [limb, 0, 0] : vertexWeights(d, joint, p, pos.getY(i));
    si[i * 4] = b0; si[i * 4 + 1] = b1;
    sw[i * 4] = 1 - w; sw[i * 4 + 1] = w;
    // rukavice jsou ruka v barvě drobností
    hand[i] = p === PART.SKIN && (joint === JOINT.L_FOREARM || joint === JOINT.R_FOREARM) ? 1 : 0;
    part[i] = gloves && hand[i] ? PART.DETAIL : p;
    // `aPart` je celé číslo (indexuje palety i jinde), rty nesou vlastní příznak
    lips[i] = rig.getY(i) === LIPS ? 1 : 0;
  }
  // ruku chodce nahradí ruka s klouby prstů
  if (hands) g.setIndex(Array.from(g.index!.array).filter((_, i, all) => !hand[all[i - (i % 3)]]));
  g.deleteAttribute('aRig');
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setAttribute('aLips', new THREE.Float32BufferAttribute(lips, 1));
  const add: Piece[] = duty ? dutyKit(arch, duty) : [];
  if (hands) for (const side of [0, 1] as const) add.push({ geometry: handGeometry(proportions(BODIES[a.body]), side), part: gloves ? PART.DETAIL : PART.SKIN });
  const out = add.length ? withPieces(g, add) : g;
  out.userData.shared = true;
  return out;
}

/** díl přidaný k síti; bez `bone` má vlastní váhy kostí */
interface Piece { geometry: THREE.BufferGeometry; part: number; bone?: number }

/** síť postavy s díly služebního oděvu a rukama v jedné geometrii */
function withPieces(g: THREE.BufferGeometry, kit: readonly Piece[]): THREE.BufferGeometry {
  const n = g.attributes.position.count, total = kit.reduce((c, k) => c + k.geometry.attributes.position.count, n), out = new THREE.BufferGeometry();
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), bone = new Uint8Array(total * 4), weight = new Float32Array(total * 4), part = new Float32Array(total), lips = new Float32Array(total), index = Array.from(g.index!.array);
  for (const [to, k] of [[pos, 'position'], [nor, 'normal'], [bone, 'skinIndex'], [weight, 'skinWeight'], [part, 'aPart'], [lips, 'aLips']] as const) to.set(g.attributes[k].array as Float32Array);
  let at = n;
  for (const k of kit) {
    const q = k.geometry, c = q.attributes.position.count;
    pos.set(q.attributes.position.array as Float32Array, at * 3); nor.set(q.attributes.normal.array as Float32Array, at * 3);
    if (k.bone === undefined) { bone.set(q.attributes.skinIndex.array as Uint8Array, at * 4); weight.set(q.attributes.skinWeight.array as Float32Array, at * 4); }
    for (let i = 0; i < c; i++) { if (k.bone !== undefined) { bone[(at + i) * 4] = k.bone; weight[(at + i) * 4] = 1; } part[at + i] = k.part; }
    for (const i of q.index!.array) index.push(i + at);
    at += c; q.dispose();
  }
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(bone, 4)); out.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4)); out.setAttribute('aPart', new THREE.BufferAttribute(part, 1)); out.setAttribute('aLips', new THREE.BufferAttribute(lips, 1));
  out.setIndex(index); out.computeBoundingBox(); out.computeBoundingSphere();
  g.dispose();
  return out;
}

const cache = new Map<string, { geo: THREE.BufferGeometry; refs: number }>();
/** klíč keše: archetyp a účes (bez účesu = účes těla) */
const cacheKey = (arch: number, hair?: HairStyle, duty?: Duty, hands = true) => `${hands ? '' : 'r'}${arch}:${hair ?? BODIES[ARCHETYPES[arch].body].hair}${duty ? `:${duty}` : ''}`;

/**
 * Sdílená geometrie archetypu (počítá reference; uvolní ji poslední `releaseAvatarGeometry` se stejnými argumenty).
 * `hair` přepíše účes těla (vzhled hráče). S `hands` patří ruce kostem z `simpleHand.ts` za základními čtrnácti; bez nich je
 * drží předloktí a stačí základní kostra.
 */
export function acquireAvatarGeometry(arch: number, hair?: HairStyle, duty?: Duty, hands = true): THREE.BufferGeometry {
  const k = cacheKey(arch, hair, duty, hands);
  let e = cache.get(k);
  if (!e) { e = { geo: buildAvatarGeometry(arch, hair ?? BODIES[ARCHETYPES[arch].body].hair, duty, hands), refs: 0 }; cache.set(k, e); }
  e.refs++;
  return e.geo;
}

export function releaseAvatarGeometry(arch: number, hair?: HairStyle, duty?: Duty, hands = true): void {
  const k = cacheKey(arch, hair, duty, hands);
  const e = cache.get(k);
  if (!e || --e.refs > 0) return;
  e.geo.dispose();
  cache.delete(k);
}

/** počet archetypů v keši (testy) */
export function avatarGeometryCount(): number { return cache.size; }

/**
 * Materiál postavy: barva vrcholu = paleta[aPart] z uniformu instance. Všechny postavy sdílí jeden program
 * (stejný klíč), každá má vlastní materiál jen kvůli uniformu palety.
 */
export function avatarMaterial(palette: THREE.Color[]): THREE.MeshStandardMaterial {
  if (palette.length !== PALETTE_SIZE) throw new Error(`paleta postavy má ${PALETTE_SIZE} barev`);
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const uPal = { value: palette };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uAvatarPal = uPal;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aPart;\nattribute float aLips;\nuniform vec3 uAvatarPal[${PALETTE_SIZE}];\nvarying vec3 vAvatarCol;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  vAvatarCol = aLips > 0.5 ? uAvatarPal[${PART.SKIN}] * vec3(${LIP_TINT.join(', ')}) : uAvatarPal[int(aPart + 0.5)];`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAvatarCol;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vAvatarCol;');
  };
  m.customProgramCacheKey = () => 'avatar-palette';
  applyLampLight(m, 'object');
  return m;
}
