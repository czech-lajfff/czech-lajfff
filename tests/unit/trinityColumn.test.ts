import { readFileSync } from 'node:fs';
import { Box3, Group, Mesh } from 'three';
import { expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';
import { pointInRing } from '../../src/core/util';
import { Collision } from '../../src/world/Collision';
import { LandmarkBatches } from '../../src/world/Landmarks';

const site = TOWERS.find(t => t.key === 'trinityColumn')!;
it('sloup na Malostranském náměstí nahrazuje všechny tři hranoly i blok v dálce', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_-3_-1.bin'));
  const lod = decodeLod(readFileSync('public/data/world/lod.bin'));
  for (const [parts, count] of [[tile.buildings,3],[lod.tiles.flatMap(t => t.buildings),1]] as const) {
    const old = parts.filter(b => site.ids.includes(b.id));
    expect(old.length).toBe(count);
    expect(old.every(isHiddenBuilding)).toBe(true);
  }
  expect(isHiddenBuilding({ id: 94117986, p: [0,0], h: 9.5 })).toBe(false);
});

it('sloup má dvacet metrů a ponechává prostor chodci i autu kolem stupňů', () => {
  const counts: number[] = [];
  for (const lod of [0,1,2]) {
    const k = new TowerKit();
    k.lod = lod;
    TOWER_MODELS.trinityColumn(k);
    let tris = 0;
    const bounds = new Box3();
    k.group.traverse(m => {
      if (!(m instanceof Mesh)) return;
      tris += (m.geometry.index?.count ?? m.geometry.attributes.position.count)/3;
      bounds.expandByObject(m,true);
    });
    counts.push(tris);
    expect(bounds.max.y).toBeGreaterThan(19.9);
    expect(bounds.max.y).toBeLessThan(20.3);
    expect(k.walls).toHaveLength(2);
    expect(pointInRing(0,0,k.walls[0].p)).toBe(true);
    for (const wall of k.walls) {
      for (let i=0;i<wall.p.length;i+=2) {
        expect(Math.abs(wall.p[i])).toBeLessThanOrEqual(3.9);
        expect(Math.abs(wall.p[i+1])).toBeLessThanOrEqual(3.4);
      }
    }
  }
  console.log('Sloup Nejsvětější Trojice', counts);
  expect(counts[0]).toBeLessThanOrEqual(2000);
  expect(counts[1]).toBeLessThan(counts[0]/2);
  expect(counts[2]).toBeLessThan(counts[1]/2);
});

it('chodec i auto obejdou každý roh a u paty je zastaví hrana stupně', () => {
  const terrain = { bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, heightAt: () => 0 };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  const k = new TowerKit();
  TOWER_MODELS.trinityColumn(k);
  for (const { p, top } of k.walls) {
    for (let i=0;i<p.length;i+=2) {
      const j = (i+2)%p.length;
      collision.addSeg({ ax:p[i], az:p[i+1], bx:p[j], bz:p[j+1], base:-3, top, id:-1 });
    }
  }
  for (const radius of [.35,1.1]) {
    expect(collision.resolve(0,3.45,radius,0).hit).toBe(true);
    for (let j=0;j<120;j++) {
      const a = j*Math.PI/60, r = 4.1+radius;
      expect(collision.resolve(r*Math.cos(a),r*Math.sin(a),radius,0).hit).toBe(false);
    }
  }
});

it('ve všech vzdálenostech využívá stávající matnou dávku památek', () => {
  const group = new Group();
  const batches = new LandmarkBatches(group, false, { eager: false });
  const neighbor = new TowerKit();
  neighbor.box(0,0,1,1,0,1,'#aaaaaa');
  batches.add(neighbor.group, []);
  const levels = [0,1,2].map(lod => {
    const k = new TowerKit();
    k.lod = lod;
    TOWER_MODELS.trinityColumn(k);
    return k.group;
  });
  const entry = batches.add(levels[0], levels.slice(1));
  expect(entry.parts.size).toBe(0);
  expect(entry.slots).toHaveLength(1);
  expect(entry.slots[0].inst).toHaveLength(3);
  for (const level of entry.slots[0].inst) expect(level?.batch).toBe(batches.matte);
  expect(group.children).toEqual([batches.matte.mesh]);
});
