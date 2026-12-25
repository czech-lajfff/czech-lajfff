// Vodítko u psa: kroužek obojku se sesune ke straně, odkud vede ruka, a průvěs nikdy neprojde tělem.
import { leashSag } from './dogLogic';
import type { DogPose } from './dogPose';
import { DOG_BONES, type DogForm } from './dogRig';

interface P { x: number; y: number; z: number }
const CHEST = DOG_BONES.indexOf('chest'), PELVIS = DOG_BONES.indexOf('pelvis'), NECK = DOG_BONES.indexOf('neck');

/** Kroužek obojku v soustavě psa; `hand` = ruka v téže soustavě. Ruka za psem drží vodítko nahoře, ruka z boku na straně krku. */
export function leashRing(form: DogForm, pose: DogPose, hand: P, out: P): void {
  const { at, dir, r } = form.collar, turn = 1.35 * hand.x / Math.hypot(hand.x, 0.25), up = Math.cos(turn) * (r[1] + 0.012);
  pose.point(NECK, [Math.sin(turn) * (r[0] + 0.012), at[1] + dir[2] * up, at[2] - dir[1] * up], out);
}

/** Průvěs od ruky `a` ke kroužku `b` (soustava psa, y od země): délka vodítka, zem i hřbet pod ním. */
export function leashDip(form: DogForm, pose: DogPose, a: P, b: P): number {
  const { deep, wide, belly } = form.size, cy = pose.at[CHEST * 3 + 1], cz = pose.at[CHEST * 3 + 2], py = pose.at[PELVIS * 3 + 1], pz = pose.at[PELVIS * 3 + 2];
  const far = Math.hypot(b.x - a.x, b.z - a.z), full = leashSag(Math.hypot(far, b.y - a.y)), near = Math.max(0, Math.min(1, (0.8 - far) / 0.35));
  // těsně u nohou má člověk zbytek smotaný v ruce: oblouk neklesne pod obojek, jinak by šel psovi před nohy a pod břicho
  let sag = Math.min(full + (Math.min(full, Math.max(0, a.y - b.y) / 4) - full) * near, Math.max(0, (a.y + b.y) / 2 - 0.05));
  for (let i = 1; i < 20; i++) {
    const t = i / 20, x = Math.abs(a.x + (b.x - a.x) * t) / (wide + 0.015), z = a.z + (b.z - a.z) * t, u = Math.max(0, Math.min(1, (z - pz) / (cz - pz)));
    // vedle boku smí vodítko volně dolů, přechod je plynulý, aby při pohybu neposkočilo
    const beyond = Math.max(0, x - 1), ends = Math.max(0, z - cz - deep * 0.9, pz - belly - z) / 0.04;
    const top = py + (cy - py) * u + (belly + (deep - belly) * u + 0.012) * Math.sqrt(Math.max(0, 1 - x * x)) - (beyond * 4 + ends) * deep;
    sag = Math.min(sag, Math.max(0, a.y + (b.y - a.y) * t - top) / (4 * t * (1 - t)));
  }
  return sag;
}
