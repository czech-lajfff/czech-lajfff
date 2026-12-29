import { expect, it, vi } from 'vitest';
import { TaxiJob } from '../../src/activities/TaxiJob';
import { LANDMARKS, isGameplayTarget } from '../../src/data/landmarks';

const cil = LANDMARKS.find((lm) => isGameplayTarget(lm) && lm.id === 'petrin')!;

it('objednané taxi během kurýra nebo jiné zakázky nespustí přesun ani nestrhne jízdné', () => {
  const fade = vi.fn(async (cb: () => unknown) => { await cb(); });
  const spend = vi.fn(() => true);
  const refuseSecond = vi.fn(() => true);
  const taxi = Object.assign(Object.create(TaxiJob.prototype), {
    missions: { busy: () => true, refuseSecond },
    ctx: {
      canTravel: true,
      outdoors: true,
      player: { pos: { x: 0, y: 0, z: 0, clone() { return { x: 0, y: 0, z: 0 }; } }, heading: 0, bore: undefined, mode: 'foot' },
      economy: { canSpend: () => true, spend },
      hud: { notify: vi.fn() },
      fade,
    },
  }) as TaxiJob;
  taxi.ride(cil);
  expect(refuseSecond).toHaveBeenCalledOnce();
  expect(fade).not.toHaveBeenCalled();
  expect(spend).not.toHaveBeenCalled();
});
