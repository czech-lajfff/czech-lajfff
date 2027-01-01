import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { ColorBatch } from '../../src/world/colorBatch';
import { createLandmarks } from '../../src/world/Landmarks';
import { TOWERS } from '../../src/world/landmarkRules';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
const terrain = new Terrain(dmr, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain);

function setup(key: string) {
  const site = TOWERS.find((t) => t.key === key)!, [x, z] = site.c;
  const collision = new Collision(terrain, bridges);
  const tx = Math.floor(x / 500), tz = Math.floor(z / 500), tile = decodeTile(data(`world/t_${tx}_${tz}.bin`));
  const infos = tile.buildings.map((rec) => {
    let y = Infinity;
    for (let i = 0; i < rec.p.length; i += 2) y = Math.min(y, sampleHeight(dmr, rec.p[i], rec.p[i + 1]));
    return { rec, base: y + (rec.minH ?? 0), top: y + rec.h };
  });
  collision.addTile(`${tx},${tz}`, infos, tile.roads);
  const buildings = { infosNear: (px: number, pz: number, r: number) => infos.filter((i) => Math.abs(i.rec.p[0] - px) <= r && Math.abs(i.rec.p[1] - pz) <= r) };
  const scene = new THREE.Scene();
  const landmarks = createLandmarks(scene, collision, buildings as never, bridges, false);
  landmarks.placePending({ isAreaLoaded: (px: number, pz: number) => px === x && pz === z, tilesNear: () => [] } as never, false);
  return { scene, collision, landmarks, x, z };
}

describe('stavba modelové památky na dva kroky', () => {
  const count = (o: THREE.Object3D) => { let n = 0; o.traverse(() => n++); return n; };

  it('první krok nic nezveřejní, zahození uvolní modely a druhý krok památku postaví', () => {
    const { scene, collision, landmarks, x, z } = setup('rudolfinum');
    const y = () => collision.groundAt(x, z).y + 0.5;
    const before = count(scene);
    const dispose = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    landmarks.placeReady(0);
    expect(count(scene)).toBe(before);
    expect(collision.inside(x, z, y())).toBe(false);
    const own = dispose.mock.calls.length;
    landmarks.dropPartial();
    expect(dispose.mock.calls.length - own).toBeGreaterThan(100);
    dispose.mockRestore();
    landmarks.placeReady(0);
    expect(collision.inside(x, z, y())).toBe(false);
    landmarks.placeReady(0);
    expect(collision.inside(x, z, y())).toBe(true);
  });

  it('přesun postaví rozpracovanou hned', () => {
    const { collision, landmarks, x, z } = setup('rudolfinum');
    landmarks.placeReady(0);
    landmarks.placeNear(x, z);
    expect(collision.inside(x, z, collision.groundAt(x, z).y + 0.5)).toBe(true);
  });

  type Counts = { instances: number; geometries: number; vertices: number; indices: number; dead: number[] };
  const fail = [
    ['před vytvořením instance', ColorBatch.prototype, 'addInstance'],
    ['při vložení geometrie', THREE.BatchedMesh.prototype, 'addGeometry'],
  ] as const;

  it.each(fail)('chyba %s nenechá nic ve scéně, dávkách ani kolizích a počty dávek sedí', (_, proto, method) => {
    const { scene, collision, landmarks, x, z } = setup('rudolfinum');
    landmarks.placeReady(0);
    const batches = () => landmarks.batches.all.map((b) => {
      const c = b as unknown as Counts;
      return { count: c.instances, real: b.mesh.instanceCount, geometries: c.geometries, vertices: c.vertices - c.dead[0], indices: c.indices - c.dead[1] };
    });
    const state = () => ({ scene: count(scene), batches: batches(), lod: landmarks.batches.withLod.length, box: collision.modelBoxes.get('rudolfinum') });
    const before = state();
    const target = proto as unknown as Record<string, (...args: unknown[]) => unknown>, original = target[method];
    let left = 2;
    vi.spyOn(target, method).mockImplementation(function (this: unknown, ...args: unknown[]) {
      if (!left--) throw new Error('dávka plná');
      return original.apply(this, args);
    });
    expect(() => landmarks.placeReady(0)).toThrow('dávka plná');
    vi.restoreAllMocks();
    expect(state()).toEqual(before);
    expect(collision.inside(x, z, collision.groundAt(x, z).y + 0.5)).toBe(false);
  });
});
