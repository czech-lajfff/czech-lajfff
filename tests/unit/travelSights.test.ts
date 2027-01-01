import { describe, expect, it, vi } from 'vitest';
import list from '../../src/data/travelSights.json';
import { LandmarkQueue, type PendingLandmark } from '../../src/world/landmarkQueue';
import { travelSightsAt } from '../../src/world/travelSights';
import { travelSights } from '../lib/travel-sights';

const museum = [689.94, 955.75], e6 = { x: 734.3, z: 763 };

describe('vzdálenější památky u cílů přesunu', () => {
  it('seznam odpovídá datům (jinak npx vite-node tools/build-travel-sights.ts)', { timeout: 300_000 }, () => {
    expect(list).toEqual(travelSights());
  });

  it('od východu Muzeum E6 čeká na Národní muzeum, i když se značka vchodu posunula', () => {
    expect(travelSightsAt(e6.x, e6.z)).toEqual([museum]);
    expect(travelSightsAt(735.53, 764.88, [e6])).toEqual([museum]);
  });

  it('cíl bez záznamu si nepůjčí sousední (skutečné blízké vchody Hlavního nádraží a Můstku)', () => {
    expect(travelSightsAt(943.9, 401.2)).not.toEqual([]);
    expect(travelSightsAt(928.3, 400.5)).toEqual([]);
    expect(travelSightsAt(137.9, 326)).not.toEqual([]);
    expect(travelSightsAt(131.2, 336.7)).toEqual([]);
    expect(travelSightsAt(e6.x + 1, e6.z)).toEqual([]);
    expect(travelSightsAt(e6.x, e6.z, [{ x: 0, z: 0 }])).toEqual([]);
  });

  it('fronta vrátí blízké a vyjmenované, ostatní ne', () => {
    const run = vi.fn();
    const pending: PendingLandmark<never>[] = [{ x: 10, z: 0, run }, { x: museum[0], z: museum[1], radius: 120, run }, { x: 900, z: 900, run }];
    const queue = new LandmarkQueue(pending as never);
    expect(queue.waiting(0, 0, 150).map((s) => s.x)).toEqual([10]);
    expect(queue.waiting(0, 0, 150, [museum])).toEqual([{ x: 10, z: 0, radius: 220 }, { x: museum[0], z: museum[1], radius: 120 }]);
    expect(run).not.toHaveBeenCalled();
  });
});
