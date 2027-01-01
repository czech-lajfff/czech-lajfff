import { afterEach, expect, it, vi } from 'vitest';
import { queueArrayUpload } from '../../src/render/arrayUpload';
import { UltraTrees, type UltraTreesContext } from '../../src/world/ultra/green/UltraTrees';

vi.mock('../../src/render/arrayUpload', () => ({ queueArrayUpload: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('při 404 normálové mapy nezařadí ani už dekódovanou barvu kůry', async () => {
  let reply!: (r: Response) => void;
  const normal = new Promise<Response>(resolve => { reply = resolve; });
  vi.stubGlobal('fetch', (url: string) => url.endsWith('kura-n.webp') ? normal : Promise.resolve(new Response()));
  const { trees, getImageData, terminate } = prepareTrees();
  const loading = trees.load();
  await vi.waitFor(() => expect(getImageData).toHaveBeenCalledTimes(8));
  reply(new Response(null, { status: 404 }));
  await expect(loading).rejects.toThrow('kura-n.webp: 404');
  expect(queueArrayUpload).not.toHaveBeenCalled();
  expect(terminate).toHaveBeenCalledOnce();
});

function prepareTrees() {
  const terminate = vi.fn();
  vi.stubGlobal('Worker', class extends EventTarget {
    terminate = terminate;
    postMessage({ t }: { t: string }) {
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: { t } })));
    }
  });
  const trees = new UltraTrees({ rings: { refresh() {} } } as unknown as UltraTreesContext);
  vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
  const pixels = { data: new Uint8ClampedArray(512 * 512 * 4) };
  const getImageData = vi.fn(() => pixels);
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData }) }) });
  return { trees, getImageData, terminate };
}

it('při chybě nahrání kůry ukončí worker neúspěšné instance', async () => {
  vi.stubGlobal('fetch', async () => new Response());
  const { trees, terminate } = prepareTrees();
  const error = new Error('druhá vrstva');
  vi.mocked(queueArrayUpload).mockRejectedValueOnce(error);
  await expect(trees.load()).rejects.toBe(error);
  expect(queueArrayUpload).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
});

it.each(['message', 'error'] as const)('po události %s odebere oba posluchače požadavku', async event => {
  const workers: TestWorker[] = [];
  class TestWorker extends EventTarget {
    onerror?: (e: ErrorEvent) => void;
    readonly terminate = vi.fn();
    readonly postMessage = vi.fn();
    constructor() { super(); workers.push(this); }
  }
  vi.stubGlobal('Worker', TestWorker);
  const added = vi.spyOn(TestWorker.prototype, 'addEventListener');
  const removed = vi.spyOn(TestWorker.prototype, 'removeEventListener');
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    const trees = new UltraTrees({ rings: { refresh() {} } } as unknown as UltraTreesContext);
    const answer = trees['ask']({ t: 'atlas' });
    const worker = workers[0];
    const expected = event === 'message'
      ? expect(answer).resolves.toMatchObject({ t: 'atlas' })
      : expect(answer).rejects.toThrow('selhání workeru');
    if (event === 'message') {
      worker.dispatchEvent(new MessageEvent('message', { data: { t: 'kind' } }));
      expect(removed).not.toHaveBeenCalled();
      worker.dispatchEvent(new MessageEvent('message', { data: { t: 'atlas' } }));
    } else {
      const error = Object.assign(new Event('error', { cancelable: true }), { message: 'selhání workeru' }) as ErrorEvent;
      worker.onerror?.(error);
      worker.dispatchEvent(error);
    }
    await expected;
    for (const [type, listener] of added.mock.calls) expect(removed).toHaveBeenCalledWith(type, listener);
    expect(removed).toHaveBeenCalledTimes(2);
    if (event === 'error') {
      expect(worker.terminate).toHaveBeenCalledOnce();
      trees['request']('lipa');
      expect(workers).toHaveLength(1);
      now.mockReturnValue(60_000);
      trees['request']('lipa');
      expect(workers).toHaveLength(2);
      expect(workers[1].postMessage).toHaveBeenCalledWith({ t: 'kind', kind: 'lipa' });
    }
  } finally {
    added.mockRestore();
    removed.mockRestore();
    now.mockRestore();
  }
});
