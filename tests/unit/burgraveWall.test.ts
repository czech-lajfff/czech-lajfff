import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { BURGRAVE_WALL, burgraveSteps } from '../../src/world/burgraveWall';
import { buildLodGeometry, buildTileQuadrants, packWalkableRoofFaces } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';
import { sampleHeight, surfaceHeight } from '../../src/world/heightfield';
import { PASSAGE_PLASTER } from '../../src/world/passageShape';

const data = (file: string) => readFileSync('public/data/world/' + file + '.bin');
const rec = decodeTile(data('t_-3_-2')).buildings.find(b => b.id === BURGRAVE_WALL)!;
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const heightAt = (x: number, z: number) => sampleHeight(terrain, x, z);
const levels = Array.from({ length: rec.p.length/2 }, (_,i) => heightAt(rec.p[2*i], rec.p[2*i+1]));
const info = { rec, base: Math.min(...levels), top: Math.max(...levels) + rec.h };

it('Staré purkrabství má kamenný líc bez oken a zachovává kótu koruny', () => {
  const near = buildTileQuadrants([info], () => false, -3, -2).find(Boolean)!;
  const far = buildLodGeometry([{ b: rec, base: info.top - rec.h, tx: -3, tz: -2 }])!;
  expect(near.extra.every((v,i) => i%4 >= 2 || v === PASSAGE_PLASTER[i%4])).toBe(true);
  expect(far.extra.every((v,i) => v === [-3,-2,1,0][i%4])).toBe(true);
  for (const mesh of [near, far]) {
    expect(Math.max(...mesh.position.filter((_,i) => i%3 === 1))).toBeCloseTo(info.top);
    expect(mesh.index.length/3).toBeLessThan(600);
  }
});

it('stupně jsou přístupné ze dvora a zmizí po odebrání dlaždice', () => {
  const collision = new Collision({ bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt,
    water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
  collision.addTile('hrad', [info as never], [], packWalkableRoofFaces([info]));
  const mesh = buildTileQuadrants([info], () => false, -3, -2).find(Boolean)!;
  // Paprsek pod ochozem měří horní líc přímo v kreslené síti.
  const rendered = (x: number, z: number) => {
    const ray = new Ray(new Vector3(x, 64, z), new Vector3(0, -1, 0));
    const at = (i: number) => new Vector3().fromArray(mesh.position, mesh.index[i]*3);
    let top = -Infinity;
    for (let i=0; i<mesh.index.length; i+=3) {
      const hit = ray.intersectTriangle(at(i), at(i+1), at(i+2), true, new Vector3());
      if (hit) top = Math.max(top, hit.y);
    }
    return top;
  };
  expect(burgraveSteps).toHaveLength(16);
  const p = burgraveSteps[0].p, dx = p[4]-p[6], dz = p[5]-p[7], len = Math.hypot(dx,dz);
  // Od dlažby před nejnižším čelem až na podestu včetně klesající strany dvora.
  for (const shift of [-8, -5, -1.5, 0, 1.5, 3, 5, 6, 7, 8, 8.3]) {
    const x0 = (p[4]+p[6])/2 + shift*dx/len, z0 = (p[5]+p[7])/2 + shift*dz/len;
    const x = x0 - .3*dz/len, z = z0 + .3*dx/len;
    let y = heightAt(x,z);
    expect(collision.groundAt(x,z,y).y).toBeCloseTo(y);
    let entered = false;
    for (const [i, step] of burgraveSteps.entries()) {
      const d = .4*i+.1, sx = x0+d*dz/len, sz = z0-d*dx/len;
      const tread = rendered(sx,sz);
      expect(tread).toBeCloseTo(step.y, 4);
      const ground = surfaceHeight(terrain,sx,sz);
      const next = collision.feetAt(sx,sz,y);
      expect(collision.resolve(sx,sz,.35,next).hit).toBe(false);
      if (i >= 6 && Math.abs(shift) <= 1.5) expect(tread).toBeGreaterThan(ground+.03);
      if (tread > ground) {
        expect(tread-y).toBeLessThan(.25);
        expect(next).toBeCloseTo(tread, 4);
        entered = true;
      } else {
        expect(entered).toBe(false);
        expect(next).toBeCloseTo(heightAt(sx,sz), 1);
      }
      y = next;
    }
    expect(y).toBeCloseTo(burgraveSteps.at(-1)!.y);
  }
  const side = burgraveSteps.at(-1)!.p;
  const bx = (side[2]+side[4])/2+.1*dx/len, bz = (side[3]+side[5])/2+.1*dz/len;
  expect(collision.resolve(bx,bz,.35,heightAt(bx,bz)).hit).toBe(true);
  collision.removeTile('hrad');
  const q = burgraveSteps.at(-1)!.p, x = (q[4]+q[6])/2, z = (q[5]+q[7])/2 - .1;
  expect(collision.groundAt(x,z,burgraveSteps.at(-1)!.y).y).toBeCloseTo(heightAt(x,z));
});
