import { describe, expect, it } from 'vitest';
import { roadHazard } from '../../src/city/pedHazard';
import {
  FOOT_ROADS, runnerHours, SIDEWALK_ROADS, TRANSIT_CROSS_BAND, TRANSIT_MARGIN, vehicleBlocksCrossing, groundHolds, steppedPath } from '../../src/city/pedLogic';

describe('čas pražských běžců v parcích', () => {
  it('běžci se objevují jen během ranního a podvečerního běžeckého okna místního času', () => {
    expect([5.49, 10, 12, 15.99, 20.5, 23].map(runnerHours)).toEqual([false, false, false, false, false, false]);
    expect([5.5, 7, 9.99, 16, 18, 20.49].map(runnerHours)).toEqual([true, true, true, true, true, true]);
    expect(runnerHours(29.5)).toBe(true); // hours are normalised across midnight
    expect(runnerHours(Number.NaN)).toBe(false);
  });
});

// Vůz v počátku jedoucí +z rychlostí 10 m/s, půldélka 2 m, půlšířka 1 m.
const vehicle = (z = 0, y = 0, speed = 10) => roadHazard(0, y, z, 0, speed, 2, 1);
// Přechod východo-západně napříč dráhou vozu ve vzdálenosti az.
const crossing = (az: number, len = 10, speed = 1) => ({
  pts: [0, 0, -5, az, 5, az] as readonly number[], len, speed,
});

describe('pedLogic vehicleBlocksCrossing', () => {
  it('bez vozu nebo v jiné výškové hladině čekání nevynucuje, v téže hladině ano', () => {
    expect(vehicleBlocksCrossing(0, crossing(10), null)).toBe(false);
    expect(vehicleBlocksCrossing(0, crossing(10), vehicle(0, 5))).toBe(false);
    expect(vehicleBlocksCrossing(0, crossing(10), vehicle(0, 2))).toBe(false);
    expect(vehicleBlocksCrossing(4.5, crossing(10), vehicle(0, 5))).toBe(true);
  });

  it('blížící se vůz napříč přechodem přechod blokuje', () => {
    expect(vehicleBlocksCrossing(0, crossing(10), vehicle())).toBe(true);
    expect(vehicleBlocksCrossing(0, crossing(20), vehicle())).toBe(true);
  });

  it('daleký přechod ani přechod, který vůz už minul, blokování nevyvolají', () => {
    expect(vehicleBlocksCrossing(0, crossing(100), vehicle())).toBe(false);
    expect(vehicleBlocksCrossing(0, crossing(-10), vehicle())).toBe(false);
    expect(vehicleBlocksCrossing(0, crossing(10), vehicle(0, 0, 0))).toBe(false);
  });

  it('přechod rovnoběžný s vozem vedle jeho dráhy ho neblokuje', () => {
    const parallel = { pts: [0, 0, -10, 10, -10, 20] as readonly number[], len: 10, speed: 1 };
    expect(vehicleBlocksCrossing(0, parallel, vehicle())).toBe(false);
  });

  it('blokování závisí i na čase přejití: rychlý chodec stihne přejít dřív, pomalý ne', () => {
    // Přechod 30 m před vozem: vůz tam dojede za zhruba 2,6 s.
    expect(vehicleBlocksCrossing(0, crossing(30, 10, 50), vehicle())).toBe(false);
    expect(vehicleBlocksCrossing(0, crossing(30, 10, 1), vehicle())).toBe(true);
  });

  it('sady silnic pro chodníky a pěší cesty a konstanty pásu MHD drží očekávané hodnoty', () => {
    expect([...SIDEWALK_ROADS].sort()).toEqual([
      'living_street', 'primary', 'primary_link', 'residential', 'secondary',
      'secondary_link', 'tertiary', 'tertiary_link', 'unclassified',
    ].sort());
    expect([...FOOT_ROADS].sort()).toEqual(['footway', 'path', 'pedestrian', 'steps']);
    expect(SIDEWALK_ROADS.has('motorway')).toBe(false);
    expect(SIDEWALK_ROADS.has('footway')).toBe(false);
    expect(FOOT_ROADS.has('residential')).toBe(false);
    expect(TRANSIT_CROSS_BAND).toBe(2.5);
    expect(TRANSIT_MARGIN).toBe(1.5);
  });
});

it('slabý stroj drží změřenou výšku chodce, jen dokud se nepohne, nikdo ji nepřepíše a neuplyne pár snímků', () => {
  const ped = { id: 0, x: 0, y: 2, z: 0, gx: 0, gy: 2, gz: 0 };
  expect(groundHolds(ped, 0.2, 0, 1)).toBe(true);
  expect(groundHolds(ped, 0.3, 0, 1)).toBe(false);
  expect(groundHolds(ped, 0, 0, 15)).toBe(false);
  expect(groundHolds({ ...ped, y: 3 }, 0, 0, 1)).toBe(false);
  expect(groundHolds({ id: 0, x: 0, y: 2, z: 0 }, 0, 0, 1)).toBe(false);
});

it('na schodech a mostech se výška chodce měří vždy', () => {
  expect([steppedPath(false, 'steps'), steppedPath(true, 'footway'), steppedPath(false, 'footway'), steppedPath(false, undefined)]).toEqual([true, true, false, false]);
});
