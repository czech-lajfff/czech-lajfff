// Graf silnic po výpadku sítě: hra na něj nečeká, stažení se ale zkouší dál.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoadsDownloadError, retryRoads } from '../../src/roads/roadRetry';

afterEach(() => vi.useRealTimers());

describe('opakované stažení grafu silnic', () => {
  it('po výpadku ohlásí první neúspěch a zkouší dál s rostoucí prodlevou', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const onFail = vi.fn(), failed = vi.fn(), done = vi.fn();
    const download = retryRoads(async () => {
      if (++calls < 3) throw new RoadsDownloadError('síť');
      return 'graf';
    }, onFail);
    void download.failed.then(failed);
    void download.done.then(done);
    await vi.advanceTimersByTimeAsync(0);
    expect(failed).toHaveBeenCalledWith(null);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1999);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(done).toHaveBeenCalledWith('graf');
    expect(onFail.mock.calls).toEqual([[1], [2]]);
  });

  it('trvalou chybu (404, vadná data) neopakuje', async () => {
    const load = vi.fn(async () => { throw new Error('HTTP 404'); }), onFail = vi.fn();
    await expect(retryRoads(load, onFail).done).rejects.toThrow('HTTP 404');
    expect(load).toHaveBeenCalledOnce();
    expect(onFail).not.toHaveBeenCalled();
  });
});
