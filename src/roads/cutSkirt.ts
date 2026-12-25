// Svislý okraj vynechaného terénu (world/streetCut.ts). Mimo opěrné zídky a za jejich konci by bylo z ulice vidět pod zem
// až do nebe; stěna od země svahu dolů k zemi pod ulicí ho zavře. Čistá logika bez three.js.
import type { TerrainGrid } from './roadGeometry';
import { surfaceHeight } from '../world/heightfield';
import { CUT_BLOCK, cutBit, type StreetCut } from '../world/streetCut';
import { streetRows } from '../world/vysehradStreet';

/** úsek okraje, ulice je vpravo od směru a → b; výšky koruny a paty v obou koncích */
export interface SkirtPiece { ax: number; az: number; bx: number; bz: number; top: number; topB: number; foot: number; footB: number }
interface Rect { minX: number; minZ: number; maxX: number; maxZ: number }
/** nižší schod zakryje odstup ulice; hloubka paty pod zemí ulice (m) */
const LEAST = 0.1, FOOT = 0.4;

/** středy hran buňky [x, z] po směru hodin: horní, pravá, dolní, levá */
const MID = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]] as const;
/** úseky podle vynechaných rohů (bity: 0;0, 1;0, 1;1, 0;1), vynechaná strana je vpravo */
const LINES: readonly (readonly [number, number])[][] = [[], [[0, 3]], [[1, 0]], [[1, 3]], [[2, 1]], [[0, 3], [2, 1]], [[2, 0]], [[2, 3]], [[3, 2]], [[0, 2]], [[1, 0], [3, 2]], [[1, 2]], [[3, 1]], [[0, 1]], [[3, 0]], []];

export function cutSkirt(grid: TerrainGrid, rect: Rect): SkirtPiece[] {
  const cut = grid.cut, out: SkirtPiece[] = [];
  if (!cut) return out;
  const raw = { ...grid, cut: undefined }, under = cut.grid;
  for (let bj = 0; bj < cut.bz; bj++) for (let bi = 0; bi < cut.bx; bi++) {
    if (!cut.index[bj * cut.bx + bi]) continue;
    const X = cut.x0 + bi * CUT_BLOCK, Z = cut.z0 + bj * CUT_BLOCK;
    if (X > rect.maxX || Z > rect.maxZ || X + CUT_BLOCK < rect.minX || Z + CUT_BLOCK < rect.minZ) continue;
    for (let j = 0; j < CUT_BLOCK; j++) for (let i = 0; i < CUT_BLOCK; i++) {
      const x = X + i, z = Z + j, u = bi * CUT_BLOCK + i, v = bj * CUT_BLOCK + j;
      if (x + 0.5 < rect.minX || z + 0.5 < rect.minZ || x + 0.5 >= rect.maxX || z + 0.5 >= rect.maxZ) continue;
      for (const [p, q] of LINES[cutBit(cut, u, v) | cutBit(cut, u + 1, v) << 1 | cutBit(cut, u + 1, v + 1) << 2 | cutBit(cut, u, v + 1) << 3]) {
        const ax = x + MID[p][0], az = z + MID[p][1], bx = x + MID[q][0], bz = z + MID[q][1], top = surfaceHeight(raw, ax, az), topB = surfaceHeight(raw, bx, bz), foot = surfaceHeight(under, ax, az), footB = surfaceHeight(under, bx, bz);
        if (Math.max(top - foot, topB - footB) < LEAST) continue;
        out.push({ ax, az, bx, bz, top, topB, foot: Math.min(foot, top) - FOOT, footB: Math.min(footB, topB) - FOOT });
      }
    }
  }
  return out;
}

/** o kolik pod zemí ulice leží podlaha: nesmí prosvítat ani zjednodušeným terénem z dálky (m) */
export const UNDER = 0.3;
// Na vyšehradském nábřeží leží hrana vody blíž než jeden díl mřížky.
// Rozvineme podlahu po metrových řádcích masky včetně půlmetrového
// lemu. Jinak by přes zeď vyčnívala celá desetimetrová deska.
function riverFloor(cut:StreetCut, out:number[][]) {
  for (let z=streetRows[0][0];z<=streetRows[streetRows.length-1][0];z++) {
    let west=Infinity, east=-Infinity;
    for (let x=-400;x<=-345;x++) {
      if (!cutBit(cut,x-cut.x0,z-cut.z0)) continue;
      west=Math.min(west,x); east=x;
    }
    if (west>east) continue;
    const point=(x:number,v:number)=>[x,surfaceHeight(cut.grid,(west+east)/2,v)-UNDER,v];
    const a=point(west-0.5,z-0.5), b=point(west-0.5,z+0.5);
    const c=point(east+0.5,z+0.5), d=point(east+0.5,z-0.5);
    out.push([...a,...b,...c],[...a,...c,...d]);
  }
}

export const tunnelQuay=(rect:Rect)=>rect.minX<=-400 && rect.maxX>=-345 && rect.minZ<=2630 && rect.maxZ>=2710;

/** Trojúhelníky země pod ulicí všude, kde se terén nekreslí: spárou mezi pásy ulice by jinak bylo vidět do prázdna. */
export function cutFloor(grid: TerrainGrid, rect: Rect): number[][] {
  const cut = grid.cut, out: number[][] = [];
  if (!cut) return out;
  const quay=tunnelQuay(rect);
  if (quay) riverFloor(cut,out);
  const { x0, z0, cell, nx, nz, heights } = cut.grid;
  const a = Math.max(0, Math.floor((rect.minX - x0) / cell)), b = Math.max(0, Math.floor((rect.minZ - z0) / cell));
  for (let j = b; j < nz - 1 && z0 + j * cell < rect.maxZ; j++) for (let i = a; i < nx - 1 && x0 + i * cell < rect.maxX; i++) {
    const X = x0 + i * cell, Z = z0 + j * cell;
    if (quay && X>=-400 && X< -340 && Z>=2620 && Z<=2710) continue;
    let any = false;
    for (let v = Math.floor(Z - cut.z0); !any && v <= Z - cut.z0 + cell; v++) for (let u = Math.floor(X - cut.x0); u <= X - cut.x0 + cell; u++) if (cutBit(cut, u, v)) { any = true; break; }
    if (!any) continue;
    const p = (di: number, dj: number) => [X + di * cell, heights[(j + dj) * nx + i + di] - UNDER, Z + dj * cell];
    const [A, B, C, D] = [p(0, 0), p(1, 0), p(0, 1), p(1, 1)];
    // úhlopříčka jako v surfaceHeight
    out.push([...A, ...C, ...D], [...A, ...D, ...B]);
  }
  return out;
}
