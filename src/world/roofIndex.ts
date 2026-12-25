/** Index pochozích trojúhelníků do stejné prostorové mřížky jako Collision.
 * Formát každé skupiny: [buňka, počet, index do XYZ pole, ...]. */
export interface RoofGrid { minX: number; minZ: number; nx: number; cell: number }

export function roofGrid(bounds: { minX: number; minZ: number; maxX: number }): RoofGrid {
  const cell = 16, minX = Math.min(bounds.minX - 2000, -25000), minZ = Math.min(bounds.minZ - 2000, -25000);
  return { minX, minZ, nx: Math.ceil((Math.max(bounds.maxX + 2000, 25000) - minX) / cell) + 1, cell };
}

export function buildRoofIndex(data: Float32Array, grid: RoofGrid): Int32Array {
  const cells = new Map<number, number[]>();
  for (let i = 0; i + 8 < data.length; i += 9) {
    const ax = data[i], ay = data[i + 1], az = data[i + 2];
    const bx = data[i + 3], by = data[i + 4], bz = data[i + 5];
    const cx = data[i + 6], cy = data[i + 7], cz = data[i + 8];
    if (!Number.isFinite(ax + ay + az + bx + by + bz + cx + cy + cz)) continue;
    const x0 = Math.floor((Math.min(ax, bx, cx) - grid.minX) / grid.cell);
    const x1 = Math.floor((Math.max(ax, bx, cx) - grid.minX) / grid.cell);
    const z0 = Math.floor((Math.min(az, bz, cz) - grid.minZ) / grid.cell);
    const z1 = Math.floor((Math.max(az, bz, cz) - grid.minZ) / grid.cell);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const key = z * grid.nx + x, list = cells.get(key);
      if (list) list.push(i); else cells.set(key, [i]);
    }
  }
  let length = 0;
  for (const list of cells.values()) length += 2 + list.length;
  const out = new Int32Array(length);
  let at = 0;
  for (const [key, list] of cells) {
    out[at++] = key; out[at++] = list.length;
    out.set(list, at); at += list.length;
  }
  return out;
}

/** Výška z balených vrcholů bez vytváření dočasných bodů v každém dotazu. */
export function indexedRoofHeight(data: Float32Array, i: number, x: number, z: number, padding = 1e-5): number | undefined {
  const ax = data[i], ay = data[i + 1], az = data[i + 2];
  const bx = data[i + 3], by = data[i + 4], bz = data[i + 5];
  const cx = data[i + 6], cy = data[i + 7], cz = data[i + 8];
  if (x < Math.min(ax, bx, cx) - padding || x > Math.max(ax, bx, cx) + padding ||
      z < Math.min(az, bz, cz) - padding || z > Math.max(az, bz, cz) + padding) return undefined;
  const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(det) < 1e-8) return undefined;
  const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
  const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
  const w = 1 - u - v;
  if (u < -1e-6 || v < -1e-6 || w < -1e-6) return undefined;
  return u * ay + v * by + w * cy;
}
