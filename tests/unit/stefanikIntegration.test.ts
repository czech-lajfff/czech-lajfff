import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { KIND, roadGeoTransfer } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { stefanikAxis, stefanikProfile } from '../../src/world/stefanikProfile';
import { stefanikBasePaint, stefanikSurfaceIds } from '../../src/world/stefanikRoadSurface';
import { stefanikRoads, StefanikSurface } from '../../src/world/stefanikSurface';
import { RoadMeshes } from '../../src/roads/RoadMeshes';
import type { LoadedTile, WorldStream } from '../../src/world/WorldStream';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { raisedOf } from '../../src/world/raisedRoads';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
const world = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
const ids = stefanikSurfaceIds(world);
const local = { ...world, bridges: world.bridges.filter(w => ids.has(w.id)), bridgeRails: world.bridgeRails.filter(r => ids.has(r.id)) };
fitStartTerrain(grid, world);
levelStreetGround(grid);
const water = new RiverMask(world.water, readRiver(), world.bbox);
const terrain = new Terrain(grid, world.bbox, water, 1);
const bridges = new Bridges(local, terrain);
const collision = new Collision(terrain, bridges);
const { point } = stefanikAxis;
// nábřeží Edvarda Beneše před mostem stojí nad zemí, jeho výšku dodá dlaždice silnic
collision.setRaisedRoads('0,-2', raisedOf(new RoadIndex(readRoads('public/data/roads.bin')).build(decodeTile(read('world/t_0_-2.bin')), grid)), { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });

describe('Štefánikův most ve hře', () => {
  it('osadí jednu desku i bez IPR3 a detailní dlaždice, nápověda ponechá podjezd a řeku dole', () => {
    expect(bridges.stefanik?.ids.size).toBe(23);
    expect(bridges.named.filter(r => r.name === 'Štefánikův most')).toHaveLength(6);
    expect(bridges['grid'].size).toBe(0);
    const street = terrain.stefanikStreet(), profile = stefanikProfile({ waterLevelAsl: terrain.waterLevelAsl, heightAt: (x, z) => sampleHeight(street, x, z) });
    for (const u of [-10, -6, -1.5, 1.5, 6, 10]) {
      let y = terrain.heightAt(...point(-25, u));
      for (let s = -24; s <= 286; s++) {
        const p = point(s, u), floor = collision.groundAt(...p, y);
        const deck = profile.deckAt(...p);
        if (deck !== null && deck !== undefined) expect(floor.y).toBeCloseTo(deck, 9); else expect(floor.y).toBeGreaterThanOrEqual(terrain.heightAt(...p));
        expect(Math.abs(y - floor.y)).toBeLessThan(0.4);
        y = floor.y;
      }
    }
    for (const s of [28.7, 259.8]) {
      const p = point(s, 0), y = terrain.heightAt(...p);
      const low = collision.groundAt(...p, y);
      expect(low).toMatchObject({ bridge: false, water: false });
      expect(Math.abs(low.y - y)).toBeLessThan(0.05); // vozovka na břehu nad zemí
      expect(bridges.deckAt(...p)! - y).toBeGreaterThan(5);
    }
    const p = point(147.83, 1.82);
    expect(collision.groundAt(...p, terrain.waterLevelAt(...p))).toMatchObject({ bridge: false, water: true });
    expect(stefanikBasePaint(local, ids).rails).toHaveLength(12);
  });

  it('po změně měřítka a návratu nepřidává další záplatu a nemění dolní patro', () => {
    const p = point(259.8, 0), y = terrain.heightAt(...p);
    const cam = new Vector3(410, 15, -855);
    terrain.follow(cam);
    const first = terrain.mesh.geometry;
    const disposed = vi.fn();
    first.addEventListener('dispose', disposed);
    terrain.follow(cam);
    expect(terrain.mesh.geometry).toBe(first);
    terrain.setViewHeight(200);
    expect(disposed).toHaveBeenCalledOnce();
    terrain.follow(new Vector3(8000, 200, 0));
    terrain.setViewHeight(15);
    terrain.follow(cam);
    expect(terrain.mesh.geometry.drawRange.count).toBe(first.drawRange.count);
    expect(terrain.mesh.geometry.index!.count).toBe(first.index!.count);
    expect(terrain.heightAt(...p)).toBe(y);
  });

  it('po přenosu nahradí jen ověřené pásy; při neúplném vstupu neodebere nic', () => {
    const index = RoadIndex.decode(new Uint8Array(read('roads.bin')).buffer);
    const raw = index.build(decodeTile(read('world/t_0_-2.bin')), grid);
    const list = structuredClone(raw, { transfer: roadGeoTransfer(raw) });
    const deck = bridges.stefanik!;
    expect(stefanikRoads(deck, list.slice(1))).toBeNull();
    const detail = stefanikRoads(deck, list)!;
    expect(detail.paint.rails).toHaveLength(40);
    expect(detail.roads).toHaveLength(4);
    let tracks = 0, heads = 0;
    for (const [q, g] of detail.roads.entries()) {
      const src = list[q]!, { indices } = src.stefanik!;
      // Stejné indexy ostatních cest, včetně původních podjezdů.
      expect(g.index.subarray(0, indices).every((v, i) => src.index[i] === v)).toBe(true);
      for (let i = indices; i < g.index.length; i += 3) {
        const a = g.index[i], b = g.index[i+1], c = g.index[i+2];
        if (g.road[4*a+3] >> 8 !== KIND.tram) continue;
        const center = (k: number) => (g.position[3*a+k] + g.position[3*b+k] + g.position[3*c+k]) / 3;
        const y = bridges.stefanikDeckAt(center(0), center(2));
        // na desce jen pásky kolejnic těsně nad krytem, nikdy celý pás trati
        if (y !== null) {
          heads++;
          expect(center(1) - y).toBeGreaterThan(0.05);
          expect(center(1) - y).toBeLessThan(0.09);
          for (const v of [a, b, c]) expect(Math.abs(Math.abs(g.road[4*v]) - 0.7)).toBeLessThan(0.0701);
        } else tracks++;
      }
    }
    expect(tracks).toBeGreaterThan(0);
    expect(heads).toBeGreaterThan(400);
    expect(heads).toBeLessThan(4000);
  });

  it('z výšky, odkud se pásy silnic nekreslí, má kryt kolejnice malované', () => {
    const strokes = new Map<object, number>(); // tahy kolejnic (šířka hlavy) na každém plátně
    vi.stubGlobal('document', { createElement: () => {
      const canvas = { width: 0, height: 0, getContext: () => new Proxy({ lineWidth: 0 } as Record<string, unknown>, {
        get: (o, k) => k in o ? o[k as string] : () => { if (k === 'stroke' && o.lineWidth === 0.07) strokes.set(canvas, (strokes.get(canvas) ?? 0) + 1); },
      }) };
      return canvas;
    } });
    try {
      const surface = new StefanikSurface(bridges.stefanik!, local), world = { onTileLoaded: [], onTileUnloaded: [], forEachTile: () => {} };
      const meshes = new RoadMeshes(world as unknown as WorldStream, surface);
      const rails = () => strokes.get(surface.mesh.material.map!.image as object) ?? 0;
      const index = RoadIndex.decode(new Uint8Array(read('roads.bin')).buffer);
      meshes['setRoads']({ key: '0,-2' } as LoadedTile, index.build(decodeTile(read('world/t_0_-2.bin')), grid));
      const visible = () => meshes.group.children.filter((m) => m.name === 'roads:0,-2' && m.visible).length;
      const [x, z] = point(250, 0);
      meshes.updateVisibility(new Vector3(x, 20, z));
      expect([visible() > 0, rails()]).toEqual([true, 0]);
      meshes.updateVisibility(new Vector3(x, 170, z));
      expect([visible(), surface.mesh.visible, rails()]).toEqual([0, true, 3 * 40]); // tři výřezy atlasu
      meshes.updateVisibility(new Vector3(x, 20, z));
      expect([visible() > 0, rails()]).toEqual([true, 0]);
      meshes['removeTile']('0,-2');
      expect(rails()).toBe(3 * 12);
    } finally { vi.unstubAllGlobals(); }
  });

  it('při neúplné sestavě base ponechá původní desky i terén', () => {
    const t = new Terrain(grid, world.bbox, water, 1), base = t.mesh.geometry;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const old = new Bridges({ ...local, bridgeRails: local.bridgeRails.slice(1) }, t);
      expect(old.stefanik).toBeNull();
      expect(old.deckAt(...point(143, 0))).not.toBeNull();
      expect(t.mesh.geometry).toBe(base);
      expect(warn).toHaveBeenCalledOnce();
    } finally { warn.mockRestore(); }
  });
});
