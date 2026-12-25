import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { InspectorJob } from '../../src/transit/InspectorJob';
import { newShift } from '../../src/transit/inspectorLogic';
import { t } from '../../src/i18n';

it.each([true, false])('poslední doklad zůstane v počtu až do rozhodnutí, platnost %s', valid => {
  const passenger = { key: {}, id: 0 };
  const actions = new Map<string, () => void>();
  const deps = [
    {
      hud: { notify() {} }, audio: { announce() {} }, scene: { add() {} }, rig: { camera: { position: new Vector3() } },
      time: { today: { y: 2026, m: 12, d: 24 }, seconds: 79200 },
      offerInteraction: ({ key, action }: { key: string; action: () => void }) => actions.set(key, action),
    },
    { onRide: [], riding: { kind: 'tram' }, attend() {} },
    { passengers: () => [passenger] },
    { slots: { arch: [0], scale: [1], active: [true] }, setHold() {}, posedHandPoint() {} },
    { otherWork: () => false, rank: () => 1 },
  ] as unknown as ConstructorParameters<typeof InspectorJob>;
  const job = new InspectorJob(...deps);
  job.shift = newShift();
  job.update(0.1);
  const remaining = t('inspector.left', { n: 1 });
  expect(job.panel()).toContain(remaining);
  actions.get('KeyF')!();
  expect(job.check?.state).toBe('show');
  expect(job.panel()).toContain(remaining);
  expect(job.shift.checked).toBe(0);
  job.check!.valid = valid;
  job.update(0.6);
  expect(job.panel()).toContain(remaining);
  actions.get(job.check!.valid ? 'KeyE' : 'KeyF')!();
  expect(job.shift.checked).toBe(1);
  if (!valid) {
    expect(job.check?.state).toBe('surcharge');
    expect(job.panel()).not.toContain(t('inspector.allDone'));
    job.update(0.1);
    actions.get('KeyE')!();
    expect(job.shift.fined).toBe(1);
  }
  expect(job.panel()).toContain(t('inspector.allDone'));
});
