// Hloubka řeky pro Ultra: z terénu a hladin úseků, po buňkách masky (4 m). Mělčina u břehu tak prosvítá podle dna.
import type { RiverMask } from '../../river';

/** nejhlubší místo, které se ještě rozlišuje (m); hlouběji dno ve Vltavě vidět není */
export const DEPTH_MAX = 5;
/** o kolik buněk mapa přesahuje masku řeky */
const SHORE = 5;

/** nejmenší hloubka před zdí (m): svah se tam nekreslí, voda proto nesmí prosvítat */
export const QUAY_DEPTH = 3;

export interface DepthMap { width: number; height: number; data: Uint8Array; x: number; z: number; cell: number }

export function riverDepth(mask: Pick<RiverMask, 'labels' | 'nx' | 'nz' | 'cell' | 'bbox' | 'levels'>, floorAt: (x: number, z: number) => number,
  quayAt: (x: number, z: number) => number = () => Infinity, cutAt: (x: number, z: number) => boolean = () => false): DepthMap {
  const { labels, nx, nz, cell, bbox } = mask;
  let left = nx, right = -1, top = nz, bottom = -1;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (labels[j * nx + i]) {
    left = Math.min(left, i); right = Math.max(right, i); top = Math.min(top, j); bottom = Math.max(bottom, j);
  }
  if (right < left) return { width: 1, height: 1, data: new Uint8Array([255]), x: 0, z: 0, cell };
  left -= SHORE; top -= SHORE; right += SHORE; bottom += SHORE;
  const width = right - left + 1, height = bottom - top + 1, data = new Uint8Array(width * height).fill(255);
  // Buňky za obrysem dostanou hloubku nejbližší hladiny: leží pod lemem až ke břehu (world/shoreWater.ts) a filtr by
  // jinak dno u kraje zase prohloubil. Maska roste ven po prstencích, prohlíží se jen její okraj.
  const near = new Uint8Array(width * height), around = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1];
  let edge: number[] = [];
  for (let j = Math.max(0, top); j <= Math.min(nz - 1, bottom); j++) for (let i = Math.max(0, left); i <= Math.min(nx - 1, right); i++)
    near[(j - top) * width + i - left] = labels[j * nx + i];
  // okraj mapy je aspoň SHORE buněk od řeky, sousedé proto nikdy nepřetečou
  for (let k = 0; k < near.length; k++) if (near[k] && around.some((d) => !near[k + d])) edge.push(k);
  for (let r = 1; r < SHORE; r++) {
    const next: number[] = [];
    for (const k of edge) for (const d of around) if (!near[k + d]) { near[k + d] = near[k]; next.push(k + d); }
    edge = next;
  }
  for (let k = 0; k < near.length; k++) {
    if (!near[k]) continue;
    const i = left + k % width, j = top + Math.floor(k / width);
    const x = bbox.minX + (i + 0.5) * cell, z = bbox.minZ + (j + 0.5) * cell;
    const cut = quayAt(x, z) < cell * 1.5 || cutAt(x, z);
    const depth = Math.max(mask.levels[near[k]] - floorAt(x, z), cut ? QUAY_DEPTH : 0);
    data[k] = Math.round(255 * Math.max(0, Math.min(1, depth / DEPTH_MAX)));
  }
  return { width, height, data, x: bbox.minX + left * cell, z: bbox.minZ + top * cell, cell };
}
