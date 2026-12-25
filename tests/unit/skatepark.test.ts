import { expect, it } from 'vitest';
import { anchor, bankHeight, vltavskaAnchor, vltavskaLayout } from '../../src/world/skatepark';
import data from '../../src/data/skateparks.json';
import { toLocal } from '../../src/geo/proj';
it('kotva patří veřejnému polygonu a oba nájezdy stoupají ven z areálu',()=>{
  expect(anchor).not.toBeNull();
  for(const sign of [-1,1]){
    expect(bankHeight(0,sign*4)).toBe(0);
    expect(bankHeight(0,sign*6)).toBe(.5);
    expect(bankHeight(0,sign*8)).toBe(1);
    expect(bankHeight(2.1,sign*8)).toBe(0);
  }
});
it('Štvanice není veřejné hřiště odvozené z názvu; více sportů zůstane oddělených',()=>{
  expect(data.sites.find(s=>s.osm==='relation/3949551')?.access).toBe('unknown');
  expect(data.sites.find(s=>s.osm==='way/167261387')?.sports).toContain('basketball');
  expect(new Set(data.sites.map(s=>s.osm)).size).toBe(data.sites.length);
});

it('Vltavská vychází z OSM bodu, ale leží v suché kapse pod mostovkou',()=>{
  const site=data.sites.find(s=>s.osm==='node/386620211');
  expect(site?.sports).toContain('skateboard');
  const [ox,oz]=toLocal(50.0974269,14.4366884);
  expect(vltavskaAnchor).toEqual([ox+28,oz-21]);
  const [x,z]=vltavskaAnchor;
  const layout=vltavskaLayout(x,z,()=>100);
  expect(layout.pieces.map(p=>p.kind)).toEqual(['quarter','box','box','stairs','box','rail','box','bank']);
  expect(layout.edges).toHaveLength(39);
  expect(layout.surface(x-5,z-1.25)).toBeCloseTo(100.38);
  expect(layout.surface(x+1.3,z-.1)).toBeCloseTo(100.36);
  expect(layout.surface(x-7.475,z)).toBeCloseTo(100.14,1);
  expect(layout.surface(x+6.45+1.85,z)).toBeCloseTo(100.86);
  expect(layout.surface(x+10,z+5)).toBeUndefined();
  expect(Math.max(...layout.edges.map(e=>Math.max(e.top,e.topB??e.top)))).toBeLessThan(101.2);
});

import { Scene } from 'three';
import { vi } from 'vitest';
import { bindSkatepark } from '../../src/world/SkateparkLayer';
import { PUMP_TRACK, U_RAMP } from '../../src/world/bmxCourse';
import type { WorldStream } from '../../src/world/WorldStream';
import type { Collision } from '../../src/world/Collision';

it('jen vlastní dlaždice vytvoří povrch a hranu; odchod odstraní obojí',()=>{
  type Tile = { tx:number; tz:number; key:string };
  const world = {manifest:{tileSize:500},onTileLoaded:[] as ((t:Tile)=>void)[],onTileUnloaded:[] as ((t:Tile)=>void)[],forEachTile:()=>{}};
  const collision = {terrain:{heightAt:()=>10},addSegs:vi.fn(),removeTile:vi.fn(),sportSurface:undefined} as unknown as Collision;
  const scene=new Scene();
  bindSkatepark(scene,world as unknown as WorldStream,collision);
  const [x,z]=anchor!;
  const tile={tx:Math.floor(x/500),tz:Math.floor(z/500),key:'test'};
  world.onTileLoaded[0]({...tile,tx:0}); expect(scene.children).toHaveLength(0);
  world.onTileLoaded[0](tile); world.onTileLoaded[0](tile);
  expect(scene.children).toHaveLength(2); expect(collision.addSegs).toHaveBeenCalledTimes(1);
  expect(scene.getObjectByName('bmx-course')).toBeDefined();
  expect(collision.sportSurface?.(x,z+6)).toBe(10.5);
  expect(collision.sportSurface?.(x+PUMP_TRACK.rx,z+PUMP_TRACK.z)).toBeCloseTo(10.055,3);
  expect(collision.sportSurface?.(x+U_RAMP.x,z+U_RAMP.z)).toBeCloseTo(10.06,3);
  world.onTileUnloaded[0](tile); expect(scene.children).toHaveLength(0);
  expect(collision.sportSurface).toBeUndefined(); expect(collision.removeTile).toHaveBeenCalledWith('sport:test');
});

it('Vltavská při streamování přidá viditelné překážky a jejich kolizi',()=>{
  type Tile = { tx:number; tz:number; key:string };
  const world = {manifest:{tileSize:500},onTileLoaded:[] as ((t:Tile)=>void)[],onTileUnloaded:[] as ((t:Tile)=>void)[],forEachTile:()=>{}};
  const collision = {terrain:{heightAt:()=>10},addSegs:vi.fn(),removeTile:vi.fn(),sportSurface:undefined} as unknown as Collision;
  const scene=new Scene();
  bindSkatepark(scene,world as unknown as WorldStream,collision);
  const [x,z]=vltavskaAnchor;
  const tile={tx:Math.floor(x/500),tz:Math.floor(z/500),key:'vltavska'};
  world.onTileLoaded[1](tile);
  const group=scene.getObjectByName('skatepark-vltavska');
  expect(group?.children.map(m=>m.name)).toEqual(['skatepark-vltavska-set']);
  expect((group?.children[0] as import('three').Mesh).geometry.groups).toHaveLength(0);
  expect(collision.addSegs).toHaveBeenCalledWith('sport:vltavska:vltavska',expect.arrayContaining([
    expect.objectContaining({ax:x-8.1+1.25,bx:x-8.1+1.25,top:11.13,id:-1}),
  ]));
  expect(collision.sportSurface?.(x-5,z-1.25)).toBeCloseTo(10.38);
  world.onTileUnloaded[1](tile);
  expect(scene.getObjectByName('skatepark-vltavska')).toBeUndefined();
  expect(collision.removeTile).toHaveBeenCalledWith('sport:vltavska:vltavska');
});
