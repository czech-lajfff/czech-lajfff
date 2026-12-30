// Vyvýšené plochy po úpravě pásů se počítají po krocích: jeden za snímek, kolize dostane až celý výsledek.
import { Object3D, Vector3, BufferGeometry } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { RoadMeshes } from '../../src/roads/RoadMeshes';
import type { RaisedFaces } from '../../src/world/raisedRoads';
import type { StefanikSurface } from '../../src/world/stefanikSurface';
import type { LoadedTile, WorldStream } from '../../src/world/WorldStream';

vi.mock('../../src/roads/laneSymbols', () => ({ laneSymbols: () => ({ dispose() {} }) }));

const faces = { faces: new Float32Array(), index: new Int32Array() } as RaisedFaces;

function setup() {
  const tile = { key: '0,-2', rect: { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 }, data: { roads: [], areas: [] }, render: { roads: [null, null, null, null] } } as unknown as LoadedTile;
  const world = { onTileLoaded: [], onTileUnloaded: [], onTileRoads: [], forEachTile: () => {} } as unknown as WorldStream;
  const surface = Object.assign(new Object3D(), { geometry: new BufferGeometry() });
  surface.geometry.computeBoundingSphere();
  const stefanik = {
    mesh: surface, raised: null as Generator<void, RaisedFaces> | null,
    load(list: unknown[]) { this.raised = (function* () { yield; yield; return faces; })(); return [...list]; },
    unload() {}, setHigh() {},
  };
  const replaced = vi.fn();
  const held = new Set<string>();
  const meshes = new RoadMeshes(world, stefanik as unknown as StefanikSurface, undefined, replaced,
    (key, rect) => { if (rect) held.add(key); else held.delete(key); });
  return { meshes, replaced, tile, held, stefanik, load: () => world.onTileLoaded.forEach(fn => fn(tile)), unload: () => world.onTileUnloaded.forEach(fn => fn(tile)) };
}

describe('krokované vyvýšené plochy', () => {
  it('udělají jeden krok za snímek a předají se jednou, až jsou celé', () => {
    const { meshes, replaced, tile, load, held } = setup();
    load();
    expect(held.has('0,-2')).toBe(true);
    const frame = () => meshes.updateVisibility(new Vector3());
    frame(); frame();
    expect(replaced).not.toHaveBeenCalled();
    frame(); frame();
    expect(replaced).toHaveBeenCalledOnce();
    expect(replaced).toHaveBeenCalledWith(tile, faces);
    expect(held.size).toBe(0);
  });

  it('po odhození dlaždice se rozpočítaný výsledek zahodí', () => {
    const { meshes, replaced, load, unload, held } = setup();
    load();
    meshes.updateVisibility(new Vector3());
    unload();
    expect(held.size).toBe(0);
    for (let i = 0; i < 5; i++) meshes.updateVisibility(new Vector3());
    expect(replaced).not.toHaveBeenCalled();
  });

  it('když výpočet spadne, zámek zůstane a dlaždice ho při odhození pustí', () => {
    const { meshes, replaced, load, unload, held, stefanik } = setup();
    stefanik.load = function (list: unknown[]) { this.raised = (function* (): Generator<void, RaisedFaces> { throw new Error('zkouška'); })(); return [...list]; };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    load();
    for (let i = 0; i < 3; i++) meshes.updateVisibility(new Vector3());
    expect(warn).toHaveBeenCalledOnce();
    expect(replaced).not.toHaveBeenCalled();
    expect(held.has('0,-2')).toBe(true);
    unload();
    expect(held.size).toBe(0);
    warn.mockRestore();
  });
});
