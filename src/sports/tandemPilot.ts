import * as THREE from 'three';
import { archetypeIndex, CUT } from '../people/archetypes';
import { generatePerson } from '../people/generator';
import { PART } from '../people/rig';
import { Avatar } from '../player/Avatar';
import { BONE } from '../player/avatarPose';
import { BodySurface, TORSO } from '../player/bodyStraps';

// Instruktor tandemu: jak vypadá a kde visí. Cestující je k němu připnutý zády, místo se počítá z povrchu obou těl.

type V3 = [number, number, number];
/** role v tandemu pro stavy `freefall` a `canopy` (`phase` v Avatar.animate) */
export const PASSENGER = 1, PILOT = 2;
/** fáze pózy se zvednutýma nohama `lift` 0–1 */
export const legsUp = (role: number, lift: number): number => role + 0.99 * lift;

export const PILOT_PALETTE = [0xbe8765, 0x231710, 0x155177, 0x25334a, 0x303030, 0x242526, 0x155177, 0x25334a, 0x30231d, 0x6d655b, 0, 0x111111];

/** Instruktor v bundě na zip a dlouhých kalhotách; podrobnou podobu si v Ultra načte sám. */
export function pilotAvatar(): Avatar {
  const wear = generatePerson(7, { temp: 20 }, 'adult', 'local', 'run').wear;
  return new Avatar({
    arch: archetypeIndex(0, CUT.JACKET), palette: PILOT_PALETTE,
    detail: wear && { wear: { ...wear, fabric: 'shell', topColor: PILOT_PALETTE[PART.TOP], closed: true, pattern: 'plain', tank: false, trousers: 'chino', shoes: 'sneaker', head: null, scarf: null, gloves: null, sunglasses: false, bag: null } },
  });
}

/** oděv a popruhy obou lidí mezi zády cestujícího a hrudí instruktora (m) */
const STRAPS = 0.014;
export interface TandemFit { /** počátek instruktora v soustavě cestujícího */ at: V3; /** čtyři spojky postrojů: od cestujícího k instruktorovi */ hooks: [V3, V3][] }

/** Kde instruktor visí: brada nad přilbou cestujícího, hruď a stehna těsně u jeho zad. */
export function tandemFit(passenger: Avatar, pilot: Avatar): TandemFit {
  const a = new BodySurface(passenger.root), b = new BodySurface(pilot.root), d = passenger.dims, e = pilot.dims, s = passenger.scale;
  const y = Math.min(0.34, Math.max(0.12, d.height * s + 0.03 - e.chinY));
  const front = new Set([...TORSO, BONE.L_THIGH, BONE.R_THIGH]);
  let near = 0;
  for (let k = 0; k <= 12; k++) for (const x of [-0.1, -0.05, 0, 0.05, 0.1]) {
    const at = d.hipY - 0.06 + (d.shoulderY - 0.05 - d.hipY + 0.06) * k / 12, back = a.hit([x, at, 0], [0, 0, -1], TORSO), belly = b.hit([x * s, at * s - y, 0], [0, 0, 1], front);
    if (back && belly) near = Math.max(near, back.t * s + belly.t);
  }
  const z = -near - STRAPS, hooks: [V3, V3][] = [];
  for (const side of [1, -1]) {
    // horní spojka od ramene, dolní od boku
    const x = side * 0.085, up = d.shoulderY * s + 0.03 - y, chest = b.hit([x, up, 0], [0, 0, 1], TORSO);
    if (chest) hooks.push([[x * s, (d.shoulderY + 0.02) * s, -0.04 * s], [x, up + y, z + chest.t + 0.01]]);
    const low = (d.hipY + 0.06) * s, flank = a.hit([0, d.hipY + 0.06, -0.03], [side, 0, 0], TORSO), hip = b.hit([side * 0.1, low + 0.07 - y, 0], [0, 0, 1], front);
    if (flank && hip) hooks.push([[side * (flank.t * s + 0.012), low, -0.03 * s], [side * 0.13, low + 0.07, z + hip.t + 0.006]]);
  }
  return { at: [0, y, z], hooks };
}

/** Spojky jako krátké popruhy: trojúhelníky a barvy bez indexu. */
export function hookParts(hooks: TandemFit['hooks']): { pos: number[]; col: number[] } {
  const pos: number[] = [], col: number[] = [], c = new THREE.Color(0x22272b), up = new THREE.Vector3(0, 1, 0);
  for (const [from, to] of hooks) {
    const p = new THREE.Vector3(...from), q = new THREE.Vector3(...to), far = p.distanceTo(q);
    const g = new THREE.BoxGeometry(0.03, far + 0.02, 0.008).toNonIndexed();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, q.clone().sub(p).normalize())).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
    const at = g.getAttribute('position');
    for (let i = 0; i < at.count; i++) { pos.push(at.getX(i), at.getY(i), at.getZ(i)); col.push(c.r, c.g, c.b); }
    g.dispose();
  }
  return { pos, col };
}
