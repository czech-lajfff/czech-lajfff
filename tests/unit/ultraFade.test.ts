import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { TOWERS } from '../../src/world/landmarkRules';
import { fadeTo, holds, outlineDistance } from '../../src/world/ultra/landmarks/landmarkField';
import { MODELS } from '../../src/world/ultra/landmarks/models';

describe('prolnutí podrobných památek Ultra', () => {
  it('po zastavení kdekoli v pásmu doběhne do půl sekundy a rastr nezůstane', () => {
    for (let d = 100; d <= 140; d++) for (const start of [true, false]) for (const from of [0, 5, 11, 16]) {
      let on = start, mask = from;
      for (let t = 0; t < 0.5; t += 1 / 60) { on = holds(on, d, 120, 20); mask = fadeTo(mask, on, 1 / 60); }
      expect(mask).toBe(on ? 0 : 16);
    }
  });
  it('na hranici se podoby nestřídají: vypíná se dál, než se zapíná', () => {
    let on = false, changes = 0;
    for (let i = 0; i < 600; i++) { const next = holds(on, 120 + 8 * Math.sin(i), 120, 20); if (next !== on) changes++; on = next; }
    expect(changes).toBe(0);
    expect([holds(false, 109, 120, 20), holds(false, 111, 120, 20), holds(true, 129, 120, 20), holds(true, 131, 120, 20)]).toEqual([true, false, true, false]);
  });
  it('kolejová hala je podrobná uvnitř a nejméně 60 m kolem obrysu', () => {
    const t = TOWERS.find((s) => s.key === 'stationHall')!, { near, outline } = MODELS.stationHall, d = (x: number, y: number, z: number) => outlineDistance(new Vector3(x, y, z), t.w!, t.d!, 19);
    expect(outline).toBe(true);
    expect([d(0, 2, 0), d(116, 2, 34), d(-60, 18, -20)]).toEqual([0, 0, 0]);
    expect(d(t.w! / 2 + 60, 2, 0)).toBeCloseTo(60); expect(d(0, 2, -t.d! / 2 - 60)).toBeCloseTo(60);
    for (const e of [d(t.w! / 2 + 60, 2, 0), d(0, 79, 0)]) expect(holds(false, e, near! - 40, 20)).toBe(true);
  });
});
