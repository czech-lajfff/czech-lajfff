import { Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { KIND, type RoadGeo } from '../../src/roads/roadGeometry';
import type { LoadedTile } from '../../src/world/WorldStream';
import { Vineyards, vineGeometry, vineyardPathFaces, type Row } from '../../src/world/vineyards';

const row: Row = [0, 0, 20, 0];
const flat = () => 0;

function path(y: number, kind: number): RoadGeo {
  return {
    position: new Float32Array([8, y, -3, 10, y, -3, 10, y, 3, 8, y, 3]),
    index: new Uint32Array([0, 1, 2, 0, 2, 3]),
    road: Float32Array.from({ length: 16 }, (_, i) => i % 4 === 3 ? kind * 256 : 0),
    color: new Uint8Array(), lane: new Uint16Array(), mask: new Uint8Array(),
  };
}

describe('vinice u pochozích pásů', () => {
  it('po skoku kamery upřednostní blízkou vinici před rozestavěnou vzdálenou', () => {
    let ms = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => ++ms);
    try {
      const tile = (key: string, tx: number, x: number, size: number) => ({
        key, tx, tz: 0,
        data: { areas: [{ k: 'vineyard', p: [x, 0, x + size, 0, x + size, size, x, size] }] },
        render: { roads: [] },
      }) as unknown as LoadedTile;
      const far = tile('2,0', 2, 1000, 250), near = tile('0,0', 0, 0, 5);
      const ctx = {
        scene: new Scene(), terrain: { heightAt: flat },
        time: { date: new Date(2027, 0, 1), onDay: [] },
        world: {
          onTileLoaded: [], onTileRoads: [], onTileUnloaded: [],
          forEachTile(fn: (loaded: LoadedTile) => void) { fn(far); fn(near); },
        },
      } as unknown as GameCtx;
      const vineyards = new Vineyards(ctx);
      ms = 1000;
      vineyards.update(new Vector3(1003, 2, 2), 1);
      const camera = new Vector3(3, 2, 2);
      for (let frame = 0; frame < 80; frame++) vineyards.update(camera, 1);
      expect(vineyards.meshes.get(near.key)?.visible).toBe(true);
      expect(vineyards.meshes.has(far.key)).toBe(false);
    } finally {
      clock.mockRestore();
    }
  });

  it('dokončí dvě blízké vinice i při přecházení přes hranici jejich pořadí', () => {
    let ms = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => ms += 0.1);
    try {
      const tiles = [[0, 410, 490], [1, 520, 600]].map(([tx, x0, x1]) => ({
        key: `${tx},0`, tx, tz: 0,
        data: { areas: [{ k: 'vineyard', p: [x0, 0, x1, 0, x1, 24, x0, 24] }] },
        render: { roads: [] },
      }) as unknown as LoadedTile);
      const ctx = {
        scene: new Scene(), terrain: { heightAt: flat },
        time: { date: new Date(2027, 0, 1), onDay: [] },
        world: {
          onTileLoaded: [], onTileRoads: [], onTileUnloaded: [],
          forEachTile(fn: (loaded: LoadedTile) => void) { tiles.forEach(fn); },
        },
      } as unknown as GameCtx;
      const vineyards = new Vineyards(ctx);
      const camera = new Vector3(504, 2, 12);
      ms = 1000;
      for (let frame = 0; frame < 200; frame++) {
        ms += 16;
        camera.x = frame % 2 === 0 ? 504 : 506;
        vineyards.update(camera, 1);
      }
      expect(tiles.map(tile => vineyards.meshes.get(tile.key)?.visible)).toEqual([true, true]);
    } finally {
      clock.mockRestore();
    }
  });

  it('ořízne kůly i plochy výhonů přes cestu, zachová obě strany a nepřidá trojúhelníky', () => {
    const faces = vineyardPathFaces([path(0.18, KIND.footway)], [0, -1, 20, 1]);
    const before = vineGeometry([row], flat);
    const after = vineGeometry([row], flat, faces);
    const p = after.getAttribute('position'), v = after.getAttribute('vine');
    expect(faces).toHaveLength(2);
    expect(p.count).toBeLessThan(before.getAttribute('position').count);
    expect(p.getX(0)).toBe(0);
    for (let i = 0; i < p.count; i += 3) {
      const xs = [p.getX(i), p.getX(i + 1), p.getX(i + 2)];
      expect(Math.max(...xs) < 8 || Math.min(...xs) > 10).toBe(true);
    }
    const stakes = Array.from({ length: v.count }, (_, i) => i).filter(i => i % 6 === 0 && v.getY(i) === 4);
    expect(stakes.map(i => p.getX(i))).toContainEqual(expect.closeTo(7.7, 3));
    expect(stakes.map(i => p.getX(i))).toContainEqual(expect.closeTo(12.1, 3));
    expect(stakes).toHaveLength(8);
  });

  it('ponechá souvislou révu mimo pěší pás nebo v jiné výšce', () => {
    const faces = vineyardPathFaces([path(4, KIND.footway), path(0, KIND.stopline)], [0, -1, 20, 1]);
    const before = vineGeometry([row], flat), after = vineGeometry([row], flat, faces);
    expect(faces).toHaveLength(2);
    expect(after.getAttribute('position').array).toEqual(before.getAttribute('position').array);
  });
});
