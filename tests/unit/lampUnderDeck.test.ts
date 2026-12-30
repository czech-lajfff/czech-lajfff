// Sloup lampy nesmí projít mostovkou nad sebou; světlo pod mostem zůstane a lampy jinde ani na mostě se nemění.
import { expect, it } from 'vitest';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { Collision } from '../../src/world/Collision';
import type { RoadRec } from '../../src/data/types';

const road = { id: 2, t: 'residential', w: 6, p: Float32Array.of(0, 0, 160, 0) } as RoadRec;
function lay(deck: (x: number) => number | null) {
  const collision = {
    terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
    bridges: { deckAt: (x: number) => deck(x) },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
  } as unknown as Collision;
  const lamps = new StreetLamps(collision);
  lamps.addChunk('0,0', [road], []);
  lamps.pump(Infinity);
  return lamps;
}
const at = (lamps: StreetLamps) => lamps['chunks'].get('0,0')!.lamps!.map(l => `${l.x},${l.z}`);

it('pod mostovkou se sloup neosadí, jeho světlo zůstane a ostatní lampy se nehnou', () => {
  const open = lay(() => null);
  const under = lay(x => x > 40 && x < 100 ? 5 : null);
  const inside = (p: string) => { const x = Number(p.split(',')[0]); return x > 40 && x < 100; };
  expect(at(open).filter(inside).length).toBeGreaterThan(0);
  expect(at(under)).toEqual(at(open).filter(p => !inside(p)));
  const lit = under['mapLights'].query(80, 0, 80).map(l => l.light.x);
  expect(lit).toHaveLength(at(open).filter(inside).length);
  under.removeChunk('0,0');
  expect(under['mapLights'].query(80, 0, 80)).toHaveLength(0);
});

it('vysoká mostovka nad vrškem stožáru ani deska v úrovni paty lampy neubírá', () => {
  for (const deck of [20, 0.3]) expect(at(lay(() => deck))).toEqual(at(lay(() => null)));
});

it('světlo bez sloupu drží rozestup přes hranici dlaždic při každém pořadí načtení i po uvolnění a novém načtení', () => {
  const way = (id: number, a: number, b: number) => ({ id, t: 'footway', w: 2, p: Float32Array.of(a, 100, b, 100) }) as RoadRec;
  const tiles: Record<string, RoadRec> = { '0,0': way(2, 487, 500), '1,0': way(4, 500, 513) };
  const create = () => new StreetLamps({
    terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
    bridges: { deckAt: (x: number) => x < 500 ? 4 : null },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
  } as unknown as Collision);
  const state = (lamps: StreetLamps) => Object.fromEntries([...lamps['chunks']].map(([k, c]) => [k, c.lamps!.map(l => l.x)]));
  const fresh = (...keys: string[]) => {
    const lamps = create();
    for (const k of keys) lamps.addChunk(k, [tiles[k]], []);
    lamps.pump(Infinity);
    return state(lamps);
  };
  // světlo pod mostem v první dlaždici drží sousedku bez lampy, sama druhá lampu má
  expect(fresh('0,0', '1,0')).toEqual({ '0,0': [], '1,0': [] });
  expect(fresh('1,0')).toEqual({ '1,0': [506.5] });
  for (const order of [['0,0', '1,0'], ['1,0', '0,0']]) for (const at of [undefined, { x: 505, z: 100 }]) for (const gone of order) {
    const lamps = create();
    for (const k of order) lamps.addChunk(k, [tiles[k]], []);
    lamps.pump(Infinity, at);
    expect(state(lamps)).toEqual(fresh('0,0', '1,0'));
    lamps.removeChunk(gone);
    lamps.pump(Infinity, at);
    expect(state(lamps)).toEqual(fresh(order.find(k => k !== gone)!));
    lamps.addChunk(gone, [tiles[gone]], []);
    lamps.pump(Infinity, at);
    expect(state(lamps)).toEqual(fresh('0,0', '1,0'));
  }
});
