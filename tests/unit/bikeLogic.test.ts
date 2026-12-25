import { describe, expect, it } from 'vitest';
import { CARGO_BIKE_RIDE, isBicycle } from '../../src/vehicles/bikeLogic';

describe('jízdní kola', () => {
  it.each(['ebike', 'cargoBike'])('%s používá jízdní režim kola', kind => {
    expect(isBicycle(kind)).toBe(true);
  });

  it.each(['escooter', 'car', 'van', undefined])('%s není jízdní kolo', kind => {
    expect(isBicycle(kind)).toBe(false);
  });

  it('omezuje nákladní elektrokolo na asistenci 25 km/h a mírnější rozjezd', () => {
    expect(CARGO_BIKE_RIDE.maxSpeed * 3.6).toBeCloseTo(25);
    expect(CARGO_BIKE_RIDE.accel).toBeLessThan(3.2); // běžné e-kolo
    expect(CARGO_BIKE_RIDE.wheelbase).toBeGreaterThan(1.8);
  });
});
