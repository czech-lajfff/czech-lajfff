import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { CHARLES_WATER_CUT, charlesFootDist, charlesShoreFloor, footBox, footReachBox, footSegs, inCharlesFootCut, inCharlesWaterCut, nearCharlesFootWall, simplifyFootLine, type FootBox, type FootSeg } from '../../src/world/charlesFootCut';
import { waterAtlas } from '../../src/world/waterDetail';
import { DEPTH_MAX, QUAY_DEPTH, riverDepth } from '../../src/world/ultra/water/riverDepth';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
const water = new RiverMask(base.water, readRiver(), base.bbox);
const terrain = {
  bbox: base.bbox, water, waterLevelAsl: dmr.waterLevelAsl,
  heightAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  bankAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  isWater: (x: number, z: number) => water.isWater(x, z),
  waterLevelAt: (x: number, z: number) => water.levelAt(x, z),
};
const bridges = new Bridges({ ...base, bridges: base.bridges.filter((w) => w.name === 'Karlův most'), bridgeRails: [] }, terrain as Terrain);
const WALL = bridges.charlesBody!.approach!.south.map(([x, z]) => [x, z] as [number, number]);

function cutOf(line: readonly (readonly [number, number])[], box?: ReturnType<typeof footBox>) {
  const simple = simplifyFootLine(line), segs = footSegs(simple), rect = box ?? footBox(simple);
  return (x: number, z: number, y = 4.36) => inCharlesFootCut(x, z, y, segs, rect);
}

/** Původní shader: t se ořízne dřív, než se ověří rozsah úseku. */
function oldCut(x: number, z: number, y: number, segs: readonly FootSeg[]): boolean {
  if (segs.length < 1 || y > 4.45) return false;
  for (const [ax, az, bx, bz] of segs) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const qx = ax + dx * t, qz = az + dz * t, len = Math.hypot(dx, dz) || 1;
    const side = ((x - qx) * -dz + (z - qz) * dx) / len;
    if (t >= -0.02 && t <= 1.02 && side > 0.04 && side < 8) return true;
  }
  return false;
}

describe('ořez svahu u paty Staroměstské mostecké věže', () => {
  const cut = cutOf(WALL);
  /** Bez obdélníku, aby test hlídal neoříznuté t, ne jen rychlé odmítnutí. */
  const along = cutOf(WALL, [-1e6, -1e6, 1e6, 1e6]);
  const end = WALL[WALL.length - 1], prev = WALL[WALL.length - 2];
  const len = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1;
  const ux = (end[0] - prev[0]) / len, uz = (end[1] - prev[1]) / len;
  const nx = -uz, nz = ux;

  it('bod těsně před patou se vynechá', () => {
    const a = WALL[0], b = WALL[1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const sx = -((b[1] - a[1]) / l), sz = (b[0] - a[0]) / l;
    const x = (a[0] + b[0]) / 2 + sx * 2.2, z = (a[1] + b[1]) / 2 + sz * 2.2;
    const flipped = cut(x, z) || cut((a[0] + b[0]) / 2 - sx * 2.2, (a[1] + b[1]) / 2 - sz * 2.2);
    expect(flipped, 'svah před patou zůstal').toBe(true);
  });

  it('prodloužení zdi 20 m a 200 m za koncem se nevynechá', () => {
    for (const d of [20, 200]) {
      const x = end[0] + ux * d + nx * 4, z = end[1] + uz * d + nz * 4;
      expect(along(x, z), `${d} m za koncem zdi`).toBe(false);
    }
  });

  it('bod na protějším břehu se nevynechá', () => {
    expect(along(-557.3, 80, 4.2), 'Malá Strana naproti patě').toBe(false);
  });

  it('bod Astry 450 m za úsekem se nevynechá', () => {
    expect(along(-992.405, 36.909, 4.365), 'nábřeží mimo most').toBe(false);
  });

  it('bez opravy oříznuté t vynechá i body mimo most', () => {
    const segs = footSegs(WALL);
    const far = oldCut(-992.405, 36.909, 4.365, segs);
    const ext = oldCut(end[0] + ux * 20 + nx * 4, end[1] + uz * 20 + nz * 4, 4.36, segs);
    expect(far || ext, 'starý ořez musí tyto body chybně vynechat').toBe(true);
  });

  it('rovná zeď se zjednoduší na krajní body', () => {
    const straight: [number, number][] = Array.from({ length: 21 }, (_, i) => [-557 + i, 150]);
    expect(simplifyFootLine(straight)).toEqual([[-557, 150], [-537, 150]]);
  });

  it('v ořezu svahu lem hladiny bere dno pod hladinou', () => {
    expect(charlesShoreFloor(1.2, 0, true)).toBe(-0.05);
    expect(charlesShoreFloor(-1.4, 0, true)).toBe(-1.4);
    expect(charlesShoreFloor(1.2, 0, false)).toBe(1.2);
    const simple = simplifyFootLine(WALL), segs = footSegs(simple), box = footBox(simple);
    const a = WALL[0], b = WALL[1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const sx = -((b[1] - a[1]) / l), sz = (b[0] - a[0]) / l;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    expect(nearCharlesFootWall(mx + sx * 0.4, mz + sz * 0.4, segs, box) || nearCharlesFootWall(mx - sx * 0.4, mz - sz * 0.4, segs, box)).toBe(true);
    expect(nearCharlesFootWall(mx + sx * 4, mz + sz * 4, segs, box) && nearCharlesFootWall(mx - sx * 4, mz - sz * 4, segs, box)).toBe(false);
  });

  it('v ořezu svahu Ultra hladina neprosvítá, protože terén pod ní chybí', () => {
    const simple = simplifyFootLine(WALL), segs = footSegs(simple), box = footBox(simple);
    const reach = footReachBox(segs, CHARLES_WATER_CUT);
    const cutAt = (x: number, z: number) => inCharlesWaterCut(x, z, terrain.heightAt(x, z), segs, box, reach);
    const floorAt = (x: number, z: number) => terrain.heightAt(x, z);
    const depthMap = riverDepth(water, floorAt, () => Infinity, cutAt);
    const depth = (x: number, z: number) => depthMap.data[Math.floor((z - depthMap.z) / depthMap.cell) * depthMap.width + Math.floor((x - depthMap.x) / depthMap.cell)] / 255 * DEPTH_MAX;
    const atlas = waterAtlas(water, { floorAt, deckAt: () => null, cutAt });
    const shallow = (x: number, z: number) => atlas.data[(Math.floor((z - atlas.z) / atlas.cell) * atlas.width + Math.floor((x - atlas.x) / atlas.cell)) * 2];
    let checked = 0;
    for (let i = 0; i < WALL.length; i++) {
      const [x, z] = WALL[i];
      const a = WALL[Math.max(0, i - 1)], b = WALL[Math.min(WALL.length - 1, i + 1)];
      const tx = b[0] - a[0], tz = b[1] - a[1], len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len, nz = tx / len;
      const side = terrain.heightAt(x + nx * 0.8, z + nz * 0.8) < terrain.heightAt(x - nx * 0.8, z - nz * 0.8) ? 1 : -1;
      const px = x + side * nx * 1.5, pz = z + side * nz * 1.5;
      if (!cutAt(px, pz)) continue;
      expect(depth(px, pz), `jih ${i} hloubka`).toBeGreaterThanOrEqual(QUAY_DEPTH - 0.05);
      expect(shallow(px, pz), `jih ${i} mělčina`).toBe(0);
      checked++;
    }
    expect(checked, 'v ořezu musí být aspoň několik bodů u zdi').toBeGreaterThan(8);
    const bare = riverDepth(water, floorAt);
    const bareDepth = (x: number, z: number) => bare.data[Math.floor((z - bare.z) / bare.cell) * bare.width + Math.floor((x - bare.x) / bare.cell)] / 255 * DEPTH_MAX;
    const a = WALL[0], b = WALL[1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const sx = -((b[1] - a[1]) / l), sz = (b[0] - a[0]) / l;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    const qx = terrain.heightAt(mx + sx * 1.5, mz + sz * 1.5) < terrain.heightAt(mx - sx * 1.5, mz - sz * 1.5) ? 1 : -1;
    const px = mx + qx * sx * 1.5, pz = mz + qx * sz * 1.5;
    expect(cutAt(px, pz)).toBe(true);
    expect(bareDepth(px, pz), 'bez ořezu zůstane mělká hloubka z terénu').toBeLessThan(QUAY_DEPTH - 0.2);
  });

  it('obdélník kolem úseků nemění ořez v okolí zdi', () => {
    const simple = simplifyFootLine(WALL), segs = footSegs(simple), box = footBox(simple);
    const reach = footReachBox(segs, CHARLES_WATER_CUT);
    const open: FootBox = [-1e6, -1e6, 1e6, 1e6];
    const withBox = (x: number, z: number) => inCharlesWaterCut(x, z, terrain.heightAt(x, z), segs, box, reach);
    const without = (x: number, z: number) => inCharlesFootCut(x, z, terrain.heightAt(x, z), segs, box) || charlesFootDist(x, z, segs) <= CHARLES_WATER_CUT;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const [x, z] of WALL) { minX = Math.min(minX, x); minZ = Math.min(minZ, z); maxX = Math.max(maxX, x); maxZ = Math.max(maxZ, z); }
    let checked = 0, hit = 0;
    for (let x = minX - 40; x <= maxX + 40; x += 1) for (let z = minZ - 40; z <= maxZ + 40; z += 1) {
      expect(withBox(x, z), `x ${x.toFixed(1)} z ${z.toFixed(1)}`).toBe(without(x, z));
      checked++;
      if (withBox(x, z)) hit++;
    }
    expect(checked, 'okolí zdi musí projít mřížkou').toBeGreaterThan(1000);
    expect(hit, 'v okolí musí zůstat body ořezu').toBeGreaterThan(8);
    let beyondFoot = 0;
    for (let x = minX - 40; x <= maxX + 40; x += 1) for (let z = minZ - 40; z <= maxZ + 40; z += 1) {
      if (!without(x, z)) continue;
      if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) {
        expect(withBox(x, z), `mimo footBox x ${x.toFixed(1)} z ${z.toFixed(1)}`).toBe(true);
        beyondFoot++;
      }
    }
    expect(beyondFoot, 'footBox 12 m od zdi nepokrývá').toBeGreaterThan(0);
    expect(inCharlesWaterCut(0, 0, terrain.heightAt(0, 0), segs, box, reach)).toBe(false);
    expect(inCharlesWaterCut(WALL[0][0], WALL[0][1], terrain.heightAt(WALL[0][0], WALL[0][1]), segs, box, open)).toBe(without(WALL[0][0], WALL[0][1]));
  });
});
