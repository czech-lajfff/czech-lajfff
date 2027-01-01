// Sloup lampy nesmí projít mostovkou nad sebou; světlo pod mostem zůstane a lampy jinde ani na mostě se nemění.
import { expect, it } from 'vitest';
import { StreetLamps } from '../../src/city/StreetLamps';
import { Collision } from '../../src/world/Collision';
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

// Úzká lávka nedostane sloup do cesty, ale lampa kvůli tomu nezmizí: pod vysokou deskou zůstane, jinak se posune vedle.
it('u úzké lávky se lampa posune vedle a pod dost vysokou deskou zůstane', () => {
  const inside = (x: number, z: number) => x > 40 && x < 100 && Math.abs(z) < 5;
  const narrow = (deck: number | null, aside = 8) => {
    const collision = {
      terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
      bridges: {
        deckAt: (x: number, z: number) => inside(x, z) ? deck : null, noPoleAt: inside,
        besideDeck: (x: number, z: number) => [[x, Math.sign(z) * aside]],
      },
      rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
      addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
    } as unknown as Collision;
    const lamps = new StreetLamps(collision);
    lamps.addChunk('0,0', [road], []);
    lamps.pump(Infinity);
    return lamps['chunks'].get('0,0')!.lamps!.map(l => [l.x, l.z]);
  };
  const open = at(lay(() => null)).map(p => p.split(',').map(Number));
  expect(open.filter(([x, z]) => inside(x, z)).length).toBeGreaterThan(0);
  expect(narrow(null)).toEqual(open.map(([x, z]) => inside(x, z) ? [x, Math.sign(z) * 8] : [x, z]));
  // Pata o metr vedle, ale hlava míří zpět nad nízkou desku: lampa tam stát nemá.
  expect(narrow(2, 6)).toEqual(open.filter(([x, z]) => !inside(x, z)));
  expect(narrow(2, 8)).toEqual(open.map(([x, z]) => inside(x, z) ? [x, Math.sign(z) * 8] : [x, z]));
  expect(narrow(20)).toEqual(open);
});

// Plzeňská: zvednutý sjezd. Deska dřív ležela u země a stožár se jí vyhnul podél obruby, opěra zase stojí mezi osou a stožárem.
it('pod zvednutou deskou se lampa posune podél obruby a opěra vlastního nájezdu ji nevyřadí', () => {
  const run = (bridges: object, rayDistance = () => Infinity) => {
    const lamps = new StreetLamps({
      terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
      bridges, rayDistance, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
      addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
    } as unknown as Collision);
    lamps.addChunk('0,0', [road], []);
    lamps.pump(Infinity);
    return lamps['chunks'].get('0,0')!.lamps!.map(l => [l.x, l.z]);
  };
  const open = run({ deckAt: () => null });
  const [x0, z0] = open[1];
  const inside = (x: number) => Math.abs(x - x0) < 3;
  const deck = { deckAt: (x: number, z: number) => inside(x) && Math.sign(z) === Math.sign(z0) ? 5 : null };
  const moved = run({ ...deck, underRaisedDeck: inside });
  expect(moved).toHaveLength(open.length);
  const [nx, nz] = moved.find(([x, z]) => Math.sign(z) === Math.sign(z0) && Math.abs(x - x0) < 9)!;
  expect(inside(nx)).toBe(false);
  expect(nz).toBeCloseTo(z0, 1);
  // Mimo zvednuté desky platí dosavadní pravidlo: zůstane jen světlo.
  expect(run(deck)).toHaveLength(open.length - 1);
  // Dva stožáry s jediným volným místem mezi sebou: dostane ho jen jeden, rozestup platí i po posunu.
  const side = open.filter(([, z]) => Math.sign(z) === Math.sign(z0)).sort((a, b) => a[0] - b[0]);
  const [[xa], [xb]] = side, mid = (xa + xb) / 2;
  expect(xb - xa).toBeLessThan(38);
  const gap = run({
    deckAt: (x: number, z: number) => (Math.abs(x - xa) < 1 || Math.abs(x - xb) < 1) && Math.sign(z) === Math.sign(z0) ? 5 : null,
    underRaisedDeck: () => true, noPoleAt: () => false,
    ...{ roadwayAt: (x: number, z: number) => Math.sign(z) === Math.sign(z0) && Math.abs(x - mid) > 1.1 && Math.abs(x - xa) > 1 && Math.abs(x - xb) > 1 ? 0 : undefined },
  });
  expect(gap.filter(([x, z]) => Math.abs(x - mid) <= 1.1 && Math.sign(z) === Math.sign(z0))).toHaveLength(1);
  // Přeskočit opěru smí jen Collision podle příznaku úsečky; lampy o to jen požádají.
  const asked: boolean[] = [];
  const ray = (plain: boolean) => ((...args: unknown[]) => { asked.push(args[8] === true); return args[8] === true && !plain ? Infinity : 0; }) as () => number;
  expect(run({ deckAt: () => null }, ray(false))).toEqual(open);
  expect(run({ deckAt: () => null }, ray(true))).toHaveLength(0);
  expect(asked).toContain(true);
});

it('paprsek s `pastRamp` přeskočí jen opěru, obyčejná zeď těsně před ní i za ní dál vadí', () => {
  const terrain = { bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, heightAt: () => 0, isWater: () => false };
  const wall = (z: number, ramp?: boolean) => ({ ax: -5, az: z, bx: 5, bz: z, base: 0, top: 3, ramp });
  const cast = (walls: object[], pastRamp: boolean) => new Collision(terrain as never, { walls } as never).rayDistance(0, 0, 0, 5, 1, true, 1, -1, pastRamp);
  expect(cast([wall(1.5, true)], false)).toBeCloseTo(1.5);
  expect(cast([wall(1.5, true)], true)).toBeCloseTo(5);
  for (const z of [1.4, 1.6]) expect(cast([wall(1.5, true), wall(z)], true)).toBeCloseTo(z);
});
