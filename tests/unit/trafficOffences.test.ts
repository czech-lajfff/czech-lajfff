import { expect, it } from 'vitest';
import { ctrlOffset } from '../../src/roads/signals';
import { Offences } from '../../src/roads/Offences';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { encodeRoads, decodeRoads, EDGE, WAY } from '../../src/data/roadCodec.mjs';
import { crossStop, crossedRed, pedestrianSurface, roadLimitAtSample, speedBand, wrongWay } from '../../src/roads/trafficOffences';

it('tolerance je vztažená k limitu; hranice vyššího pásma je včetně', () => {
  for (const limit of [20, 30, 50, 80]) {
    expect([0, 3, 3.1, 9.9, 10, 19.9, 20, 39.9, 40].map(n => speedBand(limit + n, limit))).toEqual([0,0,1,1,2,2,3,3,4]);
  }
  expect(speedBand(100, 0)).toBe(0);
});

it('limit se vzorkuje jen z vozovky stejné výškové úrovně', () => {
  expect(roadLimitAtSample(2.5, 3, 10, 10, true, 50)).toBe(50);
  expect(roadLimitAtSample(3.1, 3, 10, 10, true, 50)).toBeNull();
  expect(roadLimitAtSample(2, 3, 10, 12, true, 50)).toBeNull();
  expect(roadLimitAtSample(2, 3, 10, 10, false, 50)).toBeNull();
  expect(roadLimitAtSample(2, 3, 10, 10, true, 0)).toBeNull();
});

it('protisměr vyžaduje pohyb po jednosměrce proti povolenému směru', () => {
  expect(wrongWay(true, false, -2, 2)).toBe(true);
  expect(wrongWay(false, true, 2, 2)).toBe(true);
  for (const ds of [-2, 0, 2]) expect(wrongWay(true, true, ds, 2)).toBe(false);
  expect(wrongWay(true, false, -0.1, 2)).toBe(false);
  expect(wrongWay(false, true, -2, 2)).toBe(false);
});

it('stopčára je orientovaná a má konečnou šířku', () => {
  const st = { x: 0, z: 0, h: 0, u0: 0, u1: 3, edge: 1, ctrl: 0, node: 1, group: 0 as const, forward: true, s: 8 };
  const a = { x: -1, z: -2 }, b = { x: -1, z: 2 };
  expect(crossStop(a, b, st)).toBe(0.5);
  for (const [phase, red] of [[5, false], [18, false], [21, true]] as const) {
    const time = phase - ctrlOffset(st.ctrl);
    expect(crossedRed({ ...a, time }, { ...b, time: time + 0.2 }, st)).toBe(red);
  }
  expect(crossStop(b, a, st)).toBeNull();
  expect(crossStop(a, a, st)).toBeNull();
  expect(crossStop({ ...a, x: 1 }, { ...b, x: 1 }, st)).toBeNull();
});

it('chodník vyžaduje příznak na správné straně, pěší zóna vlastní pás', () => {
  const at = (u: number, junction = false) => pedestrianSurface('residential', WAY.SIDEWALK_R, 3, u, junction);
  expect(at(4)).toBe('sidewalk');
  for (const u of [-4, 2, 3, 5]) expect(at(u)).toBeNull();
  expect(at(4, true)).toBeNull();
  expect(pedestrianSurface('pedestrian', 0, 3, -2, false)).toBe('pedestrian');
  expect(pedestrianSurface('pedestrian', 0, 3, -4, false)).toBeNull();
});

it('na křížení testuje limit pouze ve výšce vozidla', () => {
  const g = new RoadGraph(decodeRoads(encodeRoads({
    nodes: [[-20,0],[20,0],[0,-20],[0,20]].map(([x,z]) => ({x,z,flags:0})),
    names: [], ways: [30,70].map((speed,id) => ({speed,id,cls:0,lanes:2,w:6,flags:0,surf:0,name:-1})),
    edges: [0,1].map(i => ({a:2*i,b:2*i+1,way:i,shape:[],flags:EDGE.CAR_F | (i ? EDGE.BRIDGE : 0)})),
  })));
  const o = new Offences((_x,_z,y) => y >= 7 ? {y:8,bridge:true} : {y:0,bridge:false});
  const v = {kind:'car',pos:{x:0,z:0,y:8},speed:50/3.6};
  o.update(.1,1,g,v as never,() => {});
  expect(o.records).toHaveLength(0);
  expect(o.speedLimit).toBe(70);
  v.pos.y = 0;
  o.cameraObserved = () => true;
  o.update(.1,2,g,v as never,() => {});
  expect(o.records.map(r => [r.kind,r.limit])).toEqual([['speed',30]]);
  expect(o.records[0].cameraObserved).toBe(true);
  expect(o.speedLimit).toBe(30);
});
