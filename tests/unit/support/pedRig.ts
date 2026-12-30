// Chodci bez prohlížeče: skutečná třída Pedestrians nad zadaným grafem a zdroji, rovný terén bez budov a bez vykreslení.
import * as THREE from 'three';
import { mulberry32 } from '../../../src/core/util';
import { Pedestrians, type Ped, type PedRoads } from '../../../src/city/Pedestrians';
import type { GameCtx } from '../../../src/core/ctx';
import type { PeopleRenderer } from '../../../src/people/PeopleRenderer';

type Inner = Omit<Pedestrians, never> & { peds: Ped[]; now: number; rnd: () => number; lookRnd: () => number; timer: number; prebuild(): void; rebuildStep(): void };

export function pedRig(x: number, z: number, { hour = 13, seed = 77 } = {}) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(x, 2, z);
  const ctx = {
    scene: new THREE.Scene(), camera, settings: { drawDistance: 1400 },
    player: { pos: new THREE.Vector3(x, 0, z), vel: new THREE.Vector3(), mode: 'none', swimming: false, skating: false },
    input: { uiOpen: false }, terrain: { heightAt: () => 0, streetTop: () => undefined, isWater: () => false },
    collision: {
      standAt: () => 0,
      drawnStreetAt: () => 0,
      groundAt: () => ({ y: 0 }), feetAt: () => 0, footLift: () => 0, inside: () => false,
      bridges: { deckAt: () => 0 },
      rayDistance: (ax: number, az: number, bx: number, bz: number) => Math.hypot(bx - ax, bz - az),
      resolve: (px: number, pz: number) => ({ x: px, z: pz, hit: false }),
    },
    world: { manifest: {}, tilesNear: () => [], areas: [] }, transit: { metroStations: [], routes: [] },
    time: { hours: hour, today: { y: 2026, m: 6, d: 16, wd: 2 }, abs: 0 }, wanted: { state: { level: 0 } },
    offerInteraction: () => {}, hud: { notify: () => {} },
  } as unknown as GameCtx;
  // náhrada vykreslovače: jen to, co chodci volají bez kreslení (`view.write` je nahrazené níž)
  const people: Pick<PeopleRenderer, 'prepareLook' | 'prepareCostume'> = { prepareLook() {}, prepareCostume: () => false };
  const peds = new Pedestrians(ctx, people as PeopleRenderer);
  const inner = peds as unknown as Inner;
  peds.view.write = () => {};
  peds.chat.update = () => {};
  peds.dogs.update = () => {};
  peds.tours.update = () => {};
  peds.dress = { temp: 22 };
  buildAtOnce(inner, 'prebuild'); buildAtOnce(inner, 'rebuildStep');
  inner.rnd = mulberry32(seed); inner.lookRnd = mulberry32(seed + 1);
  return { ctx, peds, inner };
}

/**
 * Hra staví trasy po snímcích podle skutečných hodin (0,8 a 1,5 ms). V testu by tak na vytížení stroje záviselo, kolik tras
 * je hotových, a tím i losování chodců při pevném semínku. Se stojícími hodinami se dostaví celá fronta v jednom kroku.
 */
function buildAtOnce(inner: Inner, step: 'prebuild' | 'rebuildStep'): void {
  const run = inner[step].bind(inner);
  inner[step] = () => {
    // ne `vi.spyOn` a `mockRestore`: to by testu zrušilo jeho vlastní umělé hodiny a vrátilo skutečné
    const previous = performance.now;
    performance.now = () => 0;
    try { run(); } finally { performance.now = previous; }
  };
}

export function quietRoads(graph: PedRoads['graph'], crossings: PedRoads['crossings'], signalTime: () => number): PedRoads {
  return { graph, crossings, signalTime, siren: () => null, cars: () => [], transit: () => [], tracks: () => [] };
}
