import { describe, expect, it } from 'vitest';
import { networkFailure, retryPlan } from '../../src/core/startRetry';
import { MapDownloadError } from '../../src/core/startError';
import { NetworkTimeoutError } from '../../src/data/networkDeadline';

describe('nový pokus po nepovedeném startu', () => {
  const map = new MapDownloadError('x');
  it('bez připojení nic neobnovuje a čeká', () => {
    expect(retryPlan(map, false, false)).toBe('wait');
    expect(retryPlan(new Error('import'), false, false)).toBe('wait');
  });
  it('data mapy stáhne znovu na téže stránce, dokud simulace nevznikla', () => {
    expect(retryPlan(map, false, true)).toBe('restart');
    expect(retryPlan(map, true, true)).toBe('reload');
    expect(retryPlan(new Error('import'), false, true)).toBe('reload');
  });
  it('po návratu sítě se sám opakuje jen síťový pád', () => {
    expect(networkFailure(map, true)).toBe(true);
    expect(networkFailure(new NetworkTimeoutError('x', 1, true), true)).toBe(true);
    expect(networkFailure(new TypeError('import'), false)).toBe(true);
    expect(networkFailure(new Error('out of memory'), true)).toBe(false);
  });
});
