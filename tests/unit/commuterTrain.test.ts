import { describe, it, expect } from 'vitest';
import { commuterCar, commuterFamily } from '../../src/transit/commuterTrain';
import { triCount } from '../../src/vehicles/colorGeo';
import { busColorFor } from '../../src/transit/models';

describe('reprezentativní soupravy podle linky', () => {
  it('nepřiděluje jednotku náhodně ani neznámým linkám', () => {
    expect(commuterFamily('R41')).toBe('singleDeck');
    expect(commuterFamily('S1')).toBe('singleDeck');
    expect(commuterFamily('S9')).toBe('doubleDeck');
    expect(commuterFamily('S65')).toBeUndefined();
    expect(busColorFor('136')).not.toBe(busColorFor('313'));
  });
  it('vložený vůz i obě čela mají levnější vzdálenou podobu', () => {
    for (const f of ['doubleDeck', 'singleDeck'] as const) for (const k of ['head','mid','tail'] as const) {
      const near = commuterCar(f,k,0), far = commuterCar(f,k,1);
      expect(triCount(near)).toBeLessThan(260);
      expect(triCount(far)).toBeLessThan(120);
      expect(triCount(far)).toBeLessThan(triCount(near));
      expect(near.boundingBox!.max.z - near.boundingBox!.min.z).toBeCloseTo(26.5, 0);
    }
  });
});
