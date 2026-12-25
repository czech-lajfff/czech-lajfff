import { describe, expect, it } from 'vitest';
import {
  carriageLift, CROSSING_LIFT, FOOTWAY_LIFT, PEDESTRIAN_LIFT, roadRank, SIDEWALK_LIFT,
} from '../../src/roads/surfaceLevels';

describe('surfaceLevels', () => {
  it('roadRank řadí třídy silnic od dálnice po obslužné cesty', () => {
    expect(roadRank('motorway')).toBe(7);
    expect(roadRank('trunk')).toBe(6);
    expect(roadRank('primary')).toBe(5);
    expect(roadRank('secondary')).toBe(4);
    expect(roadRank('tertiary')).toBe(3);
    expect(roadRank('unclassified')).toBe(2);
    expect(roadRank('residential')).toBe(2);
    expect(roadRank('busway')).toBe(2);
    expect(roadRank('living_street')).toBe(1);
    expect(roadRank('service')).toBe(0);
    expect(roadRank('service_minor')).toBe(0);
  });

  it('roadRank odstraňuje příponu _link a rank propojuje se základní třídou', () => {
    expect(roadRank('primary_link')).toBe(roadRank('primary'));
    expect(roadRank('secondary_link')).toBe(roadRank('secondary'));
    expect(roadRank('tertiary_link')).toBe(roadRank('tertiary'));
    expect(roadRank('trunk_link')).toBe(roadRank('trunk'));
  });

  it('roadRank pro neznámou třídu vrací výchozí jedničku', () => {
    expect(roadRank('unknown')).toBe(1);
    expect(roadRank('')).toBe(1);
    expect(roadRank('footway')).toBe(1);
    expect(roadRank('pedestrian')).toBe(1);
  });

  it('carriageLift roste s rankem: základ 0,04 m plus 4 mm za stupeň', () => {
    expect(carriageLift('motorway')).toBeCloseTo(0.068, 12);
    expect(carriageLift('primary')).toBeCloseTo(0.06, 12);
    expect(carriageLift('residential')).toBeCloseTo(0.048, 12);
    expect(carriageLift('service')).toBeCloseTo(0.04, 12);
    expect(carriageLift('unknown')).toBeCloseTo(0.044, 12);
    expect(carriageLift('motorway')).toBeGreaterThan(carriageLift('primary'));
    expect(carriageLift('primary')).toBeGreaterThan(carriageLift('residential'));
    expect(carriageLift('residential')).toBeGreaterThan(carriageLift('service'));
  });

  it('výšky pěších pásů jsou kladné a chodník leží nad zebrou, pěší zónou i pěšinou', () => {
    expect(SIDEWALK_LIFT).toBe(0.12);
    expect(CROSSING_LIFT).toBe(0.075);
    expect(PEDESTRIAN_LIFT).toBe(0.05);
    expect(FOOTWAY_LIFT).toBe(0.035);
    expect(SIDEWALK_LIFT).toBeGreaterThan(CROSSING_LIFT);
    expect(CROSSING_LIFT).toBeGreaterThan(PEDESTRIAN_LIFT);
    expect(PEDESTRIAN_LIFT).toBeGreaterThan(FOOTWAY_LIFT);
    expect(FOOTWAY_LIFT).toBeGreaterThan(0);
  });
});
