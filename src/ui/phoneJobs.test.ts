import { expect, it } from 'vitest';
import { nearestTaxi } from './phoneJobs';

it('najde jen volné taxi a poloha cíle se s vozem dál neposouvá', () => {
  const pos = { x: 10, z: 0 };
  const vehicles = [{ kind: 'taxi', occupied: true, pos: { x: 0, z: 0 } },
    { kind: 'car', occupied: false, pos: { x: 1, z: 0 } }];
  expect(nearestTaxi({ x: 0, z: 0 }, vehicles)).toBeNull();
  const target = nearestTaxi({ x: 0, z: 0 }, [...vehicles,
    { kind: 'taxi', occupied: false, pos: { x: 20, z: 0 } }, { kind: 'taxi', occupied: false, pos }]);
  pos.x++;
  expect(target).toEqual({ x: 10, z: 0 });
});

it('telefon nenaviguje k nehratelným vozům čekajícím ve frontě', () => {
  expect(nearestTaxi({ x: 0, z: 0 }, [
    { kind: 'taxi', occupied: false, queueOnly: true, pos: { x: 1, z: 0 } },
    { kind: 'taxi', occupied: false, queueOnly: false, pos: { x: 25, z: 0 } },
  ])).toEqual({ x: 25, z: 0 });
});
