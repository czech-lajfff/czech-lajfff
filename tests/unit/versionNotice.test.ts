import { afterEach, expect, it, vi } from 'vitest';
import { VersionNotice } from '../../src/ui/VersionNotice';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('sloučí mimořádné kontroly a mezi požadavky počká aspoň minutu', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  const doc = Object.assign(new EventTarget(), { hidden: false, baseURI: 'https://example.test/play/' });
  const fetchVersion = vi.fn().mockResolvedValue({ ok: false });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('fetch', fetchVersion);
  const notice = new VersionNotice({ clientCommit: 'aaaaaaaaaaaa', placement: () => null, save: () => false });
  expect(fetchVersion).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(500);
  notice.checkAfterFailure();
  notice.checkAfterFailure();
  await vi.advanceTimersByTimeAsync(59_499);
  expect(fetchVersion).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchVersion).toHaveBeenCalledTimes(2);

  notice.checkAfterFailure();
  await vi.advanceTimersByTimeAsync(59_999);
  notice.checkAfterFailure();
  expect(fetchVersion).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchVersion).toHaveBeenCalledTimes(3);
  expect(fetchVersion).toHaveBeenLastCalledWith(new URL('version.json', doc.baseURI), expect.objectContaining({ cache: 'no-store' }));
});
