import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ANTONIN_NAVE, landing, pillars, portalPoint, porch } from '../../src/world/antoninPlan';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileQuadrants, buildWalkableRoofSupport, simplifyLodList } from '../../src/world/buildingGeometry';
import { isAntonin } from '../../src/world/antonin';
import { naveRidge, towerEave, towerPeak } from '../../src/data/antoninRoof.json';

it('sv. Antonín dodrží kóty IPR pro výšku věží i lodi v detailu, na pochozí střeše a v dálce', () => {
  const parts = decodeTile(readFileSync('public/data/world/t_1_-3.bin')).buildings.filter(b => isAntonin(b.id));
  expect(parts).toHaveLength(3);
  let triangles = 0;
  for (const rec of parts) {
    const info = { rec, base: 13.6, top: 13.6 + rec.h };
    const near = buildTileQuadrants([info], () => false, 750, -1250).find(Boolean)!;
    const far = buildLodGeometry(simplifyLodList([{ b: rec, base: info.base, tx: 1, tz: -3 }], 500))!;
    triangles += near.index.length / 3;
    expect(far.index.length).toBeLessThan(near.index.length);
    for (const p of [near.position, far.position, buildWalkableRoofSupport(info)!]) {
      const ys = p.filter((_, i) => i % 3 === 1);
      const expected = rec.id === ANTONIN_NAVE ? naveRidge : towerPeak;
      expect(Math.max(...ys) - info.base).toBeCloseTo(expected);
      if (rec.id !== ANTONIN_NAVE) {
        expect(ys.some(y => Math.abs(y - info.base - towerEave) < .001)).toBe(true);
        const tips = new Set<number>();
        for (let i = 0; i < p.length; i += 3)
          if (Math.abs(p[i + 1] - info.base - towerEave - 4.9) < .001) tips.add(p[i]);
        expect(tips.size).toBe(4);
      }
    }
  }
  expect(triangles).toBeLessThanOrEqual(6000);
});

it('chodec vystoupá všemi třemi oblouky, vrátí se a neprojde sloupem', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_1_-3.bin'));
  const data = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const heightAt = (x: number,z: number) => sampleHeight(data,x,z);
  const rec = tile.buildings.find(b => b.id === ANTONIN_NAVE)!;
  const base = Math.min(...Array.from({ length: rec.p.length/2 }, (_,i) => heightAt(rec.p[2*i],rec.p[2*i+1])));
  const terrain = { bbox: { minX: 500, minZ: -1500, maxX: 1000, maxZ: -1000 }, heightAt, water: { pool: () => 0, levels: [0] } };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  collision.addTile('antonin', [{ rec, base, top: base+rec.h } as never], []);
  for (const s of [-2.55,0,2.55]) {
    let y = heightAt(...portalPoint(s,6));
    for (let i=0;i<=200;i++) {
      const [x,z] = portalPoint(s,1+Math.abs(100-i)*.05);
      const next = collision.groundAt(x,z,y).y;
      expect(Math.abs(next-y)).toBeLessThan(.25);
      expect(collision.resolve(x,z,.35,next).hit).toBe(false);
      if (i===100) expect(next-base).toBeCloseTo(landing);
      y = next;
    }
  }
  for (const sign of [-1,1]) {
    let blocked = false;
    let y = heightAt(...portalPoint(sign*4.8,1.4));
    for (let i=0;i<20;i++) {
      const s = sign*(4.8-i*.05);
      const [x,z] = portalPoint(s,1.4);
      if (collision.resolve(x,z,.35,y).hit) { blocked = true; break; }
      y = collision.groundAt(x,z,y).y;
      expect(Math.abs(s)).toBeGreaterThan(4.1);
    }
    expect(blocked).toBe(true);
  }
  for (const s of pillars) expect(collision.resolve(...portalPoint(s,porch+.22),.35,base+landing).hit).toBe(true);
});
