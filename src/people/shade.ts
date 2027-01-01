// Zastínění pod bradou, v podpaží a u kolen na nízké až vysoké (#1778). V Ultra se do programu postav vůbec nepřeloží:
// Ultra má stejný shader jako bez něj a vlastní stíny. Úroveň sem hlásí `Game.applySettings`.
import { JOINT, PART } from './rig';

let on = true;
const listeners = new Set<() => void>();

export const peopleShade = (): boolean => on;

export function setPeopleShade(value: boolean): void {
  if (value === on) return;
  on = value;
  for (const f of [...listeners]) f();
}

/** odběr změny; vrací odhlášení */
export function onPeopleShade(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** nejvyšší ztmavení: pod bradou, v podpaží, u kolen */
export const SHADE = { chin: 0.38, pit: 0.32, knee: 0.28 } as const;

/**
 * `vShadeW.w` je výška vrcholu (v násobcích výšky postavy). WebGL2 zaručuje jen 15 vektorů varyingů a nejhorší program
 * postav (zblízka, noc, stíny a mlha) jich bez balení potřebuje 14: další údaj proto přidávej do volné složky.
 */
export const SHADE_VARYINGS = 'varying vec4 vShadeW;\nflat varying float vShadeKnee;';

/** váhy z klidové pózy (`position`, `normal`); čte `joint`, `part`, `pivot` (první vektor pivotů těla) a `RIG` */
export const SHADE_VERTEX = /* glsl */ `
    vShadeKnee = uPeoplePivots[pivot + 2].z / uPeoplePivots[pivot].x;
    float side = position.x / uPeoplePivots[pivot + 4].x;
    vShadeW = vec4(0.0, 0.0, 0.0, position.y / uPeoplePivots[pivot].x);
    if (joint == ${JOINT.NONE}.0 && part == ${PART.SKIN}) vShadeW.x = 1.0;
    if (joint == ${JOINT.NONE}.0 && part == ${PART.TOP}) vShadeW.y = smoothstep(0.65, 0.95, abs(side));
    if (joint == ${JOINT.L_UPPER_ARM}.0 || joint == ${JOINT.R_UPPER_ARM}.0) vShadeW.y = max(0.0, -sign(position.x) * normal.x);
    if (joint == ${JOINT.L_THIGH}.0 || joint == ${JOINT.L_SHIN}.0 || joint == ${JOINT.R_THIGH}.0 || joint == ${JOINT.R_SHIN}.0) vShadeW.z = 0.65 + 0.35 * max(0.0, -normal.z);`;

/** y je v násobcích výšky ramene */
export const SHADE_FRAGMENT = /* glsl */ `
  diffuseColor.rgb *= 1.0 - vShadeW.x * ${SHADE.chin} * smoothstep(1.015, 1.05, vShadeW.w) * (1.0 - smoothstep(1.068, 1.092, vShadeW.w))
    - vShadeW.y * ${SHADE.pit} * smoothstep(0.8, 0.9, vShadeW.w) * (1.0 - smoothstep(0.93, 0.98, vShadeW.w))
    - vShadeW.z * ${SHADE.knee} * (1.0 - smoothstep(0.0, 0.075, abs(vShadeW.w - vShadeKnee)));`;
