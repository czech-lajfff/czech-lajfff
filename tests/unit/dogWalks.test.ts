import { expect, it } from 'vitest';
import { DogWalks } from '../../src/city/dogWalks';

const park = { p: [10,-5,20,-5,20,5,10,5], holes: [[12,-2,18,-2,18,2,12,2]] };
const planner = () => new DogWalks({ version: 1, dogPlaces: { parks: [park], parkNodes: [] } });
const owner = () => ({
  path: { pts: [0,0,40,0], cum: [0,40], len: 40, loop: false, bridge: false },
  x: 30, z: 0, s: 30, dir: 1, pause: 0, xing: null, dog: { bag: false },
});

it('páníček zamíří zpět po trase do výběhu, zastaví se jen jednou', () => {
  const w = planner(), p = owner();
  w.steer(p); expect(p.dir).toBe(-1);
  p.s = p.x = 19; w.steer(p); expect(p.pause).toBe(4);
  p.pause = 0; w.steer(p); expect(p.pause).toBe(0);
});

it('vynechá díru, most, sáček cestou ke koši a výběh mimo trasu', () => {
  const w = planner(), p = owner();
  p.s = p.x = 16.8; w.steer(p); expect(p.pause).toBe(0);
  p.s = 30; p.dir = 1; p.dog.bag = true; w.steer(p); expect(p.dir).toBe(1);
  p.dog.bag = false; p.path.bridge = true; w.steer(p); expect(p.dir).toBe(1);
  p.path = { ...p.path, bridge: false, pts: [0,6,40,6] };
  w.steer(p); expect(p.dir).toBe(1);
});

it('starý manifest neotáčí páry; k bodu na okruhu volí kratší směr', () => {
  const p = owner();
  new DogWalks({ version: 1 }).steer(p); expect(p.dir).toBe(1);
  p.path = { pts: [0,0,10,0,10,10,0,10,0,0], cum: [0,10,20,30,40], len: 40, loop: true, bridge: false };
  p.s = 2;
  new DogWalks({ version: 1, dogPlaces: { parks: [], parkNodes: [[0,2]] } }).steer(p);
  expect(p.dir).toBe(-1);
});

it('krátký průnik: před plotem pokračuje, návštěvu započte až uvnitř', () => {
  const w = new DogWalks({ version: 1, dogPlaces: {
    parks: [{ p: [5.6,-1,6.4,-1,6.4,1,5.6,1] }], parkNodes: [],
  } });
  const p = owner();
  p.dir = -1; p.x = p.s = 4.5;
  w.steer(p); expect(p.pause).toBe(0); expect(p.dir).toBe(1);
  p.x = p.s = 6;
  w.steer(p); expect(p.pause).toBe(4);
});
