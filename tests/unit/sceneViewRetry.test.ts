import { expect, it, vi } from 'vitest';
import { SceneView } from '../../src/render/SceneView';

const loads = vi.hoisted(() => [] as { resolve: (m: unknown) => void; reject: (e: Error) => void }[]);
vi.mock('../../src/core/loadLate', () => ({ loadLate: () => new Promise((resolve, reject) => { loads.push({ resolve, reject }); }) }));

it('pozdě selhané první stažení Ultry nevypne Ultru zapnutou znovu', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  class Pipeline { setParts() {} dispose() {} }
  class World { setParts() {} setTitleLayers() {} dispose() {} enable() {} prepare() { return Promise.resolve(); } }
  const view = Object.assign(Object.create(SceneView.prototype), { renderer: {}, wanted: false, live: false, off: [], titleDepth: 0, attempt: 0, world: null, pipeline: null });
  const context = () => ({} as never);
  view.setUltra(true, context);
  view.setUltra(false, context);
  view.setUltra(true, context);
  const second = view.pending as Promise<void>;
  loads[0].reject(new Error('síť'));
  loads[1].reject(new Error('síť'));
  await new Promise((r) => setTimeout(r));
  loads[2].resolve({ UltraPipeline: Pipeline });
  loads[3].resolve({ UltraWorld: World });
  await second;
  expect(view.wanted).toBe(true);
  expect(view.live).toBe(true);
});
