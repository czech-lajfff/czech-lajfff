import { describe, expect, it } from 'vitest';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { shouldHaveVehicleCrew, vehiclePeopleSeed, vehicleSeatY, vehicleSeats } from '../../src/people/vehiclePeopleLogic';

describe('logika posádky aut', () => {
  it('posádku mají jen provozovaná auta a zasahující služební vozy', () => {
    expect(shouldHaveVehicleCrew({ playerControlled: false, parked: true })).toBe(false);
    expect(shouldHaveVehicleCrew({ playerControlled: false, parked: false })).toBe(true);
    expect(shouldHaveVehicleCrew({ playerControlled: true, parked: false })).toBe(false);
    expect(shouldHaveVehicleCrew({ playerControlled: false, parked: true, responding: true })).toBe(true);
  });

  it('každé auto má řidiče na levém předním sedadle, služební kabina i spolujezdce', () => {
    for (const body of ['hatchback', 'fire', 'ambulance', 'responseVan', 'wasteTruck'] as const) {
      const seats = vehicleSeats(BODY_SPECS[body], 1234);
      expect(seats[0]).toMatchObject({ role: 'driver', x: BODY_SPECS[body].cockpit.driverX, z: BODY_SPECS[body].cockpit.seatZ });
      if (body !== 'hatchback') expect(seats.some((s) => s.role === 'passenger' && s.x < 0)).toBe(true);
    }
  });

  it('civilní obsazenost je deterministická a v čase obměňuje spolujezdce', () => {
    expect(vehicleSeats(BODY_SPECS.sedan, 42)).toEqual(vehicleSeats(BODY_SPECS.sedan, 42));
    const counts = Array.from({ length: 64 }, (_, seed) => vehicleSeats(BODY_SPECS.sedan, seed).length);
    expect(counts).toContain(1);
    expect(counts).toContain(2);
    expect(counts).toContain(3);
  });

  it('seed závisí na poloze a karoserii, sedící postava zůstane nad podlahou', () => {
    expect(vehiclePeopleSeed(10, -20, 'sedan', 3)).toBe(vehiclePeopleSeed(10, -20, 'sedan', 3));
    expect(vehiclePeopleSeed(10, -20, 'sedan', 3)).not.toBe(vehiclePeopleSeed(10, -20, 'suv', 3));
    const spec = BODY_SPECS.wasteTruck;
    const y = vehicleSeatY(spec, { body: 0, scale: 1 });
    expect(y).toBeGreaterThanOrEqual(-0.02);
    expect(y).toBeLessThan(spec.seatY);
  });
});
