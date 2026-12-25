import { describe, expect, it } from 'vitest';
import {
  BIN_LIFT_SECONDS, BIN_LOWER_SECONDS, BIN_TIP_SECONDS, binLiftPose, binLowerAngle, HOURLY_RATE,
} from '../../src/activities/wasteLogic';

const MAX = 2.45;

describe('wasteLogic spouštění nádoby', () => {
  it('binLowerAngle při nulovém nebo neplatném čase drží počáteční úhel oříznutý na maximum', () => {
    expect(binLowerAngle(MAX, 0)).toBe(MAX);
    expect(binLowerAngle(MAX, -3)).toBe(MAX);
    expect(binLowerAngle(MAX, Number.NaN)).toBe(MAX);
    expect(binLowerAngle(99, 0)).toBe(MAX);
    expect(binLowerAngle(1.25, 0)).toBe(1.25);
  });

  it('binLowerAngle při neplatném počátečním úhlu vrací nulu a při nekonečném čase skončí na nule', () => {
    expect(binLowerAngle(0, 1)).toBe(0);
    expect(binLowerAngle(-2, 1)).toBe(0);
    expect(binLowerAngle(Number.NaN, 1)).toBe(0);
    expect(binLowerAngle(Number.POSITIVE_INFINITY, 1)).toBe(0);
    expect(binLowerAngle(MAX, Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('binLowerAngle spouští plynule: v polovině doby z maxima zbývá polovina úhlu', () => {
    expect(binLowerAngle(MAX, BIN_LOWER_SECONDS / 2)).toBeCloseTo(MAX / 2, 10);
    expect(binLowerAngle(MAX, BIN_LOWER_SECONDS)).toBe(0);
    expect(binLowerAngle(MAX, BIN_LOWER_SECONDS + 10)).toBe(0);
  });

  it('doba spouštění se zmenšuje s počátečním úhlem, takže z poloviny se skončí rychleji', () => {
    const half = MAX / 2;
    // Z polovičního úhlu trvá celé spuštění polovinu času.
    expect(binLowerAngle(half, BIN_LOWER_SECONDS / 2)).toBe(0);
    expect(binLowerAngle(half, BIN_LOWER_SECONDS / 4)).toBeCloseTo(half / 2, 10);
    // Ze stejného okamžiku je níže, než když se pouští z maxima.
    expect(binLowerAngle(half, 1)).toBeLessThan(binLowerAngle(MAX, 1));
  });

  it('binLowerAngle po celou dobu jen klesá', () => {
    const samples = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map(t => binLowerAngle(MAX, t));
    for (let i = 1; i < samples.length; i++) expect(samples[i]).toBeLessThanOrEqual(samples[i - 1]);
    expect(samples[0]).toBe(MAX);
    expect(samples[samples.length - 1]).toBe(0);
  });

  it('binLiftPose ve fázi spouštění používá tentýž úhel pro nádobu i příčník a víko naklání opačně', () => {
    const pose = binLiftPose({ phase: 'lower', elapsed: 0, startAngle: MAX, emptied: false });
    expect(pose.binAngle).toBe(MAX);
    expect(pose.crossbarAngle).toBe(MAX);
    expect(pose.lidAngle).toBeCloseTo(-1.9, 10);
    const resting = binLiftPose({ phase: 'cycle', elapsed: 0 });
    expect(resting).toEqual({ binAngle: 0, crossbarAngle: 0, lidAngle: 0 });
  });

  it('celkový čas výsypu je zdvih, výdrž a spuštění a hodinová sazba drží modelovou hodnotu', () => {
    expect(BIN_LIFT_SECONDS).toBe(4);
    expect(BIN_LOWER_SECONDS).toBe(4);
    expect(BIN_TIP_SECONDS).toBe(10);
    expect(HOURLY_RATE).toBe(140);
  });
});
