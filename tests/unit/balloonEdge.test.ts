import { expect, it, vi } from 'vitest';
import { BalloonRide } from '../../src/airport/BalloonRide';
import { GodMode } from '../../src/modes/godMode';
import { stepBalloonFlight, type BalloonFlightState } from '../../src/vehicles/balloonFlight';

const bounds = { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 };
const wind = { x: -1, y: 0, z: 4 }; // z je síla větru, fouká na západ do okraje

it('balon přitisknutý k okraji bez volné plochy se vrátí dovnitř a najde ji', () => {
  // volno je až 400 m od místa, kde koš u okraje stojí
  const safe = (x: number) => x > bounds.minX + 550;
  const ride = {
    vehicles: { wind }, isSafeLandingSpot: safe,
    findLandingTarget: () => null, findOpenSpotNear: (x: number, z: number) => safe(x) ? { x, z } : null,
  };
  const flight = { landingTarget: null, landingSearch: 0, inward: false, state: {
    x: bounds.minX + 150, z: 0, elapsed: 3000, altitude: 24, burning: false,
    descentElapsed: 500, descentDuration: 240, descentFromAltitude: 100, landingReason: 'boundary',
  } as BalloonFlightState };
  const update = (BalloonRide.prototype as unknown as { updateLandingApproach(f: unknown, b: unknown, dt: number, bounds: unknown): void }).updateLandingApproach;
  for (let i = 0; i < 4000 && !(flight.state.altitude <= 0 && safe(flight.state.x)); i++) {
    const before = flight.state;
    flight.state = stepBalloonFlight(before, 0.1, wind.x, wind.y, wind.z, bounds);
    update.call(ride, flight, before, 0.1, bounds);
  }
  expect(flight.state.altitude).toBe(0);
  expect(safe(flight.state.x)).toBe(true);
});

it('dialog God mode zavřený během přesunu se otevře znovu', () => {
  const showModal = vi.fn();
  const reopen = (GodMode.prototype as unknown as { reopenWhileTravelling(): void }).reopenWhileTravelling;
  reopen.call({ travel: null, panel: { open: false, showModal } });
  reopen.call({ travel: {}, panel: { open: true, showModal } });
  expect(showModal).not.toHaveBeenCalled();
  reopen.call({ travel: {}, panel: { open: false, showModal } });
  expect(showModal).toHaveBeenCalledOnce();
});
