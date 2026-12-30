import * as THREE from 'three';
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js';
import { afterEach, expect, it, vi } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import type { LoadedTile } from '../../src/world/WorldStream';
import { DogBatch } from '../../src/city/dogBatch';
import { StreetNameSigns } from '../../src/roads/StreetNameSigns';
import { TramOverhead } from '../../src/transit/tramOverhead';
import { StreetDetail } from '../../src/city/ultra/streetDetail';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { StreetFurniture } from '../../src/city/StreetFurniture';
import { vysehradRock } from '../../src/world/vysehradRock';
import supports from '../../src/transit/tramSupports.json';

afterEach(() => vi.unstubAllGlobals());

// Klíč programu, který by three pro objekt vybralo: stejná funkce jako při compile i při kreslení.
const programs = new (WebGLPrograms as any)(
  { getRenderTarget: () => null, state: { buffers: { depth: { getReversed: () => false } } }, outputColorSpace: THREE.SRGBColorSpace, toneMapping: THREE.NoToneMapping, shadowMap: { enabled: false, type: THREE.PCFShadowMap } },
  { get: () => null }, { has: () => false },
  { precision: 'highp', logarithmicDepthBuffer: false, getMaxPrecision: () => 'highp' },
  {}, { numPlanes: 0, numIntersection: 0 },
);
const lights = Object.fromEntries(['sun', 'directional', 'point', 'spot', 'spotLightMap', 'rectArea', 'hemi', 'sunShadowMap', 'directionalShadowMap', 'pointShadowMap', 'spotShadowMap', 'lightProbe'].map((k) => [k, []]));
const scene = new THREE.Scene();
const key = (o: THREE.Mesh): string => {
  const p = programs.getParameters(o.material, { ...lights, numSpotLightShadowsWithMaps: 0 }, [], scene, o, []);
  p.uniforms = {};
  return programs.getProgramCacheKey(p);
};

it('psi a vodítka: program z přípravy je stejný jako při kreslení, barvy začínají bíle', () => {
  const dogs = new DogBatch();
  const prepared = key(dogs.mesh);
  expect([...dogs.mesh.instanceColor!.array.slice(0, 6)]).toEqual([1, 1, 1, 1, 1, 1]);
  dogs.begin(); dogs.part(0, 0, 0, 1, 1, 1, 0, 0x804020); dogs.finish();
  expect(key(dogs.mesh)).toBe(prepared);
});

it('závěsy trolejí: program z přípravy je stejný jako při kreslení', () => {
  const mounts = supports as Record<string, number[]>, name = Object.keys(mounts).find((k) => !(mounts[k][8] & 1))!, [tx, tz] = name.split(',').map(Number), m = mounts[name];
  const tile = { key: name, tx, tz, data: { rails: [] } } as unknown as LoadedTile;
  const oh = new TramOverhead({
    terrain: { heightAt: () => 0 },
    collision: { groundAt: () => ({ y: 0 }) },
    world: { onTileLoaded: [], onTileUnloaded: [], forEachTile: (f: (t: LoadedTile) => void) => f(tile), tilesNear: () => [tile] },
  } as unknown as GameCtx);
  const poles = oh.group.getObjectByName('tram-wire-supports') as THREE.InstancedMesh;
  const prepared = key(poles);
  oh.update(new THREE.Vector3(tx * 500 + m[4] / 10, 2, tz * 500 + m[5] / 10));
  expect(poles.count).toBeGreaterThan(0);
  expect(key(poles)).toBe(prepared);
});

it('uliční cedule: prázdná geometrie má atributy tabulí a stejný program', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ width: 1 }), set: () => true }) }) });
  vi.stubGlobal('FontFace', class { load() { return new Promise(() => {}); } });
  const signs = new StreetNameSigns({ world: { base: { passages: [] } } } as unknown as GameCtx);
  const prepared = key(signs.mesh), names = Object.keys(signs.mesh.geometry.attributes).sort();
  expect(signs.mesh.visible).toBe(false);
  (signs as any).rebuild([{ x: 0, y: 3, z: 0, nx: 0, nz: 1, label: 'Na příkopě\nPraha 1' }]);
  expect(Object.keys(signs.mesh.geometry.attributes).sort()).toEqual(names);
  expect(key(signs.mesh)).toBe(prepared);
});

it('sklo přístřešku: přeloží se jednou, když je přístřešek v okolí, stejným programem jako při kreslení', () => {
  let near = false;
  const furniture = { forEachNear: (_x: number, _z: number, _r: number, f: (...a: unknown[]) => void) => { if (near) f('shelter', 0, 0, 0, 0); }, setDetail: () => {} };
  const lamps = { on: { value: 0 }, addMapLights: () => {}, removeMapLights: () => {} } as unknown as StreetLamps;
  const probes: THREE.Mesh[] = [];
  const detail = new StreetDetail(new THREE.Scene(), furniture as unknown as StreetFurniture, lamps, new THREE.Texture(), new THREE.Texture(), async (o) => { probes.push(o as THREE.Mesh); });
  const hooks = (detail as any).hooks.furnitureDetail;
  hooks.begin(0, 0); hooks.end();
  expect(probes).toHaveLength(0);
  near = true;
  hooks.begin(0, 0); hooks.end(); hooks.begin(0, 0); hooks.end();
  expect(probes).toHaveLength(1);
  const pane = new THREE.InstancedMesh(new THREE.PlaneGeometry(), probes[0].material, 8);
  expect(key(probes[0])).toBe(key(pane));
});

it('vyšehradská skála: program s kameny Ultra se přeloží před dohledem, jen jednou a jen po zapnutí', () => {
  const rock = vysehradRock(new Proxy({}, { get: () => () => 0 }) as unknown as Parameters<typeof vysehradRock>[0]);
  const plain = rock.material.customProgramCacheKey(), prepare = vi.fn();
  rock.setStone({} as Parameters<typeof rock.setStone>[0], prepare);
  expect(rock.material.customProgramCacheKey()).not.toBe(plain);
  rock.updateLod({ x: 0, y: 2, z: -500 }, null);
  expect(prepare).not.toHaveBeenCalled();
  rock.updateLod({ x: -353, y: 25, z: -200 }, null);
  rock.updateLod({ x: -353, y: 25, z: 100 }, null);
  expect(prepare).toHaveBeenCalledTimes(1);
  rock.setStone(undefined, prepare);
  rock.updateLod({ x: -353, y: 25, z: 2600 }, null);
  expect(prepare).toHaveBeenCalledTimes(1);
});
