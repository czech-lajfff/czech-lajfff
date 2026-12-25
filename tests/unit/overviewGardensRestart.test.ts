import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TerrainData, WorldManifest, BaseData } from '../../src/data/types';
import { WorldStream } from '../../src/world/WorldStream';

const workers: { sent: string[]; onmessage?: (e: { data: unknown }) => void; onerror?: (e: { message: string; preventDefault(): void }) => void }[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  workers.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('location', { href: 'http://localhost/' });
  vi.stubGlobal('window', { addEventListener() {}, setInterval: () => 0, setTimeout: () => 0 });
  vi.stubGlobal('Worker', class { sent: string[] = []; constructor() { workers.push(this); } postMessage(m: { t: string }) { this.sent.push(m.t); } terminate() {} });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const stream = () => new WorldStream({ bbox: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, tileSize: 500, list: [] } as unknown as WorldManifest, {} as BaseData, new ArrayBuffer(0), {} as TerrainData, '/data/');
const say = (data: unknown) => workers.at(-1)!.onmessage!({ data });
const crash = () => workers.at(-1)!.onerror!({ message: 'pád', preventDefault() {} });
const asked = () => workers.at(-1)!.sent.includes('gardens');
const patch = (last: boolean) => say({ t: 'overviewPatch', x: 0, y: 0, px: 512, rgba: new ArrayBuffer(0), last });

it('zahrady se žádají až po startu hry i po přehledu města, v obou pořadích', () => {
  const a = stream();
  a.loadFar();
  say({ t: 'farDone', ms: 5 });
  expect(asked()).toBe(false);
  a.loadGardens();
  expect(asked()).toBe(true);
  const b = stream();
  b.loadFar();
  b.loadGardens();
  expect(asked()).toBe(false);
  say({ t: 'farDone', ms: 5 });
  expect(asked()).toBe(true);
});

it('po dvou pádech při malování zahrady vzdá a město se načítá dál', () => {
  const world = stream(), fatal = vi.fn();
  world.onFatal = fatal;
  world.loadFar();
  say({ t: 'farDone', ms: 5 });
  world.loadGardens();
  patch(false);
  crash();
  expect(asked()).toBe(true);
  crash();
  expect(asked()).toBe(false);
  expect(world.gardens).toBe('failed');
  expect(workers).toHaveLength(3);
  expect(fatal).not.toHaveBeenCalled();
});

it('pády po domalování se zahradám nepočítají a znovu se nemalují', () => {
  const world = stream();
  world.loadFar();
  say({ t: 'farDone', ms: 5 });
  world.loadGardens();
  patch(true);
  crash();
  crash();
  expect(world.gardens).toBe('done');
  expect(asked()).toBe(false);
});
