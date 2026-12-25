import { it, expect } from 'vitest';
import { RainCover, coverNear, coverPoints, outsideRoad } from '../../src/city/rainCover';
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';
it('bod úkrytu je za obloukem a pod přístřeškem, nikoli za sklem', () => {
  const tile = {infos:[{rec:{p:[0,0,10,0,10,10,0,10]},arcades:[{edge:0,t0:0,t1:10,depth:3}]}],
    data:{furn:new Float32Array([20,1,FURN_KINDS.indexOf('shelter'),0])}};
  const out: number[][] = [];
  coverPoints(tile, (x,z)=>out.push([x,z]));
  expect(out.length).toBeGreaterThan(2);
  expect(out[0][1]).toBeCloseTo(1.35);
  expect(out.at(-1)).toEqual([20,1.32]);
});
it('volí jen dosažitelné, načtené a volné místo na stejném chodníku', () => {
  const s = {kind:'door' as const,x:2,z:0,valid:true,busy:0};
  const spots=[{...s,x:1,busy:4},{...s,x:0.5,valid:false},{...s,x:1.5},s,{...s,x:8}];
  expect(coverNear(spots,{x:0,z:0},1,q=>q.x!==1.5)).toBe(s);
  expect(coverNear(spots,{x:20,z:0},1,()=>true)).toBeUndefined();
});
it('odbočka nesmí končit na vozovce ani ve vnitřním rohu zatáčky', () => {
  const road = [0,0,10,0,10,10];
  expect(outsideRoad({x:8,z:5}, road, 3)).toBe(false);
  expect(outsideRoad({x:6,z:5}, road, 3)).toBe(true);
});
it('úkryt u vstupu vznikne i se sousední dlaždicí a přesune se s ním', () => {
  type Spot = { x: number; z: number; valid: boolean };
  type Moved = (from: { x: number; z: number } | null, to: { x: number; z: number; tile: string }) => void;
  const world = { forEachTile: () => {}, onTileLoaded: [], onTileUnloaded: [] }, moved: Moved[] = [];
  const cover = new RainCover({ world } as never);
  cover.connect([], moved);
  const valid = () => (cover as unknown as { grid: { query(x: number, z: number, r: number, out: Spot[], sort: boolean): Spot[] } }).grid.query(0, 0, 20, [], false).filter(s => s.valid).map(s => [s.x, s.z]);
  moved[0](null, { x: 1, z: 2, tile: '0,0' });
  expect(valid()).toEqual([[1, 2]]);
  moved[0]({ x: 1, z: 2 }, { x: 5, z: 2, tile: '0,0' });
  expect(valid()).toEqual([[5, 2]]);
});
