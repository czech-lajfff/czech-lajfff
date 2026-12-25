import type { TerrainData } from '../data/types';

/** Local water stage is encoded in decimetres in an R8 byte; the modeled range is −10.0…+15.5 m. */
export const FLOOD_SURFACE_MIN = -10;
export const FLOOD_SURFACE_STEP = 0.1;
export const FLOOD_DEPTH_STEP = 0.1;

export interface FloodGridInput {
  terrain: TerrainData;
  river: {
    bbox: { minX: number; minZ: number; maxX: number; maxZ: number };
    cell: number;
    nx: number;
    nz: number;
    /** Compact [3-bit pool id | 29-bit cell index] entries. Legacy labels are accepted by unit fixtures. */
    sourceCells?: Uint32Array;
    labels?: Uint8Array;
  };
  /** Pool index is one-based; index zero is intentionally unused. */
  levels: readonly number[];
}

export interface FloodGridResult {
  bbox: FloodGridInput['river']['bbox'];
  cell: number;
  nx: number;
  nz: number;
  /** 0 = dry / river; positive byte is depth in decimetres. */
  depth: Uint8Array;
  /** Local water elevation in decimetres, offset by FLOOD_SURFACE_MIN. */
  surface: Uint8Array;
  wetCells: number;
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number } | null;
}

function terrainAt(d: TerrainData, x: number, z: number): number {
  const fx = (x - d.x0) / d.cell, fz = (z - d.z0) / d.cell;
  const ix = Math.max(0, Math.min(d.nx - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(d.nz - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
  const h = d.heights, n = d.nx;
  const a = h[iz * n + ix], b = h[iz * n + ix + 1];
  const c = h[(iz + 1) * n + ix], e = h[(iz + 1) * n + ix + 1];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + e * tx) * tz;
}

function encodeSurface(y: number): number { return Math.max(0, Math.min(255, Math.round((y - FLOOD_SURFACE_MIN) / FLOOD_SURFACE_STEP))); }

/** Compress a full 4 m river label grid to one transferable word per river cell. */
export function packRiverSources(labels: Uint8Array): Uint32Array {
  let count = 0;
  for (let i = 0; i < labels.length; i++) if (labels[i]) count++;
  const packed = new Uint32Array(count);
  let out = 0;
  for (let i = 0; i < labels.length; i++) {
    const pool = labels[i];
    if (!pool) continue;
    if (pool > 7 || i >= 0x2000_0000) throw new Error('River source does not fit the compact index');
    packed[out++] = ((pool << 29) | i) >>> 0;
  }
  return packed;
}

/**
 * Flood plain cells reachable from the river at a supplied local stage. The raster matches riverPools.mjs
 * (4 m cells, centre sampling); terrain is bilinearly sampled from the 10 m DMR. No walls, culverts,
 * rainfall, pumping or hydraulic delay are inferred here: this is a connected, quasi-static terrain model.
 */
export function computeFloodGrid(input: FloodGridInput): FloodGridResult {
  const { terrain, river, levels } = input;
  const { bbox, cell, nx, nz, labels } = river;
  if (cell !== 4) throw new Error('Flood model expects the 4 m river grid');
  const count = nx * nz;
  if (count >= 0x2000_0000) throw new Error('Flood grid exceeds the compact index range');
  if (labels && labels.length !== count) throw new Error('River label count does not match the grid');

  const depth = new Uint8Array(count);
  const surface = new Uint8Array(count);
  const sources = river.sourceCells ?? (labels ? packRiverSources(labels) : null);
  if (!sources) throw new Error('Flood model requires labelled river sources');
  let queue = new Uint32Array(Math.min(count, 65_536));
  let tail = 0, head = 0;
  const push = (entry: number) => {
    if (tail === queue.length) {
      const next = new Uint32Array(Math.min(count, Math.max(1, queue.length * 2)));
      next.set(queue);
      queue = next;
    }
    queue[tail++] = entry;
  };

  // Source cells are marked in the depth buffer while queued; they are cleared before returning the mask.
  for (const entry of sources) {
    const index = entry & 0x1fff_ffff, pool = entry >>> 29;
    if (!pool || pool >= levels.length || !Number.isFinite(levels[pool])) continue;
    depth[index] = 255;
    push(entry);
  }

  let wetCells = 0;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const visit = (index: number, pool: number) => {
    if (depth[index]) return;
    const x = index % nx, z = Math.floor(index / nx);
    const wx = bbox.minX + (x + 0.5) * cell, wz = bbox.minZ + (z + 0.5) * cell;
    const level = levels[pool];
    const ground = terrainAt(terrain, wx, wz);
    if (!Number.isFinite(ground) || ground >= level) return;
    depth[index] = Math.max(1, Math.min(255, Math.round((level - ground) / FLOOD_DEPTH_STEP)));
    surface[index] = encodeSurface(level);
    wetCells++;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
    push(((pool << 29) | index) >>> 0);
  };

  while (head < tail) {
    const entry = queue[head++], index = entry & 0x1fff_ffff, pool = entry >>> 29, x = index % nx;
    if (x > 0) visit(index - 1, pool);
    if (x + 1 < nx) visit(index + 1, pool);
    if (index >= nx) visit(index - nx, pool);
    if (index + nx < count) visit(index + nx, pool);
  }

  for (const entry of sources) depth[entry & 0x1fff_ffff] = 0;

  // Give the vertex shader a one-cell water-level apron. Fragments outside depth still discard, but
  // coarse 16 m render vertices then interpolate the surface cleanly along the 4 m shoreline.
  if (wetCells) {
    for (let i = 0; i < count; i++) {
      if (!depth[i]) continue;
      const value = surface[i], x = i % nx;
      if (x > 0 && !surface[i - 1]) surface[i - 1] = value;
      if (x + 1 < nx && !surface[i + 1]) surface[i + 1] = value;
      if (i >= nx && !surface[i - nx]) surface[i - nx] = value;
      if (i + nx < count && !surface[i + nx]) surface[i + nx] = value;
    }
  }

  return {
    bbox, cell, nx, nz, depth, surface, wetCells,
    bounds: wetCells ? {
      minX: bbox.minX + (minX - bbox.minX) - cell / 2,
      minZ: bbox.minZ + (minZ - bbox.minZ) - cell / 2,
      maxX: maxX + cell / 2,
      maxZ: maxZ + cell / 2,
    } : null,
  };
}
