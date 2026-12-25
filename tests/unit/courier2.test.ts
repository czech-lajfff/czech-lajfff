import { describe, it, expect } from 'vitest';
import { courierWalkingSpeed } from '../../src/vehicles/bikeLogic';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { decodeRoads, encodeRoads, ROAD_CLASSES, EDGE } from '../../src/data/roadCodec.mjs';
import { nearestStops, deliveryLeg, mealTemperature, doorstepResult, courierPreparationSeconds, courierBikeMayRide, courierBikeInWalkingZone } from '../../src/activities/courierLogic';

describe('rozvoz více objednávek', () => {
  it('nabídne blízké dveře jako první, bez přepsání nabídky', () => {
    const stops = [
      { x: 6, z: 0 },
      { x: 0, z: 1 },
      { x: 3, z: 2 },
    ];
    expect(nearestStops({ x: 0, z: 0 }, stops)).toEqual([stops[1], stops[2], stops[0]]);
  });
  it('pozdější zastávka přidá čas i odměnu, ale neúčtuje znovu první úsek', () => {
    const a = deliveryLeg(800, 1, true),
      b = deliveryLeg(1200, 3, true);
    expect(a.seconds + b.seconds).toBe(1680);
    expect(a.base + b.base).toBe(112); // 240 Kč za plánovanou hodinu před dýškem
    expect(deliveryLeg(1200, 3, false).seconds).toBeLessThan(b.seconds);
    expect(deliveryLeg(1200, 2, true).seconds).toBeLessThan(b.seconds);
  });
  it('teplota klesá podle uplynulého času, okolí a izolace termobatohu', () => {
    expect(mealTemperature(0, true, 20)).toBe(76);
    expect(mealTemperature(3600, true, 20)).toBe(49);
    expect(mealTemperature(3600, false, 20)).toBeLessThan(mealTemperature(3600, true, 20));
    expect(mealTemperature(3600, true, 0)).toBeLessThan(mealTemperature(3600, true, 20));
  });
  it('chladnutí jídla snižuje hodnocení a spropitné, základní odměnu nemění', () => {
    const rate = (age: number) => doorstepResult(60, 400, 800, 0, mealTemperature(age), true);
    expect(rate(10)).toMatchObject({ reward: 73, stars: 5, tip: 13 });
    expect(rate(2400)).toMatchObject({ reward: 66, stars: 4, tip: 6 });
    expect(rate(5400)).toMatchObject({ reward: 60, stars: 3, tip: 0 });
    expect(doorstepResult(60, 400, 800, 0, 50, true)).toMatchObject({ stars: 3, tip: 0 });
    expect(doorstepResult(60, -5, 800, 0, null, true).tip).toBe(0);
  });
  it('příprava se liší podle typu podniku, další položky se připravují souběžně', () => {
    expect(courierPreparationSeconds('restaurant', 1, true)).toBe(420);
    expect(courierPreparationSeconds('fast_food', 1, true)).toBe(240);
    expect(courierPreparationSeconds('restaurant', 3, true)).toBe(510);
    expect(courierPreparationSeconds('restaurant', 3, false)).toBe(8);
  });
  it('kurýrní trasa pěší zónu překonává pěšky', () => {
    expect(courierBikeMayRide('residential')).toBe(true);
    expect(courierBikeMayRide('cycleway')).toBe(true);
    expect(courierBikeMayRide('pedestrian')).toBe(false);
    expect(courierBikeMayRide('square')).toBe(false);
    expect(courierBikeMayRide('pedestrian', 4)).toBe(true);
    expect(courierWalkingSpeed(4, 4.1, 0.1)).toBeCloseTo(3.8);
    expect(courierWalkingSpeed(1, 3, 0.1)).toBeCloseTo(5 / 3.6);
    expect(courierWalkingSpeed(-4, -4.1, 0.1)).toBeCloseTo(-3.8);
  });
  it('omezuje jen hranu, po které kolo skutečně jede, a respektuje cyklotrasu', () => {
    const ways = ['residential', 'pedestrian', 'pedestrian'].map((cls, i) => ({
      id: i + 1, cls: ROAD_CLASSES.indexOf(cls), lanes: 1, speed: 20, w: 4, flags: 0, surf: 0, name: -1,
    }));
    const nodes = [0, 3, 10].flatMap(z => [{ x: 0, z, flags: 0 }, { x: 50, z, flags: 0 }]);
    const edges = [0, 1, 2].map((way, i) => ({ a: i * 2, b: i * 2 + 1, way,
      flags: EDGE.FOOT | (i === 0 || i === 2 ? EDGE.BIKE_F | EDGE.BIKE_B : 0), shape: [] }));
    const graph = new RoadGraph(decodeRoads(encodeRoads({ nodes, ways, edges, names: [] })));
    expect(courierBikeInWalkingZone(graph, 25, 0)).toBe(false);
    expect(courierBikeInWalkingZone(graph, 25, 3)).toBe(true);
    expect(courierBikeInWalkingZone(graph, 25, 10)).toBe(false);
  });

});
