import { describe, expect, it } from 'vitest';
import { vitCathedralGroundAt } from '../../src/interiors/vitCathedralPlan';

describe('St Vitus Cathedral choir floor', () => {
  it('raises the walkable surface by one broad tread at each landing', () => {
    expect(vitCathedralGroundAt(0, -17.9)).toBe(0);
    expect(vitCathedralGroundAt(0, -19)).toBe(0.24);
    expect(vitCathedralGroundAt(0, -21.5)).toBe(0.48);
    expect(vitCathedralGroundAt(0, -24)).toBe(0.72);
  });

  it('keeps the narrower upper landings inside their visible platform footprints', () => {
    expect(vitCathedralGroundAt(6, -24)).toBe(0.48);
    expect(vitCathedralGroundAt(8, -24)).toBe(0);
    expect(vitCathedralGroundAt(0, -26)).toBe(0);
    expect(vitCathedralGroundAt(0, -22.8)).toBe(0.48);
  });

  it('returns to the nave datum outside the choir steps', () => {
    expect(vitCathedralGroundAt(0, 0)).toBe(0);
    expect(vitCathedralGroundAt(-9, -19)).toBe(0);
    expect(vitCathedralGroundAt(9, -21)).toBe(0);
  });
});
