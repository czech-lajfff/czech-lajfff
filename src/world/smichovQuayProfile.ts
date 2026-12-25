import type { TerrainData } from '../data/types';
import { lerp } from '../core/util';

export const SMICHOV_QUAY_WIDTH = 14;

// Vzdálenosti od břehu relace 19221, výšky nad herním nulovým bodem 185,10 m n. m.
// Řezy ČÚZK DMR 5G u rampy 548011372 a zdi 444865872. Na obou koncích zůstávají podesty.
const sections = [
  { z: 1854, bank: -730, front: 14, outer: 3.17, inner: 3.40, crown: 7.08 },
  { z: 1890, bank: -724.4, front: 14, outer: 3.20, inner: 3.42, crown: 6.96 },
  { z: 1925, bank: -718.6, front: 14, outer: 3.24, inner: 3.49, crown: 7.01 },
  { z: 1943, bank: -715.5, front: 18.3, outer: 3.23, inner: 3.46, crown: 7.10 },
  { z: 1992, bank: -707.2, front: 18.8, outer: 3.25, inner: 3.53, crown: 7.16 },
  { z: 2036, bank: -699.2, front: 19.1, outer: 3.28, inner: 3.58, crown: 7.12 },
  { z: 2057, bank: -695.5, front: 14, outer: 3.32, inner: 3.62, crown: 7.10 },
] as const;

const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function smichovQuayProfile(z: number, width: number) {
  if (width !== SMICHOV_QUAY_WIDTH) return;
  const i = sections.findIndex(s => s.z > z);
  if (i <= 0) return;
  const a = sections[i - 1], b = sections[i];
  const t = (z - a.z) / (b.z - a.z), blend = clamp(Math.min((z - 1854) / 22, (2057 - z) / 19));
  return {
    blend,
    bank: lerp(a.bank, b.bank, t),
    front: lerp(width, lerp(a.front, b.front, t), blend),
    back: lerp(width + 7, 32, blend),
    outer: lerp(a.outer, b.outer, t),
    inner: lerp(a.inner, b.inner, t),
    crown: lerp(a.crown, b.crown, t),
  };
}

/** Před vytvořením workeru upraví jen uzly souše pod dlažbou, aby hrubá mřížka nelezla skrz pochozí plochu. */
export function fitSmichovQuayTerrain(data: TerrainData): void {
  const first = Math.max(0, Math.ceil((sections[0].z - data.z0) / data.cell));
  const last = Math.min(data.nz - 1, Math.floor((sections[sections.length - 1].z - data.z0) / data.cell));
  for (let iz = first; iz <= last; iz++) {
    const profile = smichovQuayProfile(data.z0 + iz * data.cell, SMICHOV_QUAY_WIDTH);
    if (!profile) continue;
    const inland = profile.front + data.cell;
    const start = Math.max(0, Math.ceil((profile.bank - inland - data.x0) / data.cell));
    const end = Math.min(data.nx - 1, Math.floor((profile.bank - 1 - data.x0) / data.cell));
    for (let ix = start; ix <= end; ix++) {
      const d = profile.bank - data.x0 - ix * data.cell, k = iz * data.nx + ix;
      const paving = lerp(profile.outer, profile.inner, clamp(d / profile.front));
      const before = data.heights[k];
      data.heights[k] = lerp(before, Math.min(before, paving - 0.18), profile.blend);
    }
  }
}

// Zapuštěné vstupy u OSM uzlů 9095343860, 9095343859 a 8705904617.
// Rozměry jsou odhady z fotografie; profil nadpraží je segmentový.
const portals = [
  { z: 1960.30, width: 3.2 },
  { z: 1969.35, width: 3.45 },
  { z: 1992.21, width: 3.35 },
] as const;

export function smichovWallSlices(a: number, b: number, access: boolean) {
  const portal = access ? undefined : portals.find(p => Math.min(a, b) < p.z + p.width / 2 && Math.max(a, b) > p.z - p.width / 2);
  if (!portal) return [{ l: 0, r: 1, recess: undefined }];
  const { z, width } = portal, half = width / 2;
  const cuts = [0, 1];
  for (let i = 0; i <= 4; i++) {
    const t = (z - half + i * width / 4 - a) / (b - a);
    if (t > 0 && t < 1) cuts.push(t);
  }
  cuts.sort((l, r) => l - r);
  const across = (t: number) => (lerp(a, b, t) - z) / half;
  const arch = (t: number) => 2.12 + 0.34 * (1 - across(t) ** 2);
  const jamb = (t: number) => Math.abs(Math.abs(across(t)) - 1) < 1e-6;
  return cuts.slice(1).map((r, i) => {
    const l = cuts[i];
    const recess = Math.abs(across((l + r) / 2)) < 1 ? { left: arch(l), right: arch(r), jambLeft: jamb(l), jambRight: jamb(r) } : undefined;
    return { l, r, recess };
  });
}
