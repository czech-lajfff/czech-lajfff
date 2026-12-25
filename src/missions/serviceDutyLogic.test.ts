import { describe, expect, it } from 'vitest';
import { ABSENCE_LIMIT, DUTY_TERMS, advanceDuty, callAttempted, dutyPay, meanCallGap, newDuty, nextCallIn, onStandby, readDuty, type Duty, type DutyEvent } from './serviceDutyLogic';

const H = 3600, half = () => 0.5;
const PETRINY = 'node/13970697044';
/** služba bez výjezdů */
const quiet = (kind: Duty['kind'] = 'fire'): Duty => ({ ...newDuty(kind, PETRINY, half), nextCall: null });
function run(d: Duty, seconds: number, present = true, onCall = false, step = 1): DutyEvent[] {
  const events: DutyEvent[] = [];
  for (let s = 0; s < seconds; s += step) events.push(...advanceDuty(d, step, present, onCall));
  return events;
}

describe('placená služba složek', () => {
  it('platí i čekání na stanici', () => {
    const d = quiet();
    expect(run(d, 2 * H)).toEqual([]);
    expect(dutyPay(d)).toBe(2 * DUTY_TERMS.fire.rate);
  });

  it('odchod placení hned zastaví, návrat ho obnoví', () => {
    const d = quiet();
    run(d, 60);
    expect(run(d, 300, false)).toEqual(['left']);
    expect(d.paid).toBe(60);
    expect(run(d, 60)).toEqual(['returned']);
    expect(d).toMatchObject({ paid: 120, served: 420, away: 0 });
  });

  it('patnáct minut mimo službu ji ukončí, každý odchod se počítá znovu', () => {
    const d = quiet('police');
    run(d, ABSENCE_LIMIT - 1, false);
    run(d, 1);
    expect(run(d, ABSENCE_LIMIT - 1, false)).toEqual(['left']);
    expect(run(d, 1, false)).toEqual(['absent']);
    expect(d.paid).toBe(1);
  });

  it('hasič má 16 placených hodin a potom pohotovost do 24 hodin', () => {
    const d = quiet();
    expect(run(d, 16 * H, true, false, 10)).toEqual(['standby']);
    expect(onStandby(d)).toBe(true);
    expect(run(d, 8 * H - 10, true, false, 10)).toEqual([]);
    expect(run(d, 10, true, false, 10)).toEqual(['over']);
    expect(d.paid).toBe(16 * H);
  });

  it('záchranář a policista pohotovost nemají', () => {
    for (const kind of ['ambulance', 'police'] as const) {
      const d = quiet(kind);
      expect(run(d, DUTY_TERMS[kind].spanHours * H, true, false, 10)).toEqual(['over']);
      expect(d.paid).toBe(DUTY_TERMS[kind].paidHours * H);
    }
  });

  it('zásah se platí celý: přes hodinu, mimo stanici i po konci směny, a službu neukončí', () => {
    const d = quiet();
    expect(run(d, 3 * H, false, true, 10)).toEqual([]);
    expect(d.paid).toBe(3 * H);
    d.paid = 16 * H; d.served = 24 * H - 10;
    expect(run(d, H, false, true, 10)).toEqual([]);
    expect(d.paid).toBe(17 * H);
    expect(advanceDuty(d, 1, true, false)).toEqual(['over']);
  });

  it('výjezd čeká, dokud běží předchozí, a mimo službu nepřijde', () => {
    const d = { ...quiet(), nextCall: 5 };
    expect(run(d, 10, true, true)).toEqual([]);
    expect(advanceDuty(d, 1, true, false)).toEqual(['call']);
    callAttempted(d, false, half);
    expect(d.nextCall).toBe(30);
    expect(run(d, 60, false)).toEqual(['left']);
    expect(d.nextCall).toBe(30);
    callAttempted(d, true, half);
    expect(d.nextCall).toBeCloseTo(meanCallGap('fire', PETRINY)! * Math.LN2);
  });

  it('nulový, záporný ani neplatný krok nic nepřičte', () => {
    const d = quiet();
    for (const dt of [0, -5, NaN]) expect(advanceDuty(d, dt, true, true)).toEqual([]);
    expect(d.served).toBe(0);
  });

  it('četnost výjezdů odpovídá statistice; policie bez pramene je nemá', () => {
    expect(meanCallGap('fire', PETRINY)! / H).toBeCloseTo(7.12, 2);
    expect(meanCallGap('fire', 'way/43920867')! / H).toBeCloseTo(5.46, 2);
    expect(meanCallGap('fire', 'jiná')! / H).toBeCloseTo(6.56, 2);
    expect(meanCallGap('ambulance', 'x')! / H).toBeCloseTo(2.07, 2);
    expect(nextCallIn('police', 'x', half)).toBeNull();
    let sum = 0;
    const n = 1000;
    for (let i = 0; i < n; i++) sum += nextCallIn('ambulance', 'x', () => (i + 0.5) / n)!;
    expect(sum / n / meanCallGap('ambulance', 'x')!).toBeCloseTo(1, 2);
    expect(nextCallIn('fire', PETRINY, () => 1)).toBeLessThan(Infinity);
  });

  it('uložení přežije načtení, poškozené se zahodí', () => {
    const d = newDuty('ambulance', 'node/1240814213', half);
    run(d, 100); d.calls = 2;
    expect(readDuty(JSON.parse(JSON.stringify(d)))).toEqual(d);
    const police = newDuty('police', 'node/1', half);
    expect(readDuty(JSON.parse(JSON.stringify(police)))).toEqual(police);
    for (const bad of [null, [], {}, { ...d, kind: 'taxi' }, { ...d, paid: d.served + 60 }, { ...d, paid: NaN }, { ...d, served: 1e9 }, { ...d, calls: 0.5 }, { ...d, site: '' }])
      expect(readDuty(bad)).toBeUndefined();
    expect(readDuty({ ...d, nextCall: 'brzy' })!.nextCall).toBe(meanCallGap('ambulance', d.site));
  });
});
