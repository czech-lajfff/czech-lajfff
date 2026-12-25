import { describe, expect, it } from 'vitest';
import { defaultRoadLimit, legalRoadLimit, parseMaxspeed } from '../../src/data/roadSpeed.mjs';

describe('rychlostní limity silničního grafu', () => {
  it('použije značení OSM před zákonným výchozím limitem', () => {
    expect(legalRoadLimit('30', 'residential')).toBe(30);
    expect(legalRoadLimit('50 mph', 'residential')).toBe(80);
    expect(legalRoadLimit('CZ:urban', 'trunk')).toBe(50);
    expect(legalRoadLimit('130', 'motorway')).toBe(130);
    expect(legalRoadLimit(undefined, 'trunk', true)).toBe(80);
  });

  it('chybějící či nečíselný tag spadne na výchozí limit pro Prahu', () => {
    expect(defaultRoadLimit('residential')).toBe(50);
    expect(defaultRoadLimit('service')).toBe(50);
    expect(defaultRoadLimit('motorway')).toBe(80);
    expect(defaultRoadLimit('motorway_link')).toBe(80);
    expect(defaultRoadLimit('trunk', true)).toBe(80);
    expect(defaultRoadLimit('living_street')).toBe(20);
    expect(defaultRoadLimit('pedestrian')).toBe(20);
    expect(legalRoadLimit(undefined, 'residential')).toBe(50);
    expect(legalRoadLimit('signals', 'residential')).toBe(50);
  });

  it('zachová dosavadní interpretaci typických značek', () => {
    expect(parseMaxspeed('30')).toBe(30);
    expect(parseMaxspeed('30,5')).toBe(31);
    expect(parseMaxspeed('walk')).toBe(6);
    expect(parseMaxspeed('0')).toBeUndefined();
    expect(parseMaxspeed('signals')).toBeUndefined();
  });
});
