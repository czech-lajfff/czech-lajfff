import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TerrainData } from '../../src/data/types';
import type { RBWorkerMsg } from '../../src/world/regionBuildingsWorker';
import { RegionBuildings } from '../../src/world/RegionBuildings';

const ready: RBWorkerMsg = {
  t: 'ready', tiles: [], tile: 1000, x0: 0, z0: 0, buildings: 0,
  far: { position: new Float32Array(), color: new Uint8Array(), index: new Uint32Array(), ranges: [] }, ms: 1,
};
const terrain = { waterLevelAsl: 185.1 } as TerrainData;

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage!: (event: MessageEvent<RBWorkerMsg>) => void;
  onerror!: (event: { message: string }) => void;
  onmessageerror!: () => void;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { FakeWorker.instances.push(this); }
  send(data: RBWorkerMsg) { this.onmessage({ data } as MessageEvent<RBWorkerMsg>); }
}

function setup(windowTarget?: EventTarget) {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  FakeWorker.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('location', { href: 'https://example.test/' });
  if (windowTarget) vi.stubGlobal('window', windowTarget);
  const buildings = new RegionBuildings({} as never, {} as never);
  return { buildings };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('RegionBuildings po výpadku', () => {
  it('opakuje init po retryDelay, úspěch prodlevu vynuluje', () => {
    const { buildings } = setup();
    buildings.load('/region/buildings.bin', terrain, terrain);
    expect(buildings.state).toBe('loading');
    expect(FakeWorker.instances).toHaveLength(1);
    const w0 = FakeWorker.instances[0];
    w0.send({ t: 'error', message: 'HTTP 503' });
    expect(buildings.state).toBe('error');
    expect(w0.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1_999);
    expect(FakeWorker.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWorker.instances).toHaveLength(2);
    expect(buildings.state).toBe('loading');
    const w1 = FakeWorker.instances[1];
    w1.send({ t: 'error', message: 'HTTP 503' });
    expect(buildings.state).toBe('error');
    vi.advanceTimersByTime(3_999);
    expect(FakeWorker.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWorker.instances).toHaveLength(3);
    const w2 = FakeWorker.instances[2];
    w2.send(ready);
    expect(buildings.state).toBe('ready');
    expect(vi.getTimerCount()).toBe(0);

    // Po úspěchu začíná další výpadek znovu prodlevou 2 s, ne prodlouženou z předchozích pokusů.
    w2.send({ t: 'error', message: 'HTTP 503' });
    expect(buildings.state).toBe('error');
    vi.advanceTimersByTime(1_999);
    expect(FakeWorker.instances).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(FakeWorker.instances).toHaveLength(4);
  });

  it('po události online zkusí init hned bez čekání na retryDelay', () => {
    const events = new EventTarget();
    const { buildings } = setup(events);
    buildings.load('/region/buildings.bin', terrain, terrain);
    FakeWorker.instances[0].send({ t: 'error', message: 'HTTP 503' });
    expect(vi.getTimerCount()).toBe(1);
    events.dispatchEvent(new Event('online'));
    expect(FakeWorker.instances).toHaveLength(2);
    expect(buildings.state).toBe('loading');
    FakeWorker.instances[1].send(ready);
    expect(buildings.state).toBe('ready');
    expect(vi.getTimerCount()).toBe(0);
    buildings.dispose();
  });

  it('bez odpovědi workeru vyprší limit, worker se ukončí a naplánuje nový pokus', () => {
    const { buildings } = setup();
    buildings.load('/region/buildings.bin', terrain, terrain);
    const w0 = FakeWorker.instances[0];
    vi.advanceTimersByTime(29_999);
    expect(buildings.state).toBe('loading');
    vi.advanceTimersByTime(1);
    expect(buildings.state).toBe('error');
    expect(w0.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(2_000);
    expect(FakeWorker.instances).toHaveLength(2);
    FakeWorker.instances[1].send(ready);
    expect(buildings.state).toBe('ready');
    expect(vi.getTimerCount()).toBe(0);
    buildings.dispose();
  });

  it('průběžné zprávy o datech udrží načítání budov okolí 90 s bez opakování', () => {
    const { buildings } = setup();
    buildings.load('/region/buildings.bin', terrain, terrain);
    const w0 = FakeWorker.instances[0];
    for (let i = 1; i <= 9; i++) {
      vi.advanceTimersByTime(10_000);
      w0.send({ t: 'progress' });
      expect(buildings.state).toBe('loading');
    }
    expect(w0.terminate).not.toHaveBeenCalled();
    expect(FakeWorker.instances).toHaveLength(1);
    w0.send(ready);
    expect(buildings.state).toBe('ready');
    expect(vi.getTimerCount()).toBe(0);
    buildings.dispose();
  });

  it('po zastavení dat se lhůta počítá od poslední zprávy a pak vyprší', () => {
    const { buildings } = setup();
    buildings.load('/region/buildings.bin', terrain, terrain);
    const w0 = FakeWorker.instances[0];
    vi.advanceTimersByTime(10_000);
    w0.send({ t: 'progress' });
    vi.advanceTimersByTime(29_999);
    expect(buildings.state).toBe('loading');
    vi.advanceTimersByTime(1);
    expect(buildings.state).toBe('error');
    expect(w0.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    buildings.dispose();
  });
});
