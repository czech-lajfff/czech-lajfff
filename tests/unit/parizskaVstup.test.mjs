import { readFileSync } from 'node:fs';
import { Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { Places } from '../../src/activities/Places';
import { GameTime } from '../../src/core/GameTime';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { Player } from '../../src/player/Player';
import { Collision } from '../../src/world/Collision';
import { analyse, project, side } from '../../tools/ipr-3d/parizska-vstup.mjs';

const data = decodeTile(readFileSync('public/data/world/t_-1_-1.bin'));
const buildings = data.buildings.filter(b => [37086978,37086980].includes(b.id));

it('Pařížská: nejbližší místo pro tělo není pata na mezidomovní zdi', () => {
  const g = analyse(data);
  expect(g.shop.marker[0]).toBeCloseTo(-110.531114434,8);
  expect(g.shop.marker[1]).toBeCloseTo(-194.913429472,8);
  expect(g.minimum).toBeCloseTo(5.695055249,8);
  expect(g.deficit).toBeCloseTo(3.495055249,8);
  expect(project([2,1],[0,0],[1,0]).t).toBe(1);
  // Izolované obrysy na rovině; úplná kolize se měří v prohlížeči.
  const c = new Collision({ bbox: { minX: -500, minZ: -500, maxX: 0 }, heightAt: () => 4, water: { pool: () => 0 } },
    { walls: [], deckAt: () => null });
  c.addTile('-1,-1', buildings.map(rec => ({ rec, base: 4, top: 4+rec.h })));
  expect(c.inside(...g.shop.marker,4.5)).toBe(true);
  expect(c.resolve(...g.shop.marker,.35,4).hit).toBe(false);
  expect(c.freeSpot(...g.insideContact,.35,0)).toBeNull();
  for (const p of [g.outsideContact,g.trial,g.approach]) expect(c.freeSpot(...p,.35,0)).not.toBeNull();
  expect(c.freeSpot(...g.control.marker,.35,2.15)).not.toBeNull();

  // Skutečná integrace chůze kolmo od chodníku do zdi, ne přímé dosazení poloměru.
  const input = { axis: (_,key) => Number(key === 'KeyW'), isDown: () => false, pressed: () => false };
  const player = new Player(input,c);
  const [x,z] = g.shop.marker, [sx,sz] = g.sidewalk;
  player.spawn(sx,sz);
  for (let i = 0; i < 120; i++) player.update(1/60,Math.atan2(x-sx,z-sz));
  expect(Math.hypot(player.pos.x-x,player.pos.z-z)).toBeCloseTo(g.minimum,9);
  player.avatar.dispose();
});

it('nepřenese důkaz přes posun POI, záměnu, dvůr ani otevřenou spáru', () => {
  const poi = data.pois.find(p => p.id === side);
  const a = buildings.find(b => b.id === 37086978), b = buildings.find(b => b !== a);
  for (const changed of [{ x: poi.x+.1 }, { k: 'cafe' }]) {
    expect(() => analyse({ ...data, pois: data.pois.map(p => p === poi ? { ...p,...changed } : p) })).toThrow();
  }
  const p = b.p.slice();
  p[0] -= .2;
  for (const pair of [[a,b,b],[a],[a,{ ...b,holes: [a.p] }],[a,{ ...b,p }]]) {
    expect(() => analyse({ ...data, buildings: pair })).toThrow();
  }
});

it('Places i potvrzení E vyžadují méně než 2,2 m, ne rovnost', () => {
  // Počátek záměrně v nule, ať odečtení velkých souřadnic nezmění rovnost.
  const pos = new Vector3(2.2,4,0), time = new GameTime(13*3600), offers = [];
  time.setDate(2026,6,15);
  const ctx = { scene: new Scene(), time, player: { pos, mode: 'foot', heading: 0 }, canTravel: true, world: { tiles: new Map() },
    collision: { groundAt: () => ({ y: 4 }), onAdded: [] }, offerInteraction: o => offers.push(o) };
  const rooms = { custom: new Map(), enter: vi.fn() };
  const places = new Places(ctx, rooms, {}, { onTileLoaded: [], onTileUnloaded: [] });
  places.addDoor({ x: 0,z: 0,type: 'shop',seed: 1,name: null,tile: '-1,-1' });
  places.update(0);
  expect(offers.filter(o => o.key === 'KeyE')).toHaveLength(0);
  pos.x = 2.2-1e-9;
  places.update(0);
  const enter = offers.find(o => o.key === 'KeyE').action;
  pos.x = 2.2;
  enter();
  expect(rooms.enter).not.toHaveBeenCalled();
  pos.x -= 1e-9;
  enter();
  expect(rooms.enter).toHaveBeenCalledOnce();
});
