import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
const world = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
const water = new RiverMask(world.water, readRiver(), world.bbox);
const terrain = new Terrain(grid, world.bbox, water, 1);
const local = {
  ...world, bridgeRails: [],
  bridges: world.bridges.filter(w => w.name === 'Wilsonova' ||
    (w.t === 'primary_link' && w.p[0] > 1050 && w.p[0] < 1200 && w.p[1] > -200 && w.p[1] < 250)),
};
const bridges = new Bridges(local, terrain);
const collision = new Collision(terrain, bridges);
// Přejmenování jednoho ID v kopii vypne profil, ale obecné pásy zůstanou stejné.
const generic = new Bridges({ ...local, bridges: local.bridges.map(w => w.id === 8102866 ? { ...w, id: -1 } : w) }, terrain);

function hits(model: Bridges, x: number, z: number) {
  const mesh = model['batch'].mesh;
  const { index, attributes: { position } } = mesh.geometry;
  const ray = new Ray(new Vector3(x, 0, z), new Vector3(0, 1, 0));
  const result: number[] = [];
  for (const { fullId } of model['cells']) {
    const { indexStart, indexCount } = mesh.getGeometryRangeAt(fullId)!;
    const vertex = (i: number) => new Vector3().fromBufferAttribute(position, index!.getX(i));
    for (let i = indexStart; i < indexStart + indexCount; i += 3) {
      const hit = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), false, new Vector3());
      if (hit) result.push(hit.y);
    }
  }
  return result.sort((a, b) => a - b);
}

describe('Wilsonova nad Masarykovým nádražím', () => {
  it('ponechá pojmenované osy a použije horní profil místo propadu na terén', () => {
    expect(bridges.named).toHaveLength(5);
    for (const { pts, heights } of bridges.named) {
      heights.forEach((y, i) => {
        if (pts[2*i+1] > -292) expect(y).toBeCloseTo(bridges.deckAt(pts[2*i], pts[2*i+1])!, 4);
      });
    }
    for (const [x, z, bpv] of [[1173, -140, 201.74], [1182, -140, 201.74], [1166, 0, 204.98],
      [1156, 0, 203.13], [1185, 0, 203.79], [1143, 110, 207.17], [1121, 180, 208.3]]) {
      const y = bridges.deckAt(x, z)!;
      expect(y + terrain.waterLevelAsl).toBeCloseTo(bpv, 2);
      expect(y).toBeGreaterThan(generic.deckAt(x, z)! + 1);
    }
  });

  it('nechá dolní ulice pod jedinou deskou, včetně obou ramp', () => {
    for (const [x, z] of [[1177, -230], [1153, 22], [1171, 22], [1182, 22], [1145, 108]]) {
      const ground = terrain.heightAt(x, z);
      expect(collision.groundAt(x, z, ground)).toMatchObject({ y: ground, bridge: false });
      const deck = collision.groundAt(x, z);
      const surfaces = hits(bridges, x, z);
      expect(surfaces).toHaveLength(2);
      expect(surfaces[1]).toBeCloseTo(deck.y, 4);
      expect(surfaces[0] - ground).toBeGreaterThan(4);
      expect(deck.y - surfaces[0]).toBeCloseTo(1.4, 4);
    }
  });

  it('nezmění sever u Na Poříčí ani samostatnou jižní větev 172856037', () => {
    for (const [x, z] of [[1168, -366], [1177, -371], [1087.5, 202.6], [1059.8, 252.7]]) {
      expect(bridges.deckAt(x, z)).not.toBeNull();
      expect(bridges.deckAt(x, z)).toBe(generic.deckAt(x, z));
      expect(hits(bridges, x, z)).toEqual(hits(generic, x, z));
    }
  });

  it('při nevyhovujícím podjezdu nebo posunuté rampě obnoví i původní geometrii všech směrů', () => {
    const raised = Object.create(terrain) as Terrain;
    raised.heightAt = (x, z) => terrain.heightAt(x, z) + (x === 1177 && z === -230 ? 6 : 0);
    const shifted = local.bridges.map(w => {
      if (w.id !== 121249693) return w;
      const p = w.p.slice();
      p[2]++;
      return { ...w, p };
    });
    for (const fallback of [new Bridges(local, raised), new Bridges({ ...local, bridges: shifted }, terrain)]) {
      for (const [x, z] of [[1173, -140], [1150, 90], [1185, 0]]) {
        expect(fallback.deckAt(x, z)).toBe(generic.deckAt(x, z));
        expect(hits(fallback, x, z)).toEqual(hits(generic, x, z));
      }
      expect(fallback.walls).toEqual(generic.walls);
    }
  });
});
