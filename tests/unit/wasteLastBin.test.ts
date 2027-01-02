import { expect, it, vi } from 'vitest';
import { WasteJob } from '../../src/activities/wasteJob';

const proto = WasteJob.prototype as unknown as { finish(this: unknown, completed?: boolean): void; updateCrew(this: unknown, dt: number, s: unknown, crew: unknown): void };

/** Řidičská směna se třemi stanovišti, poslední nádobu posádka právě vrátila a ještě nenastoupila. */
function setup(aboard: boolean) {
  const earn = vi.fn(), nothing = () => {};
  const truck = { pos: { x: 0, z: 0, y: 0 }, speed: 0, heading: 0 };
  const crew = { aboard, dispose: nothing };
  const s = { truck, crew, last: true, index: 2, route: [{ drive: { x: 0, z: 0 } }, { drive: { x: 0, z: 0 } }, { drive: { x: 0, z: 0 } }], real: false,
    emptied: 3, elapsed: 100, tramBlockedSeconds: 0, reversingScratches: 0, bins: [], mate: null,
    spot: { removeFromParent: nothing, geometry: { dispose: nothing }, material: { dispose: nothing } }, hopper: { dispose: nothing } };
  const job = Object.assign(Object.create(WasteJob.prototype), {
    shift: s, gripBin: nothing, record: nothing, maps: { setMissionPoint: nothing }, vehicles: { removeVehicle: nothing, current: null },
    stations: () => ({ truck, half: 4, box: {}, panel: {}, door: {} }),
    ctx: { audio: { stopWasteHydraulics: nothing }, economy: { earn }, hud: { notify: nothing, dialog: nothing }, outdoors: true, player: { pos: { x: 0, z: 0 } } },
  });
  return { job, s, crew, earn };
}

it('směna ukončená před nástupem posádky započte i poslední vrácenou nádobu', () => {
  const { job, earn } = setup(false);
  proto.finish.call(job);
  expect(earn.mock.calls.map((c) => c[0])).toEqual([45 * 3]);
});

it('běžný konec po nástupu posádky ji nezapočte dvakrát', () => {
  const { job, s, crew, earn } = setup(true);
  proto.updateCrew.call(job, 0.1, s, crew);
  expect(earn.mock.calls.map((c) => c[0])).toEqual([45 * 3]);
});
