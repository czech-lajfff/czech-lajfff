import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { JOINT_IDS } from '../../src/world/highDecks';
import { walker } from '../lib/bridgeWalk';
import { builtSolidParapets } from '../lib/solid-parapets';

// Podjezdy pod Jižní spojkou u Spořilovské a pod železnicí ve V Korytech: světlá výška a průjezd.
const bytes = (file: string) => new Uint8Array(readFileSync('public/data/world/' + file)).buffer;
/** Model autobusu je vysoký 3,05 m (transit/models.ts). */
const BUS = 3.1;
const ROADS = [
  { tile: 't_8_8.bin', id: 160662431, x: 4064.6, z: 4104.2, r: 30 },
  { tile: 't_8_8.bin', id: 17169157, x: 4072, z: 4118, r: 20 },
  { tile: 't_8_8.bin', id: 17169155, x: 4080.5, z: 4093, r: 25 },
  { tile: 't_8_8.bin', id: 213905125, x: 4067, z: 4113, r: 20 },
  { tile: 't_10_5.bin', id: 143766489, x: 5237.3, z: 2836.3, r: 30 },
];

describe('podjezdy Spořilovská a V Korytech', () => {
  const built = builtSolidParapets();
  const base = decodeBase(bytes('base.bin'));

  for (const road of ROADS) {
    it(`${road.id}: pod mostem projde autobus i chodec oběma směry`, { timeout: 120_000 }, async () => {
      const { bridges, terrain } = await built;
      bridges.group.updateMatrixWorld(true);
      const collision = new Collision(terrain, bridges, [], [], []), ray = new THREE.Raycaster(), up = new THREE.Vector3(0, 1, 0);
      const { p, w } = decodeTile(bytes(road.tile)).roads.find((r) => r.id === road.id)!;
      const axis: [number, number][] = [];
      let low = Infinity, under = 0;
      for (let i = 2; i < p.length; i += 2) {
        const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, length = Math.hypot(dx, dz);
        for (let d = 0; d < length; d += .5) {
          const cx = ax + dx * d / length, cz = az + dz * d / length;
          if (Math.hypot(cx - road.x, cz - road.z) > road.r) continue;
          axis.push([cx, cz]);
          for (const o of [-.35, 0, .35]) {
            const x = cx - dz / length * o * w, z = cz + dx / length * o * w, y = terrain.heightAt(x, z);
            ray.set(new THREE.Vector3(x, y + .3, z), up);
            const hit = ray.intersectObject(bridges.group, true)[0];
            if (!hit || hit.point.y - y > 9) continue;
            under++;
            low = Math.min(low, hit.point.y - y);
          }
        }
      }
      expect(under).toBeGreaterThan(10);
      expect(low).toBeGreaterThan(BUS);
      for (const route of [axis, axis.slice().reverse()]) {
        // Kolize auta (šířka 2,5 m, vršek jako u autobusu) ani chodec po cestě nikde nenarazí.
        for (const [x, z] of route) {
          expect(collision.resolve(x, z, 1.25, terrain.heightAt(x, z), BUS).hit, `auto ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeFalsy();
        }
        const player = walker(collision), [sx, sz] = route[0], [ex, ez] = route[route.length - 1];
        player.spawn(sx, sz, 0, terrain.heightAt(sx, sz));
        let next = 1;
        for (let step = 0; step < 900 && next < route.length; step++) {
          if (Math.hypot(route[next][0] - player.pos.x, route[next][1] - player.pos.z) < .4) { next++; continue; }
          player.update(.05, Math.atan2(route[next][0] - player.pos.x, route[next][1] - player.pos.z));
          expect(player.pos.y - terrain.heightAt(player.pos.x, player.pos.z), 'chodec zůstal na silnici').toBeLessThan(1);
        }
        expect(Math.hypot(ex - player.pos.x, ez - player.pos.z)).toBeLessThan(1);
      }
    });
  }

  it('na zvednutých mostech není schod ani hrb: sklon po ose nejvýš 6 %, v uzlu a na koncích bez skoku', async () => {
    const { bridges, terrain } = await built;
    for (const id of [1240416828, ...JOINT_IDS]) {
      const { p } = base.bridges.find((b) => b.id === id)!;
      let y = bridges.deckAt(p[0], p[1], undefined, id)!, worst = 0;
      for (let i = 2; i < p.length; i += 2) {
        const ax = p[i - 2], az = p[i - 1], length = Math.hypot(p[i] - ax, p[i + 1] - az), n = Math.ceil(length);
        for (let k = 1; k <= n; k++) {
          const next = bridges.deckAt(ax + (p[i] - ax) * k / n, az + (p[i + 1] - az) * k / n, undefined, id)!;
          worst = Math.max(worst, Math.abs(next - y) / (length / n));
          y = next;
        }
      }
      expect(worst, `${id}`).toBeLessThan(.06);
    }
    const node = JOINT_IDS.map((id) => bridges.deckAt(4082.4, 4106.1, undefined, id)!);
    expect(Math.max(...node) - Math.min(...node)).toBeLessThan(.05);
    // Vzdálené konce sedí na stejné zemi jako dřív (nejvýš 0,6 m nad terénem).
    for (const [id, x, z] of [[1240416828, 4089, 4069.2], [1240416828, 4046.1, 4127.6], [1320073815, 4054.5, 4140.9], [892766996, 4098, 4083.2], [495684637, 4100.9, 4087.8]]) {
      expect(bridges.deckAt(x, z, undefined, id)! - terrain.heightAt(x, z), `${id}`).toBeLessThan(.6);
    }
  });

  it('kolem uzlu nevznikne mezi sousedními pásy schod ani štěrbina', async () => {
    const { bridges } = await built;
    let worst = 0;
    // Síť po 0,5 m přes desky kolem uzlu: sousední body na desce se liší nejvýš o obrubník.
    for (let x = 4072.4; x <= 4092.4; x += .5) for (let z = 4096.1; z <= 4116.1; z += .5) {
      const y = bridges.deckAt(x, z);
      if (y === null) continue;
      for (const [nx, nz] of [[x + .5, z], [x, z + .5]]) {
        const next = bridges.deckAt(nx, nz);
        if (next !== null) worst = Math.max(worst, Math.abs(next - y));
      }
    }
    expect(worst).toBeLessThan(.25);
    // Mezi spojovanými pásy v uzlu není díra.
    for (let dx = -3; dx <= 3; dx += .5) for (let dz = -3; dz <= 3; dz += .5) {
      if (Math.hypot(dx, dz) <= 3) expect(bridges.deckAt(4082.4 + dx, 4106.1 + dz), `${dx}, ${dz}`).not.toBeNull();
    }
  });

  it('V Korytech: koleje na všech čtyřech mostech zůstaly ve stejné výšce', async () => {
    const { bridges } = await built;
    for (const [id, y] of [[22822680, 49.29], [37854946, 50.45], [158876995, 50.08], [158876997, 50.42]]) {
      const { p } = base.bridgeRails.find((b) => b.id === id)!;
      expect(bridges.deckAt(p[2], p[3], undefined, id), `${id}`).toBeCloseTo(y, 1);
    }
  });
});
