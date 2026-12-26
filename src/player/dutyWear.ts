// Služební oděv lidí v misích: záchranář, hasič (i s dýchacím přístrojem), policista a zdravotník na příjmu. Vlastní obecné vzory
// bez znaků, nápisů a barev skutečných organizací. Jednoduchá postava má pruhy, přilbu a přístroj v téže síti (bez draw
// callu navíc), v Ultra je nese podrobný oděv (`UltraGear`).
import * as THREE from 'three';
import { ARCHETYPES, BODIES, CUT, archetypeIndex, proportions, type Cut } from '../people/archetypes';
import { torsoRing, tube } from '../people/figure';
import { PART } from '../people/rig';
import type { UltraGear } from '../people/ultra/ultraGearLook';
import type { Avatar, AvatarOpts } from './Avatar';
import { BONE } from './avatarPose';

/** výchozí vzhled hráče: muž, dlouhý rukáv, kalhoty */
export const DEFAULT_PALETTE: readonly number[] = [0xe0b896, 0x2b1d14, 0xc0392b, 0x27313d, 0x1a1a1a, 0x3a3a3e, 0xc0392b, 0x27313d, 0x30231d, 0x6d655b, 0, 0x0c0c0c];

export const DUTIES = ['ems', 'municipal', 'firefighter', 'firefighter-ba', 'nurse', 'police'] as const;
export type Duty = (typeof DUTIES)[number];

interface Wear { cut: Cut; short?: boolean; top: number; bottom: number; shoes: number; accent: number; gloves?: number; band?: number; ultra: UltraGear }
const FIRE: Wear = {
  cut: CUT.JACKET, top: 0x2b2f3a, bottom: 0x2b2f3a, shoes: 0x141517, accent: 0xd8d49a, gloves: 0x3a342c, band: 0xd9d27a,
  ultra: { head: 'fire', headColor: '#d8d49a', hivis: 'fire', uniform: true, workGloves: '#3a342c' },
};
export const DUTY_WEAR: Readonly<Record<Duty, Wear>> = {
  ems: { cut: CUT.JACKET, top: 0xd7df37, bottom: 0x273b4b, shoes: 0x17191d, accent: 0x263e50, band: 0xc9ced2, ultra: { hivis: 'full', uniform: true } },
  municipal: { cut: CUT.JACKET, top: 0xe8661a, bottom: 0x273b4b, shoes: 0x17191d, accent: 0x263e50, band: 0xc9ced2, ultra: { hivis: 'full', uniform: true } },
  firefighter: FIRE,
  'firefighter-ba': { ...FIRE, ultra: { ...FIRE.ultra, breathing: true } },
  police: { cut: CUT.JACKET, top: 0x203754, bottom: 0x17283d, shoes: 0x111820, accent: 0x16222f, ultra: { head: 'service', uniform: true, duty: 'police' } },
  nurse: { cut: CUT.CASUAL, short: true, top: 0x6fa3a8, bottom: 0x6fa3a8, shoes: 0xe6e6e6, accent: 0x6fa3a8, ultra: { uniform: true } },
};

/** Směna může skončit i ztrátou vozu nebo neúspěšnou obnovou. Oděv jiné služby nepřepisujeme. */
export function syncMunicipalWear(avatar: Pick<Avatar, 'duty' | 'setDuty'>, active: boolean): void {
  if (active && avatar.duty === null) avatar.setDuty('municipal');
  else if (!active && avatar.duty === 'municipal') avatar.setDuty(null);
}

/** archetyp téhož těla ve střihu služebního oděvu; tělo bez toho střihu si nechá svůj */
export function dutyArch(arch: number, duty: Duty): number {
  const to = archetypeIndex(ARCHETYPES[arch].body, DUTY_WEAR[duty].cut);
  return to < 0 ? arch : to;
}

/** paleta člověka ve služebním oděvu: kůže, vlasy a oči zůstávají */
export function dutyPalette(palette: readonly number[], duty: Duty): number[] {
  const w = DUTY_WEAR[duty], out = palette.slice();
  out[PART.TOP] = w.top; out[PART.SLEEVE] = w.short ? out[PART.SKIN] : w.top;
  out[PART.BOTTOM] = out[PART.SHIN] = w.bottom;
  out[PART.SHOES] = w.shoes; out[PART.SOLE] = 0x101112; out[PART.ACCENT] = w.accent;
  out[PART.DETAIL] = w.gloves ?? 0x2a2f33; out[PART.SPARE] = w.band ?? 0;
  return out;
}

/** dlouhé vlasy jsou ve službě svázané: pod přilbou do drdolu, jinak do culíku */
export function tiedHair(own: AvatarOpts, helmet = false): AvatarOpts['hairStyle'] {
  const hair = own.hairStyle ?? BODIES[ARCHETYPES[own.arch ?? archetypeIndex(0, CUT.CASUAL)].body].hair;
  if (hair !== 'long' && hair !== 'ponytail') return own.hairStyle;
  return helmet ? 'bun' : 'ponytail';
}

/** vzhled ve službě: tělo, výška, kůže a barva vlasů člověka zůstávají, vyznačení hodnosti jen u záchranáře */
export function dutyOpts(own: AvatarOpts, duty: Duty): AvatarOpts {
  return {
    arch: dutyArch(own.arch ?? archetypeIndex(0, CUT.CASUAL), duty), hairStyle: tiedHair(own, !!DUTY_WEAR[duty].ultra.head), scale: own.scale, skin: own.skin, hair: own.hair,
    palette: dutyPalette(own.palette ?? DEFAULT_PALETTE, duty),
    // tvář a brýle zůstávají, vlastní oblečení nahrazuje služební
    detail: own.detail && { face: own.detail.face, eyes: own.detail.eyes },
    ...(duty === 'ems' && { careerBadge: own.careerBadge, careerUniform: own.careerUniform }),
  };
}

export interface KitPart { geometry: THREE.BufferGeometry; part: number; bone: number }

/** díly jednoduché postavy navíc (souřadnice postavy v klidu); každý drží jednu kost */
export function dutyKit(arch: number, duty: Duty): KitPart[] {
  const w = DUTY_WEAR[duty], p = proportions(BODIES[ARCHETYPES[arch].body]), H = p.height, out: KitPart[] = [];
  const add = (geometry: THREE.BufferGeometry, part: number, bone: number, m?: THREE.Matrix4) => { if (m) geometry.applyMatrix4(m); out.push({ geometry, part, bone }); };
  if (w.band !== undefined) {
    const h = H * 0.013;
    for (const [y, bone] of [[p.chestY - H * 0.015, BONE.CHEST], [p.beltY + H * 0.055, BONE.SPINE]] as const) {
      const lo = torsoRing(p, y - h), hi = torsoRing(p, y + h);
      add(tube([[y - h, lo[1] * 1.045, lo[2] * 1.06, lo[3]], [y + h, hi[1] * 1.045, hi[2] * 1.06, hi[3]]], 10), PART.SPARE, bone);
    }
    for (const s of [1, -1]) {
      const arm = new THREE.Matrix4().compose(new THREE.Vector3(s * p.shoulderX, p.shoulderY, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, s * p.armTilt)), new THREE.Vector3(1, 1, 1));
      add(new THREE.CylinderGeometry(p.armR * 0.9, p.armR * 0.86, h * 2, 7, 1, true).translate(0, -p.upperArm - p.forearm * 0.55, 0), PART.SPARE, s > 0 ? BONE.L_FOREARM : BONE.R_FOREARM, arm);
      const low = p.kneeY - p.ankleY;
      for (const k of w.ultra.hivis === 'full' ? [0.45] : [0.4, 0.62]) add(new THREE.CylinderGeometry(p.legR * 0.8, p.legR * 0.77, h * 2, 8, 1, true).translate(s * p.hipX, p.kneeY - low * k, 0), PART.SPARE, s > 0 ? BONE.L_SHIN : BONE.R_SHIN);
    }
  }
  if (w.ultra.head === 'fire') {
    const r = p.headR, at = (y: number, z = 0) => new THREE.Matrix4().makeTranslation(0, p.headY + y, p.headZ + z);
    add(new THREE.SphereGeometry(r * 1.3, 12, 5, 0, Math.PI * 2, 0, Math.PI * 0.5), PART.ACCENT, BONE.HEAD, at(r * 0.32));
    // krempa, vzadu delší, a zvednutý štít
    add(tube([[p.headY + r * 0.26, r * 1.46, r * 1.56, p.headZ - r * 0.08], [p.headY + r * 0.36, r * 1.3, r * 1.3, p.headZ]], 12), PART.ACCENT, BONE.HEAD);
    add(new THREE.CylinderGeometry(r * 1.36, r * 1.36, r * 0.34, 8, 1, true, -0.95, 1.9), PART.FACE, BONE.HEAD, at(r * 0.62));
    add(new THREE.CylinderGeometry(r * 1.08, r * 1.2, r * 0.95, 8, 1, true, 1.7, Math.PI * 2 - 3.4), PART.TOP, BONE.HEAD, at(-r * 0.2, -r * 0.08));
  }
  if (w.ultra.breathing) {
    const r = p.headR, back = torsoRing(p, p.chestY);
    add(new THREE.CapsuleGeometry(H * 0.042, H * 0.17, 3, 8), PART.ACCENT, BONE.CHEST, new THREE.Matrix4().makeTranslation(0, p.chestY - H * 0.01, back[3] - back[2] - H * 0.05));
    add(new THREE.SphereGeometry(r * 0.82, 8, 6), PART.FACE, BONE.HEAD, new THREE.Matrix4().makeTranslation(0, p.headY - r * 0.08, p.headZ + r * 0.3));
    add(new THREE.CylinderGeometry(r * 0.24, r * 0.28, r * 0.3, 7), PART.DETAIL, BONE.HEAD, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, p.headY - r * 0.42, p.headZ + r * 1.02));
  }
  return out;
}
