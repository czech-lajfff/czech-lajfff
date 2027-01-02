import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';
import { resolveCapsule, sweepCapsule } from '../../src/vehicles/vehicleCollision';
import { okruhMastTop } from '../../src/world/highDecks';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { builtSolidParapets } from '../lib/solid-parapets';

let world: Awaited<ReturnType<typeof builtSolidParapets>>;
beforeAll(async () => { world = await builtSolidParapets(); }, 60_000);

describe('most okruhu nad Plzeňskou', () => {
  it('nad tramvajovými kolejemi a ulicí zůstává aspoň 4,5 m i pod deskou 1,4 m', () => {
    const { bridges, terrain } = world;
    for (const [x, z] of [[-1649.5, 1727], [-1650, 1736], [-1643, 1727], [-1629.7, 1733.7], [-1626.6, 1734.6]]) {
      expect(bridges.deckAt(x, z)! - 1.4 - terrain.heightAt(x, z)).toBeGreaterThan(4.5);
    }
  });

  it('konce nájezdů dosedají na zem bez schodu', () => {
    const { bridges, terrain } = world;
    for (const [x, z] of [[-1654, 1660], [-1640.4, 1655.4], [-1700, 1779], [-1503.5, 1640.2]]) {
      expect(Math.abs(bridges.deckAt(x, z)! - terrain.heightAt(x, z)), `${x}, ${z}`).toBeLessThan(0.05);
    }
  });

  it('na severním nájezdu není mezi zemí a deskou schod', () => {
    const { bridges, terrain } = world;
    for (const x of [-1654, -1652]) {
      const floor = (z: number) => Math.max(terrain.heightAt(x, z), bridges.deckAt(x, z) ?? -1e9);
      for (let z = 1657; z < 1664; z += 0.5) expect(Math.abs(floor(z + 0.5) - floor(z)), `${x}, ${z}`).toBeLessThan(0.1);
    }
  });

  it('parapet u odbočení na Kartouzskou nemá štěrbinu', () => {
    const { bridges } = world;
    bridges.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    // paprsky kolmo na parapet od východu ve třetinách jeho výšky
    for (let z = 1723.6; z < 1725.6; z += 0.05) for (const up of [0.5, 0.85]) {
      const y = bridges.deckAt(-1620.7, z, undefined, 120699288)! + up;
      ray.set(new THREE.Vector3(-1618, y, z), new THREE.Vector3(-1, 0, 0));
      const hit = ray.intersectObject(bridges.group, true)[0];
      expect(hit?.point.x, `z ${z.toFixed(2)}`).toBeLessThan(-1620.3);
      expect(hit!.point.x, `z ${z.toFixed(2)}`).toBeGreaterThan(-1621.4);
    }
  });

  it('v lomech sjezdu na Kartouzskou se oba díly parapetu potkají', () => {
    const { bridges } = world;
    bridges.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    for (const [x, z, vx, vz, off] of [
      [-1618.75, 1704.54, -.86, -.51, .5],
      [-1611.24, 1695.45, -.77, -.64, .5],
      [-1589.83, 1677.91, -.60, -.80, .5],
    ]) {
      const y = bridges.deckAt(x, z, undefined, 36580954)! + off;
      expect(y).toBeGreaterThan(20);
      ray.set(new THREE.Vector3(x + vx * 1.5, y, z + vz * 1.5), new THREE.Vector3(-vx, 0, -vz).normalize());
      const hit = ray.intersectObject(bridges.group, true)[0];
      expect(hit?.distance ?? Infinity, `${x}, ${z}`).toBeLessThan(1.7);
    }
  });

  it('zábradlí u paty sjezdu na Kartouzskou zastaví auto od pádu výš než obrubník, ústí a sjezd zůstávají volné', () => {
    const { bridges, terrain } = world;
    const collision = new Collision(terrain, bridges, [], [], []);
    const floor = (x: number, z: number) => Math.max(terrain.heightAt(x, z), bridges.deckAt(x, z, undefined, 36580954) ?? -1e9);
    const hit = (x: number, z: number, y: number) => collision.resolve(x, z, .9, y + .2, 1.5).hit;
    // osa sjezdu od paty vzhůru; zábradlí stojí 3,25 m na obě strany
    const axis = [[-1503, 1640], [-1518, 1647], [-1533, 1654], [-1549, 1662]];
    let checked = 0;
    for (let i = 1; i < axis.length; i++) {
      const [ax, az] = axis[i - 1], [bx, bz] = axis[i], l = Math.hypot(bx - ax, bz - az), nx = (bz - az) / l, nz = -(bx - ax) / l;
      for (let t = 0; t < 1; t += .05) {
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t, h = floor(x, z);
        for (const o of [-1.8, 0, 1.8]) expect(hit(x + nx * o, z + nz * o, h), `pruh ${x.toFixed(1)} ${o}`).toBe(false);
        for (const side of [1, -1]) {
          const px = x + nx * side * 3.25, pz = z + nz * side * 3.25;
          if (h - terrain.heightAt(x + nx * side * 3.85, z + nz * side * 3.85) < .35) continue;
          checked++;
          expect(hit(px, pz, h), `sjezd ${x.toFixed(1)} strana ${side}`).toBe(true);
          if (h - terrain.heightAt(px, pz) < 1.4) expect(hit(px, pz, terrain.heightAt(px, pz)), `ze země ${x.toFixed(1)} strana ${side}`).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(60);
    // nejnižší konec: auto kolmo od osy přes okraj neprojede (dřív sjelo po zarážce na její konec a spadlo)
    const dim = { halfLength: 1.35, radius: .9, height: 1, mass: 1000 }, heading = Math.atan2(.423, .906);
    let x = -1506.8, z = 1641.8, y = floor(x, z);
    for (let i = 0; i < 120; i++) {
      const end = { x: x + Math.sin(heading) * .2, z: z + Math.cos(heading) * .2, heading };
      const car = { ...dim, base: y + .5 }, segs = collision.vehicleSegmentsNear(x, z, 4, y + .5, 2);
      const swept = sweepCapsule({ x, z, heading }, end, car, segs);
      ({ x, z } = resolveCapsule({ ...car, x: swept.x, z: swept.z, heading }, segs, [], [], 8));
      y = collision.groundAt(x, z, y + .6).y;
    }
    expect((x + 1506.8) * .423 + (z - 1641.8) * .906).toBeLessThan(1.2);
  });

  it('uzel mimo mřížku se nepřelije do sousedního řádku', () => {
    const grid = { x0: -1650, z0: 1650, cell: 10, nx: 3, nz: 3, heights: new Float32Array(9), waterLevelAsl: 185.1 };
    fitStartTerrain(grid, { water: [], bridges: [] }, []);
    expect(grid.heights[2]).toBe(0);
    expect(grid.heights[0]).toBeCloseTo(209.85 - 185.1, 3);
  });

  it('posunutá mřížka nepřevezme žádný uzel', () => {
    const grid = { x0: -1655, z0: 1655, cell: 10, nx: 3, nz: 3, heights: new Float32Array(9), waterLevelAsl: 185.1 };
    fitStartTerrain(grid, { water: [], bridges: [] }, []);
    expect([...grid.heights]).toEqual(Array(9).fill(0));
  });

  it('stožáry troleje pod mostem končí pod deskou', () => {
    const { bridges, terrain } = world;
    for (const [x, z] of [[-1624.6, 1750.9], [-1647.7, 1714.9]]) {
      const y = okruhMastTop((id) => bridges.deckAt(x, z, undefined, id), terrain.heightAt(x, z), terrain.heightAt(x, z) + 6.65);
      expect(y).toBeLessThanOrEqual(bridges.deckAt(x, z)! - 1.4 + 1e-6);
      expect(y - terrain.heightAt(x, z)).toBeGreaterThan(5);
    }
  });
});
