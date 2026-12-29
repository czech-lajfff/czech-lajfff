import { Marathon } from '../../../src/attractions/Marathon';
import type { Attractions } from '../../../src/attractions/Attractions';
import { RoadGraph } from '../../../src/roads/RoadGraph';
import { readRoads } from '../../../tools/lib/road-files.mjs';
import route from '../../../src/data/marathonRoute.json';

let cachedGraph: RoadGraph | undefined;
const getGraph = () => cachedGraph ??= new RoadGraph(readRoads());

export async function scene() {
  const graph = getGraph();
  const pos = { x: 0, z: 0 };
  const lamp = { x: 0, y: 0, z: 0 };
  let id = 0;
  const live = new Map<number, boolean>(), fading = new Set<number>();
  const a = {
    day: { y: 2026, m: 5, d: 3 }, hour: 8, ready: () => false,
    deps: {
      roadGraph: () => graph, setEventRoadClosures(_edges: Iterable<number>, _initial?: boolean) {},
      people: {
        add: () => ++id, remove: (id: number) => live.delete(id), setTransform() {}, setGait() {},
        setDistant: (id: number, on: boolean) => live.set(id, on),
        appear: (id: number) => fading.add(id),
        vanish: (id: number) => { if (!fading.delete(id)) throw Error('Chybí náběh'); live.delete(id); },
      },
      lampsNear: (x: number, z: number, radius: number) => Math.hypot(x - lamp.x, z - lamp.z) <= radius ? [lamp] : [],
      lampPoleAt: (x: number, z: number) => Math.hypot(x - lamp.x, z - lamp.z) < 0.71,
    },
    ctx: {
      settings: { quality: 'medium' }, player: { pos }, world: {
        tiles: { has: (_key: string) => true }, tilesNear: () => [],
        onTileUnloaded: [] as ((tile: { key: string }) => void)[],
      },
      terrain: { heightAt: () => 0 },
      collision: { bridges: { deckAt: () => null }, groundAt: () => ({ y: 0, bridge: false }), inside: () => false, resolve: () => ({ hit: false }) },
    },
  };
  const m = new Marathon(a as unknown as Attractions, async () => route);
  m.positionAtKm(0);
  await Promise.resolve();
  return { m, a, graph, lamp, pos, live };
}
