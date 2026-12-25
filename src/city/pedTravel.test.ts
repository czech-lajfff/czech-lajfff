import { describe, expect, it } from 'vitest';
import { touristDestination, touristLuggageTrip, touristTravelAt } from './pedLogic';

const hotel = [{ x: 0, z: 0, kind: 'hotel' as const }];
const station = [{ x: 90, z: 0 }];

describe('tourists with rolling luggage', () => {
  it('uses lodging-specific arrival and departure windows', () => {
    expect(touristTravelAt(13.99, 'hotel')).toBeNull();
    expect(touristTravelAt(14, 'hotel')).toBe('arrival');
    expect(touristTravelAt(16.99, 'hotel')).toBe('arrival');
    expect(touristTravelAt(17, 'hotel')).toBeNull();
    expect(touristTravelAt(7, 'hotel')).toBe('departure');
    expect(touristTravelAt(9.99, 'hotel')).toBe('departure');
    expect(touristTravelAt(10, 'hotel')).toBeNull();
    expect(touristTravelAt(14.99, 'apartment')).toBeNull();
    expect(touristTravelAt(15, 'apartment')).toBe('arrival');
    expect(touristTravelAt(10, 'apartment')).toBe('departure');
    expect(touristTravelAt(11, 'apartment')).toBeNull();
  });

  it('deterministically places luggage only near Prague lodging or transit hubs during travel windows', () => {
    const seed = Array.from({ length: 10_000 }, (_, i) => i + 1);
    const atHotel = seed.filter(s => touristLuggageTrip(0, 0, 15, s, hotel, station) === 'arrival');
    expect(atHotel.length).toBeGreaterThan(0);
    expect(touristLuggageTrip(0, 0, 12, 1, hotel, station)).toBeNull();
    expect(touristLuggageTrip(1000, 1000, 15, 1, hotel, station)).toBeNull();
    expect(touristLuggageTrip(0, 0, 15, 37, hotel, station)).toBe(touristLuggageTrip(0, 0, 15, 37, hotel, station));
    expect(touristLuggageTrip(90, 0, 8, 2, [], station)).toBeDefined();
  });

  it('targets the nearest lodging on arrival and nearest transit entrance on departure', () => {
    expect(touristDestination(0, 0, 'arrival', hotel, station)).toEqual(hotel[0]);
    expect(touristDestination(0, 0, 'departure', hotel, station)).toEqual(station[0]);
    expect(touristDestination(0, 0, 'arrival', [], station)).toBeNull();
  });
});
