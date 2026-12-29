import { describe, expect, it } from 'vitest';
import { networkFailure, retryPlan } from '../../src/core/startRetry';
import { StartHttpError } from '../../src/core/startResources';
import { MapDownloadError, mapDownloadFailed } from '../../src/core/startError';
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
  it.each([404, 410])('po odstranění dat starého vydání (HTTP %i) potřebuje novou stránku', async status => {
    const error = await Promise.reject(new StartHttpError('terrain.bin', status)).catch(mapDownloadFailed).catch(e => e);
    expect(error).toBeInstanceOf(MapDownloadError);
    expect(retryPlan(error, false, false)).toBe('wait');
    expect(retryPlan(error, false, true)).toBe('reload');
  });
  it('dočasný výpadek serveru zachová opakování na stejné stránce', () => {
    const error = new MapDownloadError('x', { cause: new StartHttpError('index.json', 503) });
    expect(retryPlan(error, false, true)).toBe('restart');
  });
  it('po návratu sítě se sám opakuje jen síťový pád', () => {
    expect(networkFailure(map, true)).toBe(true);
    expect(networkFailure(new NetworkTimeoutError('x', 1, true), true)).toBe(true);
    expect(networkFailure(new TypeError('import'), false)).toBe(true);
    expect(networkFailure(new Error('out of memory'), true)).toBe(false);
  });
});
