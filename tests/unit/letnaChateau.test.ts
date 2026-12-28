import { NIGHT_MODEL_PANE } from '../../src/world/shopRooms';
import { PASSAGE_PLASTER } from '../../src/world/passageShape';
import { letnaPoint as pt } from '../../src/world/letnaSteps';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { shopSigns } from '../../src/world/shopSignLayout';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { packWalkableRoofFaces, buildingStyle, buildLodGeometry, buildTileQuadrants, buildWalkableRoofSupport, simplifyLodList } from '../../src/world/buildingGeometry';

function building(z: number, id: number) {
  const tile = decodeTile(Uint8Array.from(readFileSync(`public/data/world/t_0_${z}.bin`)).buffer);
  return tile.buildings.find(b => b.id === id)!;
}

it('vyhlídka Letenského zámečku vystupuje nad štít i v přehledu', () => {
  const rec = building(-2, 25401471), base = 40;
  const info = { rec, base, top: base + rec.h };
  const near = buildTileQuadrants([info], () => false, 0, 0).find(Boolean)!;
  const far = buildLodGeometry(simplifyLodList([{ b: rec, base, tx: 0, tz: -2 }], 400))!;
  for (const points of [near.position, far.position, buildWalkableRoofSupport(info)!]) {
    const heights = points.filter((_, i) => i % 3 === 1);
    expect(Math.max(...heights)).toBeCloseTo(base + 15.59);
    expect(heights.some(y => Math.abs(y - base - 12.88) < .001)).toBe(true);
  }
  expect(near.extra.every((v, i) => near.extra[i - i % 4 + 2] === NIGHT_MODEL_PANE || v === [...PASSAGE_PLASTER, 0, 0][i % 4])).toBe(true);
  expect(far.extra.every((v, i) => v === [0, -2, 1, 0][i % 4])).toBe(true);
  expect(far.index.length).toBeLessThan(near.index.length);
});

it('barvu cihel muzea nepřebírají ostatní domy s týmž odstínem OSM', () => {
  const museum = building(-3, 25456828);
  expect(museum.c).toBe('firebrick');
  expect(buildingStyle(museum).facade).toBe('#95654e');
  expect(buildingStyle({ ...museum, id: 1 }).facade).not.toBe('#95654e');
});

it('před lodžií nezůstane viset generická cedule restaurace', () => {
  const rec = building(-2, 25401471);
  const signPois = new Map([[10, [{ x: 309, z: -979, k: 'restaurant' }]]]);
  expect(shopSigns([{ rec, base: 40, top: 47.6, signPois }], () => false)).toEqual([]);
});

it('obě ramena schodiště vedou od terénu k lodžii', () => {
  const rec = building(-2, 25401471);
  const data = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const heightAt = (x: number,z: number) => sampleHeight(data,x,z);
  let base = Infinity;
  for (let i=0;i<rec.p.length;i+=2) base = Math.min(base,heightAt(rec.p[i],rec.p[i+1]));

  const terrain = { bbox: { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 }, heightAt, water: { pool: () => 0, levels: [0] } };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  const info = { rec, base, top: base+rec.h };
  collision.addTile('0,-2', [info as never], [], packWalkableRoofFaces([info]));
  for (const sign of [-1,1]) {
    for (let k=0;k<=20;k++) {
      const edge = pt(3.13+sign*(1.8+k*.29),7.17);
      const y = base+3.55-k*.1775;
      expect(Math.abs(collision.groundAt(...edge,y).y-y)).toBeLessThan(.25);
    }
    const path = Array.from({ length: 83 }, (_,i) => pt(3.13+sign*(8.2-i*.1),7.17));
    for (let i=1;i<=41;i++) path.push(pt(3.13,7.17-i*.1));
    let y = heightAt(...path[0]);
    for (const [x,z] of [...path,...path.slice().reverse()]) {
      const next = collision.groundAt(x,z,y).y;
      expect(Math.abs(next-y), String([sign,x,z,y,next])).toBeLessThan(.25);
      expect(collision.resolve(x,z,.35,next).hit,String([sign,x,z,next-base])).toBe(false);
      expect(collision.inside(x,z,next+.5)).toBe(false);
      if (Math.hypot(x-path.at(-1)![0],z-path.at(-1)![1]) < .02) expect(next-base).toBeCloseTo(3.55);
      y = next;
    }
  }
  // Vnější půlkruh arkýře včetně rohu bývalé kvádrové kolize.
  expect(collision.resolve(...pt(-14.4,2.1),.35,base).hit).toBe(false);
  for (let i=-11;i<=11;i++) {
    const angle = Math.PI*i/24;
    for (const r of [2.6,3.31]) {
      const [x,z] = pt(-11.67-r*Math.cos(angle),-.32+r*Math.sin(angle));
      expect(collision.inside(x,z,base+.5)).toBe(r<3);
      expect(collision.resolve(x,z,.35,base).hit).toBe(r<3);
    }
  }
  collision.removeTile('0,-2');
  const foot = pt(3.13,7.17);
  expect(collision.groundAt(...foot,base+3.55).y).toBeCloseTo(heightAt(...foot));
});
