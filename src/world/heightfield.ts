import { inStrakonicka, lowerGround } from './strakonicka';
import { smichovJoin, vytonBank } from './vytonBank';
import { inPrubezna, prubeznaFloor } from './prubezna';
import { inKosarek, kosarekSurface } from './kosarekBank';
// Čistá logika výškového pole a masky vody (bez three.js): sdílí ji hlavní vlákno (Terrain) i worker světa.
import type { TerrainData, AreaRec } from '../data/types';
import { SparseRaster } from './sparseRaster.mjs';
import { inStreetCut, streetNear } from './streetCut';

type Rect = { minX: number; minZ: number; maxX: number; maxZ: number };

/**
 * Bilineární výška terénu nad hladinou Vltavy (mimo data se drží okraje). V zářezu pod ulicí a kolem ulic se srovnanou
 * výškou (streetCut.ts) platí nakreslené trojúhelníky, aby kolem ulice nebyl schod, který není vidět; jinde ve městě se výška nemění.
 */
type HeightGrid = Pick<TerrainData, 'x0' | 'z0' | 'cell' | 'nx' | 'nz' | 'heights' | 'cut'>;
export function sampleHeight(d: HeightGrid, x: number, z: number): number {
  if (d.cell === 10 && x > -480 && x < -420 && z > 2220 && z < 2300) return vytonBank(x,z,rawSurface(d,x,z));
  if (d.cell === 10 && inKosarek(x,z)) return kosarekSurface(d,x,z,rawSurface);
  if (d.cell === 10 && x > -890 && x < -870 && z > 2370 && z < 2410) return smichovSurface(d, x, z);
  return fieldHeight(d, x, z);
}

function smichovSurface(d: HeightGrid, x: number, z: number) {
  return smichovJoin(x, z, rawSurface(d, x, z), fieldHeight(d, -880, 2386.55), fieldHeight(d, -880, 2391.13));
}

function fieldHeight(d: HeightGrid, x: number, z: number) {
  if (!d.cut) return bilinear(d, x, z);
  if (inStreetCut(d.cut, x, z)) return surfaceHeight(d.cut.grid, x, z);
  const near = streetNear(d.cut, x, z), y = near < 1 ? bilinear(d, x, z) : 0;
  return near === 1 ? surfaceHeight(d, x, z) : near ? y + (surfaceHeight(d, x, z) - y) * near : y;
}
function bilinear(d: HeightGrid, x: number, z: number): number {
  const fx = (x - d.x0) / d.cell, fz = (z - d.z0) / d.cell;
  const ix = Math.max(0, Math.min(d.nx - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(d.nz - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
  const h = d.heights, n = d.nx;
  const a = h[iz * n + ix], b = h[iz * n + ix + 1], c = h[(iz + 1) * n + ix], e = h[(iz + 1) * n + ix + 1];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + e * tx) * tz;
}

/** Výška povrchu tak, jak ho kreslí GPU: trojúhelníky mřížky s úhlopříčkou (i, j)–(i+1, j+1); bilineární se od ní v ohybu liší. */
export function surfaceHeight(t: HeightGrid, x: number, z: number): number {
  if (t.cell === 10 && x > -480 && x < -420 && z > 2220 && z < 2300) return vytonBank(x,z,rawSurface(t,x,z));
  if (t.cell === 10 && x > -890 && x < -870 && z > 2370 && z < 2410) return smichovSurface(t, x, z);
  if (t.cell === 10 && inStrakonicka(x,z)) return lowerGround(x,z,rawSurface(t,x,z));
  if (t.cell === 10 && inPrubezna(x,z)) return prubeznaFloor(x,z,rawSurface(t,x,z));
  return t.cell === 10 && inKosarek(x,z) ? kosarekSurface(t,x,z,rawSurface) : rawSurface(t,x,z);
}
function rawSurface(t: HeightGrid, x: number, z: number): number {
  const d = t.cut && inStreetCut(t.cut, x, z) ? t.cut.grid : t;
  const fx = (x - d.x0) / d.cell, fz = (z - d.z0) / d.cell;
  const ix = Math.max(0, Math.min(d.nx - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(d.nz - 2, Math.floor(fz)));
  const u = Math.max(0, Math.min(1, fx - ix)), v = Math.max(0, Math.min(1, fz - iz));
  const h = d.heights, n = d.nx;
  const a = h[iz * n + ix], b = h[iz * n + ix + 1], dd = h[(iz + 1) * n + ix], c = h[(iz + 1) * n + ix + 1];
  return v > u ? a + (c - dd) * u + (dd - a) * v : a + (b - a) * u + (c - b) * v;
}

/** Rastrová maska vody (buňka `cell` m) z vodních ploch (scanline, even-odd s dírami). */
export class WaterMask {
  readonly grid: SparseRaster;
  readonly nx: number;
  readonly nz: number;
  constructor(readonly bbox: Rect, readonly cell: number, areas: AreaRec[]) {
    this.nx = Math.ceil((bbox.maxX - bbox.minX) / cell);
    this.nz = Math.ceil((bbox.maxZ - bbox.minZ) / cell);
    this.grid = new SparseRaster(this.nx, this.nz);
    for (const a of areas) this.raster(a);
    this.grid.trim();
  }

  isWater(x: number, z: number): boolean {
    const ix = Math.floor((x - this.bbox.minX) / this.cell), iz = Math.floor((z - this.bbox.minZ) / this.cell);
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return false;
    return this.grid.at(ix, iz) === 1;
  }

  private raster(a: AreaRec): void {
    const C = this.cell, X0 = this.bbox.minX, Z0 = this.bbox.minZ;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); z0 = Math.min(z0, a.p[i + 1]); z1 = Math.max(z1, a.p[i + 1]); }
    const ix0 = Math.max(0, Math.floor((x0 - X0) / C)), ix1 = Math.min(this.nx - 1, Math.ceil((x1 - X0) / C));
    const iz0 = Math.max(0, Math.floor((z0 - Z0) / C)), iz1 = Math.min(this.nz - 1, Math.ceil((z1 - Z0) / C));
    const rings = [a.p, ...(a.holes ?? [])];
    const xs: number[] = [];
    for (let iz = iz0; iz <= iz1; iz++) {
      const z = Z0 + (iz + 0.5) * C;
      xs.length = 0;
      for (const r of rings) {
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          const zi = r[i + 1], zj = r[j + 1];
          if ((zi > z) !== (zj > z)) xs.push(r[i] + ((z - zi) / (zj - zi)) * (r[j] - r[i]));
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a0 = Math.max(ix0, Math.ceil((xs[k] - X0) / C - 0.5));
        const a1 = Math.min(ix1, Math.floor((xs[k + 1] - X0) / C - 0.5));
        for (let ix = a0; ix <= a1; ix++) this.grid.put(ix, iz, 1);
      }
    }
  }
}

/**
 * Výška hladiny rybníka: medián terénu na břehu + 0,25 m (rybníky jsou jen vizuální, plavat se dá ve Vltavě).
 * Bez úseků řeky (starší data bez river.json, legacy = true) platí dřívější pravidlo: voda s břehem pod 3 m
 * je Vltava v y = 0. S úseky (#31) určuje řeku maska úseků (src/world/river.ts) a tady jsou jen rybníky.
 */
export function waterLevelOf(a: AreaRec, d: TerrainData, legacy = true, height = (x: number, z: number) => sampleHeight(d, x, z)): number {
  const hs: number[] = [];
  const step = Math.max(2, Math.floor(a.p.length / 2 / 64) * 2);
  for (let i = 0; i < a.p.length; i += step) hs.push(height(a.p[i], a.p[i + 1]));
  hs.sort((x, y) => x - y);
  const med = hs[hs.length >> 1] ?? 0;
  return legacy && med < 3 ? 0 : med + 0.25;
}
