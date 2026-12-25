import { expect, it, vi } from 'vitest';
import { DispatchRadio } from './radio';
import type { GameCtx } from '../core/ctx';

it('řadí hlášení bez překrytí, text i hlas obdrží stejnou zprávu', () => {
  vi.useFakeTimers();
  try {
    const say = vi.fn(), notify = vi.fn();
    const radio = new DispatchRadio({ audio: { say }, hud: { notify } } as unknown as GameCtx);
    radio.send(() => 'A');
    radio.send(() => 'B');
    expect(notify.mock.calls.map(x => x[0])).toEqual(['Dispečink: A']);
    vi.advanceTimersByTime(8000);
    radio.send(() => 'C');
    expect(say.mock.calls.map(x => x[0])).toEqual(['Dispečink: A', 'Dispečink: B', 'Dispečink: C']);
    expect(notify.mock.calls.map(x => x[0])).toEqual(say.mock.calls.map(x => x[0]));
  } finally { vi.useRealTimers(); }
});
