import type { ModernFacadeProfile } from './modernFacadeProfile';

// Výdechy metra ve Vrchlického sadech z vydaných obrysů. Skleněné schodišťové věže jsou samostatné objekty.
export const STATION_VENT_IDS = [517729549, 517729551, 517729552, 517729558, 517729562, 517729570, 1228037900, 1228037901];
export const STATION_VENT_FACADE = {
  code: 7,
  color: '#918c81',
  surface: `
    float h = clamp((vFac.y - vFac.w) / max(vWal.z - vFac.w, 1.0), 0.0, 1.0);
    float p = 7.0 * vFac.x / max(vFac.z, 1.0);
    float ridge = abs(fract(p + 0.5) - 0.5);
    float aa = clamp(fwidth(p), 0.01, 0.2);
    float rib = 1.0 - smoothstep(0.06 - aa, 0.11 + aa, ridge);
    float slot = step(0.34, h) * (1.0 - step(0.89, h)) * (1.0 - rib);
    float louver = 1.0 - smoothstep(0.09, 0.34, abs(fract(vFac.y / 0.13) - 0.5));
    float louverFade = 1.0 - smoothstep(0.35, 0.8, fwidth(vFac.y / 0.13));
    float lip = smoothstep(0.89, 0.92, h) * (1.0 - smoothstep(0.96, 1.0, h));
    float grain = 0.94 + 0.12 * bh(vec3(floor(vFac.x * 17.0), floor(vFac.y * 17.0), 2.0));
    diffuseColor.rgb *= grain * mix(1.0 + rib * 0.26 + lip * 0.14, 0.22 + 0.19 * louver * louverFade, slot);
  `,
} as const satisfies ModernFacadeProfile;
