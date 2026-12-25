import { afterEach, describe, expect, it, vi } from 'vitest';
import { networkDeadline } from '../../src/data/networkDeadline';

afterEach(() => vi.useRealTimers());

describe('síťová lhůta nečinnosti', () => {
  it('měří od posledního přijatého bloku a skutečně ustrnulé čtení ukončí', async () => {
    vi.useFakeTimers();
    const watch = networkDeadline(20, () => new Error('timeout'));
    let error: Error | undefined;
    const rejected = watch.timeout.catch(reason => { error = reason; });
    await vi.advanceTimersByTimeAsync(19);
    watch.touch();
    await vi.advanceTimersByTimeAsync(19);
    expect(error).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await vi.runOnlyPendingTimersAsync();
    await rejected;
    expect(error?.message).toBe('timeout');
    expect(vi.getTimerCount()).toBe(0);
    watch.stop();
  });

  it('přečte už zařazený blok před vyhodnocením lhůty', async () => {
    vi.useFakeTimers();
    let watch!: ReturnType<typeof networkDeadline>;
    // Událost s už doručeným blokem čeká ve frontě před hlídacím timerem.
    const block = new Promise<void>(resolve => setTimeout(resolve, 20)).then(() => watch.touch());
    watch = networkDeadline(20, () => new Error('timeout'));
    let expired = false;
    void watch.timeout.catch(() => { expired = true; });
    await vi.advanceTimersByTimeAsync(20);
    await block;
    expect(expired).toBe(false);
    watch.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
