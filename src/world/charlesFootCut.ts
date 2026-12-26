/** Ořez svahu před jižní patou Staroměstské mostecké věže. Shader v Terrain.ts počítá totéž. */

export const CHARLES_FOOT_MAX = 16;
export const CHARLES_FOOT_Y = 4.45;
export const CHARLES_FOOT_SIDE0 = 0.04;
export const CHARLES_FOOT_SIDE1 = 8;
export const CHARLES_FOOT_END = 0.02;
/** okolí zdi, kde buňka hloubky a atlasu bere ořez i za koncem úseku */
export const CHARLES_WATER_CUT = 12;

export type FootSeg = readonly [number, number, number, number];
export type FootBox = readonly [number, number, number, number];

/** Na rovné zdi stačí krajní body; zalomení nad 12 cm zůstane. */
export function simplifyFootLine(line: readonly (readonly [number, number])[], tol = 0.12): [number, number][] {
  if (line.length <= 2) return line.map((p) => [p[0], p[1]]);
  const keep = new Array<boolean>(line.length).fill(false);
  keep[0] = keep[line.length - 1] = true;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = line[a][0], az = line[a][1], dx = line[b][0] - ax, dz = line[b][1] - az, l2 = dx * dx + dz * dz || 1;
    let maxD = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((line[i][0] - ax) * dx + (line[i][1] - az) * dz) / l2));
      const d = Math.hypot(line[i][0] - ax - dx * t, line[i][1] - az - dz * t);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (idx >= 0 && maxD > tol) { keep[idx] = true; stack.push([a, idx], [idx, b]); }
  }
  return line.filter((_, i) => keep[i]).map((p) => [p[0], p[1]]);
}

export function footSegs(line: readonly (readonly [number, number])[]): FootSeg[] {
  const segs: FootSeg[] = [];
  for (let i = 0; i + 1 < line.length && segs.length < CHARLES_FOOT_MAX; i++) segs.push([line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]]);
  return segs;
}

/** Obdélník kolem paty včetně pásu 8 m na straně vody. */
export function footBox(line: readonly (readonly [number, number])[]): FootBox {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of line) { minX = Math.min(minX, x); minZ = Math.min(minZ, z); maxX = Math.max(maxX, x); maxZ = Math.max(maxZ, z); }
  const pad = CHARLES_FOOT_SIDE1 + 0.3;
  return [minX - pad, minZ - pad, maxX + pad, maxZ + pad];
}

/** Obdélník kolem úseků zdi rozšířený o dosah; footBox těch 12 m nepokrývá. */
export function footReachBox(segs: readonly FootSeg[], reach: number): FootBox {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [ax, az, bx, bz] of segs) {
    minX = Math.min(minX, ax, bx); minZ = Math.min(minZ, az, bz);
    maxX = Math.max(maxX, ax, bx); maxZ = Math.max(maxZ, az, bz);
  }
  return [minX - reach, minZ - reach, maxX + reach, maxZ + reach];
}

/** Bod na straně vody 0,04–8 m od zdi, jen v podélném rozsahu úseku. */
export function inCharlesFootCut(x: number, z: number, y: number, segs: readonly FootSeg[], box: FootBox): boolean {
  if (segs.length < 1 || y > CHARLES_FOOT_Y) return false;
  if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return false;
  for (const [ax, az, bx, bz] of segs) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, t = ((x - ax) * dx + (z - az) * dz) / Math.max(l2, 1e-6);
    if (t < -CHARLES_FOOT_END || t > 1 + CHARLES_FOOT_END) continue;
    const qx = ax + dx * t, qz = az + dz * t, len = Math.hypot(dx, dz) || 1;
    const side = ((x - qx) * -dz + (z - qz) * dx) / len;
    if (side > CHARLES_FOOT_SIDE0 && side < CHARLES_FOOT_SIDE1) return true;
  }
  return false;
}

/** Bod u jižní zdi nájezdu, i těsně za jejím lícem, kam lem hladiny sahá. */
export function nearCharlesFootWall(x: number, z: number, segs: readonly FootSeg[], box: FootBox, reach = 1.2): boolean {
  if (segs.length < 1) return false;
  if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return false;
  for (const [ax, az, bx, bz] of segs) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, t = ((x - ax) * dx + (z - az) * dz) / Math.max(l2, 1e-6);
    if (t < -CHARLES_FOOT_END || t > 1 + CHARLES_FOOT_END) continue;
    const qx = ax + dx * t, qz = az + dz * t;
    if (Math.hypot(x - qx, z - qz) <= reach) return true;
  }
  return false;
}

/** Vzdálenost od lomené jižní zdi; buňka hloubky sahá i za její konce. */
export function charlesFootDist(x: number, z: number, segs: readonly FootSeg[]): number {
  let best = Infinity;
  for (const [ax, az, bx, bz] of segs) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

/** Ořez i okolí buňky hloubky. Mimo obdélník úseků + 12 m hned false, bez výšky a bez průchodu úseků. */
export function inCharlesWaterCut(x: number, z: number, y: number, segs: readonly FootSeg[], box: FootBox, reach: FootBox): boolean {
  if (segs.length < 1) return false;
  if (x < reach[0] || z < reach[1] || x > reach[2] || z > reach[3]) return false;
  return inCharlesFootCut(x, z, y, segs, box) || charlesFootDist(x, z, segs) <= CHARLES_WATER_CUT;
}

/** V ořezu svahu terén hladinu nedrží, lem proto sahá až ke zdi. */
export function charlesShoreFloor(height: number, waterLevel: number, cut: boolean): number {
  return cut ? Math.min(height, waterLevel - 0.05) : height;
}
