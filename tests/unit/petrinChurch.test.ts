import { Collision } from '../../src/world/Collision';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sampleHeight } from '../../src/world/heightfield';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { PASSAGE_PLASTER } from '../../src/world/passageShape';
import { buildTileQuadrants, buildLodGeometry, buildWalkableRoofSupport, simplifyLodList } from '../../src/world/buildingGeometry';

it('sv. Vavřinec má i v dálce dvě věže a nižší kupoli, Kalvárie vlastní střechu', () => {
  const tile = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_-4_0.bin')).buffer);
  let triangles = 0;
  for (const id of [27581155, 27581157]) {
    const rec = tile.buildings.find(b => b.id === id)!;
    const info = { rec, base: 130, top: 130 + rec.h };
    const near = buildTileQuadrants([info], () => false, 0, 0).find(Boolean)!;
    triangles += near.index.length / 3;
    expect(near.extra.every((v, i) => i % 4 >= 2 || v === PASSAGE_PLASTER[i % 4])).toBe(true);
    expect(near.extra.some((v, i) => i % 4 === 3 && v > 1)).toBe(true);
    const list = simplifyLodList([{ b: rec, base: info.base, tx: -4, tz: 0 }], id === 27581155 ? 500 : 0);
    const far = buildLodGeometry(list)!;
    expect(far.extra.every((v, i) => v === [-4, 0, 1, 0][i % 4])).toBe(true);
    for (const { position } of [near, far]) {
      const highest = (x: number) => {
        let peak = -Infinity;
        for (let i = 0; i < position.length; i += 3) {
          if (Math.abs(position[i] - x) < 1) peak = Math.max(peak, position[i + 1] - info.base);
        }
        return peak;
      };
      if (id === 27581155) {
        expect(highest(-1809.2)).toBeCloseTo(24.5);
        expect(highest(-1799)).toBeCloseTo(24.5);
        expect(highest(-1803.45)).toBeCloseTo(22.95);
      } else expect(highest(-1779.3)).toBeCloseTo(11.8);
    }
    const support = buildWalkableRoofSupport(info)!;
    expect(Math.max(...support.filter((_, i) => i % 3 === 1)) - info.base)
      .toBeCloseTo(id === 27581155 ? 23.5 : 11.8);
  }
  expect(triangles).toBeLessThanOrEqual(2000);
});

it('sedlo lodi a valba křížení mají sklon podle rozpětí a převýšení', () => {
  const tile = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_-4_0.bin')).buffer);
  const rec = tile.buildings.find(b => b.id === 27581155)!;
  const roof = buildWalkableRoofSupport({ rec, base: 0, top: rec.h })!;
  const slopes: number[] = [];
  for (let i=0;i<roof.length;i+=9) {
    const [x,y,z,b,h,c,d,k,e] = roof.subarray(i,i+9);
    const low = Math.min(y,h,k), high = Math.max(y,h,k);
    if (!(Math.abs(low-8.65)<.001 && Math.abs(high-13.2)<.001) &&
        !(Math.abs(low-9.9)<.001 && Math.abs(high-14)<.001)) continue;
    const nx = (h-y)*(e-z)-(c-z)*(k-y), ny = (c-z)*(d-x)-(b-x)*(e-z);
    const nz = (b-x)*(k-y)-(h-y)*(d-x);
    slopes.push(Math.atan2(Math.hypot(nx,nz),Math.abs(ny)));
  }
  const spans = [5.9,5.9,5.9,5.9,4.36,4.36,3.96,3.96,3.96,3.96];
  expect(slopes).toHaveLength(spans.length);
  slopes.sort((a,b) => a-b).forEach((angle,i) =>
    expect(angle).toBeCloseTo(Math.atan((i<6 ? 4.1 : 4.55)/spans[i]),4));
});

it('pěší dojde až ke dveřím a obejde loď podél obou stěn', () => {
  const tile = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_-4_0.bin')).buffer);
  const rec = tile.buildings.find(b => b.id === 27581155)!;
  const data = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const heightAt = (x: number,z: number) => sampleHeight(data,x,z);
  let base = Infinity;
  for (let i=0;i<rec.p.length;i+=2) base = Math.min(base,heightAt(rec.p[i],rec.p[i+1]));
  const terrain = { bbox: { minX: -2000, minZ: 0, maxX: -1500, maxZ: 500 }, heightAt, water: { pool: () => 0, levels: [0] } };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  collision.addTile('church', [{ rec, base, top: base+rec.h } as never], []);
  function check(s: number,d: number,inside: boolean) {
    const x = -1803.6+(s+.1*d)/Math.hypot(1,.1), z = 491.8+(d-.1*s)/Math.hypot(1,.1);
    expect(collision.inside(x,z,base+.5)).toBe(inside);
    expect(collision.resolve(x,z,.35,base+.3).hit).toBe(inside);
  }
  check(0,-7.55,false);
  check(0,-7.05,true);
  check(-5.15,-6.8,true);
  for (const s of [-5.7,-5.15,-4.6]) {
    let y = base;
    for (let i=0;i<=80;i++) {
      const d = -7.25-Math.abs(40-i)*.05;
      check(s,d,false);
      const x = -1803.6+(s+.1*d)/Math.hypot(1,.1), z = 491.8+(d-.1*s)/Math.hypot(1,.1);
      const next = collision.groundAt(x,z,y).y;
      expect(Math.abs(next-y)).toBeLessThan(.25);
      if (i===40) expect(next-base).toBeCloseTo(.3);
      y = next;
    }
  }
  for (const sign of [-1,1]) {
    for (let i=0;i<=60;i++) {
      check(sign*(8+i*.1),-4.36,false);
      check(sign*(8+i*.1),4.36,false);
    }
    check(sign*9,-3.7,true);
  }
});
