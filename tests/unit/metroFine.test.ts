import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Metro } from '../../src/transit/Metro';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

async function board() {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const spend = vi.fn(), nothing = () => {};
  let ready: Promise<void> | undefined;
  const fake = Object.assign(Object.create(Metro.prototype), {
    ctx: { time: { seconds: 0 }, player: {}, audio: { announce: nothing }, hud: { notify: nothing, setPrompt: nothing },
      economy: { hasValidTicket: () => false, spend }, fade: (fn: () => Promise<void>) => { ready = fn(); } },
    buildTunnel: () => ({ scene: new THREE.Scene(), carriage: new THREE.Group() }), dressStations: () => ({ ease: [true, true], left: false }),
    setPassengerCamera: nothing, aimPassengerCamera: nothing, camera: new THREE.PerspectiveCamera(), stations: [],
    passengers: { update: nothing }, passengerPeople: { update: nothing },
  });
  fake.start({ name: 'Muzeum', lines: ['A'] }, { name: 'Můstek', lines: ['A'] }, { stops: ['Můstek'] });
  await ready;
  return { fake, spend };
}

it('jízda, která už neběží, pokutu nestrhne', async () => {
  const { fake, spend } = await board();
  fake.ride = null;
  await vi.advanceTimersByTimeAsync(5000);
  expect(spend).not.toHaveBeenCalled();
});

it('jízda odložená do nabídky pokutu nestrhne, dokud se nepokračuje', async () => {
  const { spend } = await board();
  await vi.advanceTimersByTimeAsync(5000);
  expect(spend).not.toHaveBeenCalled();
});

it('černý pasažér zaplatí jednou po 1,5 s jízdy', async () => {
  const { fake, spend } = await board();
  for (let t = 0; t < 3; t += 0.1) fake.updateRide(0.1);
  await vi.advanceTimersByTimeAsync(5000);
  expect(spend).toHaveBeenCalledExactlyOnceWith(1200, expect.any(String), true);
});
