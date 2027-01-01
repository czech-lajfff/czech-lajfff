import { deepStrictEqual } from 'node:assert';
import { readFileSync } from 'node:fs';
import { type Mesh, type MeshStandardMaterial, PerspectiveCamera, Scene, ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { StreetLamps } from '../../src/city/StreetLamps';
import type { GameCtx } from '../../src/core/ctx';
import { GameTime } from '../../src/core/GameTime';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { contactShade } from '../../src/vehicles/contactShade';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { parkedLook, parkedSupport, StreetParking } from '../../src/vehicles/StreetParking';
import { Bridges } from '../../src/world/Bridges';
import type { Collision } from '../../src/world/Collision';
import { Embankments, fitQuays } from '../../src/world/embankment';
import { RaisedRoads, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitSmichovQuayTerrain } from '../../src/world/smichovQuayProfile';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import type { LoadedTile, TileListener, WorldStream } from '../../src/world/WorldStream';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (f: string) => readFileSync('public/data/' + f);

describe('auta u nábřeží stojí na koruně zdi, na obyčejné ulici na terénu', () => {
  type Seats = { y: Float32Array; top: Float32Array; pitch: Float32Array; roll: Float32Array };
  // Společný terén určuje seznam případů. Všechny dlaždice se pak načtou
  // do jedné scény v pořadí, v jakém je vrací fitQuays.
  const base = decodeBase(read('world/base.bin')), data = decodeTerrain(read('terrain.bin'));
  fitSmichovQuayTerrain(data);
  const quays = fitQuays(data, base.water, base.bridges), keys = [...quays.tiles.keys()];
  levelStreetGround(data);
  const terrain = new Terrain(data, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain);
  function load() {
    const world = { base, onTileLoaded: [] as TileListener[], onTileUnloaded: [] as TileListener[], onParkingChanged: [] as TileListener[], forEachTile: () => {} };
    const roads = RoadIndex.decode(new Uint8Array(read('roads.bin')).buffer);
    const raised = new RaisedRoads();
    const collision = {
      terrain, bridges, groundAt: (x: number, z: number) => ({ y: terrain.heightAt(x, z) }),
      standAt: (x: number, z: number) => Math.max(terrain.heightAt(x, z), raised.at(x, z)),
      raisedRoadAt: () => -Infinity, onRaisedRoads: [] as ((key: string) => void)[],
      addSegs: vi.fn(), removeTile: vi.fn(),
      newCrowns: new Set<string>(), quayCrownAt: undefined as Collision['quayCrownAt'],
    };
    const camera = new PerspectiveCamera(), scene = new Scene(), parking = new StreetParking({ terrain, collision, scene, world, camera } as unknown as GameCtx, { version: 0, vehicles: [] });
    // jako ve hře: parkování se hlásí o dlaždici dřív než nábřeží
    const quay = new Embankments(world as unknown as WorldStream, scene, collision as unknown as Collision, { addFixed: vi.fn(), removeChunk: vi.fn() } as unknown as StreetLamps, new GameTime(), quays);
    const lists = new Map<string, Float32Array>();
    const { tiles } = parking as unknown as { tiles: Map<string, Seats> };
    let loaded = 0;
    function loadThrough(end: number) {
      for (; loaded < end; loaded++) {
        const key = keys[loaded];
        const data = decodeTile(read(`world/t_${key.replace(',', '_')}.bin`));
        const { cars } = data;
        // U Rašínova nábřeží leží parkovací pruh nad terénem. Opora kol
        // musí zahrnout skutečnou vozovku z workeru, stejně jako ve hře.
        if (key === '-2,3' || key === '-1,3') {
          const faces = raisedOf(roads.build(data, terrain.data));
          if (faces) raised.add(key, faces);
        }
        if (cars?.length) lists.set(key, cars);
        for (const load of world.onTileLoaded) load({ key, data } as unknown as LoadedTile);
      }
    }
    return { terrain, parking, quay, collision, camera, lists, tiles, loadThrough };
  }
  let scene: ReturnType<typeof load>;
  const city = () => scene ??= load();

  // Stejné pořadí při načítání i při volání posluchačů. Posazení přijde až po poslední dlaždici.
  it('připraví terén s dlaždicemi nábřeží', () => {
    expect(keys).toContain('0,-2');
  });
  it.each(keys.map((key, index) => ({ key, index })))('načte parkování před nábřežím na $key', ({ key, index }) => {
    const { loadThrough, tiles, lists } = city();
    loadThrough(index + 1);
    if (lists.has(key)) expect(tiles.has(`park:${key}`)).toBe(true);
  });

  function seatCars() {
    const { parking, collision, lists, tiles, loadThrough } = city();
    loadThrough(keys.length);
    collision.addSegs.mockClear();
    parking.update(false);
    const land = collision.standAt;
    const onCrown: { x: number; z: number; y: number }[] = [];
    let raised = 0, plain = 0, worst = 0, before = 0;
    for (const [key, cars] of lists) for (let i = 0; i < cars.length; i += 3) {
      const [x, z, h] = cars.subarray(i, i + 3), spec = BODY_SPECS[parkedLook(x, z).body], tile = tiles.get(`park:${key}`)!, k = i / 3, flat = parkedSupport(land, x, z, h, spec);
      // posazení na nakreslený povrch se počítá až v dosahu kamery
      (parking as unknown as { seat(t: Seats, i: number): void }).seat(tile, i);
      const wheels = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => ({ u: u * spec.track, v: v * spec.axleZ })).map(({ u, v }) => ({
        u, v, x: x + u * Math.cos(h) + v * Math.sin(h), z: z - u * Math.sin(h) + v * Math.cos(h),
      }));
      const tops = wheels.map((w) => collision.quayCrownAt!(w.x, w.z, land(w.x, w.z) + 2) ?? -Infinity);
      if (!tops.some((y, j) => y > land(wheels[j].x, wheels[j].z))) {
        deepStrictEqual([tile.top[k], tile.pitch[k], tile.roll[k]], [flat.y, flat.pitch, flat.roll].map(Math.fround), `${x}, ${z}`);
        plain++;
        continue;
      }
      raised++;
      onCrown.push({ x, z, y: tile.top[k] });
      wheels.forEach((w, j) => {
        const sink = (y: number, pitch: number, roll: number) => tops[j] - (y - Math.tan(pitch) * w.v + Math.tan(roll) * w.u);
        worst = Math.max(worst, sink(tile.top[k], tile.pitch[k], tile.roll[k]));
        before = Math.max(before, sink(flat.y, flat.pitch, flat.roll));
        if (sink(tile.top[k], tile.pitch[k], tile.roll[k]) > 0.1) console.log('zapadá', x.toFixed(1), z.toFixed(1), sink(tile.top[k], tile.pitch[k], tile.roll[k]).toFixed(2));
      });
    }
    return { onCrown, raised, plain, worst, before };
  }
  let seats: ReturnType<typeof seatCars>;
  const parked = () => seats ??= seatCars();

  it('na terénu zachovají polohu, na koruně se nezaboří', () => {
    const { raised, plain, worst, before } = parked();
    console.log(`na koruně ${raised} aut, zapadnou nejvýš ${worst.toFixed(2)} m (dřív ${before.toFixed(2)} m), na terénu ${plain}`);
    expect(plain).toBeGreaterThan(100);
    expect(worst).toBeLessThan(0.1);
  });

  it('na náplavce se s autem posune i kolize', () => {
    parked();
    const { terrain, lists, tiles, collision } = city();
    // náplavka u (330, −640): dvě auta, dřív skoro po okna v dlažbě
    const segs = collision.addSegs.mock.calls.find(([key]) => key === 'park:0,-2')![1] as { ax: number; az: number; base: number }[];
    const cars = lists.get('0,-2')!, y = tiles.get('park:0,-2')!.y;
    for (const at of [342, 336]) {
      const i = cars.findIndex((v, j) => j % 3 === 0 && Math.abs(v - at) < 0.3 && Math.abs(cars[j + 1] + 641) < 1);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(y[i / 3] - terrain.heightAt(cars[i], cars[i + 1])).toBeGreaterThan(0.3);
      expect(Math.abs(y[i / 3] - collision.quayCrownAt!(cars[i], cars[i + 1], 99)!)).toBeLessThan(0.1);
      // kolize se posune s autem
      expect(segs.some((s) => Math.hypot(s.ax - cars[i], s.az - cars[i + 1]) < 3 && Math.abs(s.base - (y[i / 3] - 0.3)) < 1e-4)).toBe(true);
    }
  });

  it('stín pod autem je na koruně a materiál ho kreslí', () => {
    const { onCrown } = parked();
    const { parking, camera, quay } = city();
    // stín pod autem leží ve výšce auta, tedy na koruně, a materiál nábřeží ho kreslí
    const poses = contactShade.uniforms.uCarPoses.value.image.data as Float32Array;
    for (const car of onCrown) {
      camera.position.set(car.x, car.y + 2, car.z);
      parking.update(true);
      let shade = NaN;
      for (let j = 0; j < poses.length; j += 8) if (poses[j] === Math.fround(car.x) && poses[j + 2] === Math.fround(car.z)) shade = poses[j + 1];
      expect(shade, `${car.x}, ${car.z}`).toBe(car.y);
    }
    const slab = quay.group.children[0] as Mesh, shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    (slab.material as MeshStandardMaterial).onBeforeCompile(shader as unknown as WebGLProgramParametersWithUniforms, null as unknown as WebGLRenderer);
    expect(slab.receiveShadow).toBe(true);
    expect(shader.uniforms).toHaveProperty('uCarPoses');
    expect(shader.vertexShader).toContain('vQuayW = position;');
    expect(shader.fragmentShader).toContain('carContact(vQuayW)');
  });
});
