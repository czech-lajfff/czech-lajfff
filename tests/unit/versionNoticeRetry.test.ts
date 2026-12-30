import { expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';
import { loadLate } from '../../src/core/loadLate';
import { VersionNotice } from '../../src/ui/VersionNotice';

vi.mock('../../src/core/loadLate', () => ({ loadLate: vi.fn((load: () => Promise<unknown>) => load()) }));
vi.mock('../../src/ui/VersionNotice', () => ({ VersionNotice: vi.fn(function () {}) }));

it('po neúspěšném načtení zkusí výzvu znovu až při další pravidelné kontrole', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { querySelector: () => ({ content: '0.1.0 aaaaaaaaaaaa' }) });
  vi.mocked(loadLate).mockRejectedValueOnce(new Error('Výpadek připojení'));
  const game = Object.create(Game.prototype) as Game;
  try {
    await game['startVersionNotice'](1000);
    expect(VersionNotice).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(999);
    expect(loadLate).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await vi.dynamicImportSettled();
    expect(loadLate).toHaveBeenCalledTimes(2);
    expect(VersionNotice).toHaveBeenCalledTimes(1);
    expect(VersionNotice).toHaveBeenCalledWith(expect.objectContaining({
      clientCommit: 'aaaaaaaaaaaa',
      intervalMs: 1000,
    }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(loadLate).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
