import { afterEach, describe, expect, it, vi } from 'vitest';
import { BusDriver } from '../../src/transit/driverJob';
import { TramDriver } from '../../src/transit/TramDriver';
import { shiftEnd } from '../../src/transit/eventClosure';
import { driverPay } from '../../src/transit/schedule';
import { t } from '../../src/i18n';

vi.mock('../../src/vehicles/vehicleExit', () => ({ vehicleExit: () => ({ x: 3, z: 0, yHint: 0, swim: false }) }));

const stopS = [0, 100, 200, 300], stops = ['A', 'B', 'C', 'D'].map((name) => ({ name }));
const line = { stopS, variant: { stops, headsign: 'D' }, route: { short: '17' }, track: { length: 320, sample: (s: number) => [0, s, 0] } };
const ctx = (keys: Set<string>) => {
  const offers: { key: string; action: () => void }[] = [];
  return {
    offers, player: { pos: { copy: vi.fn() }, setVisible: vi.fn(), spawn: vi.fn() }, rig: { target: { copy: vi.fn() }, setMode: vi.fn(), snap: vi.fn() },
    hud: { notify: vi.fn(), dialog: vi.fn(), setMission: vi.fn() }, economy: { earn: vi.fn() }, time: { seconds: 0 }, collision: { groundAt: () => ({ y: 0 }) },
    audio: { announce: vi.fn(), say: vi.fn(), crash: vi.fn(), tramBell: vi.fn(), engine: vi.fn(), stopEngine: vi.fn() },
    input: { isDown: (k: string) => keys.has(k), pressed: () => false, uiOpen: false }, offerInteraction: (o: { key: string; action: () => void }) => offers.push(o),
  };
};
const mesh = () => ({ position: { x: 0, y: 0, z: 0, copy: vi.fn(), set: vi.fn() }, rotation: { y: 0, set: vi.fn(), order: '' } });
/** řidič drží plyn, u zastávky zastaví a obslouží dveře; `skip` = zastávky, které projede */
function ride(kind: 'tram' | 'bus', ranges: number[], { skip = [] as number[] } = {}) {
  const keys = new Set<string>(), c = ctx(keys), done = vi.fn();
  const transit = { closure: { ranges: () => ranges }, wallAhead: () => ({ at: Infinity, pace: 0 }), group: { remove: vi.fn() }, lines: [], releaseRoadVehicle: vi.fn(), leaveTram: vi.fn(), ghost: null };
  const car = { mesh: mesh(), s: 0, next: 0, speed: 0, dwell: 0, lateral: 0, stoppedAt: -1 }, times = [0, 20, 40, 60];
  const driver = Object.create(kind === 'tram' ? TramDriver.prototype : BusDriver.prototype);
  const common = { served: 0, credited: 0, previous: -1, legStart: 0, full: false, alerted: false, toldEnd: -1 };
  Object.assign(driver, { ctx: c, transit, onCompleted: done, traffic: () => ({ colorOf: () => 'green' }), people: { waitingFor: () => true }, place: vi.fn(), status: () => '' });
  driver.shift = kind === 'tram'
    ? { ...common, loss: { redLights: 0, roughEvents: 0, impacts: 0, vehicleDamage: 0 }, missedStop: false, line, mesh: car.mesh, s: 0, speed: 0, doors: false, next: 0, startIdx: 0, startPos: { x: 0, y: 0, z: 0, heading: 0 }, timetable: times, clock: 0, signals: [], signalIndex: 0, t: 0, doorsOpenFor: 0, scoreSum: 0, penalties: 0, fines: new Map(), limit: new Float32Array(80).fill(14), isSwitch: new Uint8Array(80), overspeed: 0, warned: -1, y: 0 }
    : { ...common, car, run: { line, times, kind: 'bus' }, elapsed: 0, points: 0, legClock: 0, request: true, doorTime: 0, arrivalScore: 0, missed: 0, hits: 0 };
  let far = 0;
  for (let i = 0; i < 6000 && driver.shift; i++) {
    const sh = driver.shift, body = kind === 'tram' ? sh : car, next = body.next, off = (stopS[next] ?? 999) - body.s;
    far = Math.max(far, body.s);
    c.offers.length = 0; keys.clear();
    const stop = !skip.includes(next) && off < 9;
    keys.add(stop ? 'KeyS' : 'KeyW');
    if (!stop && body.speed > 6) keys.clear();
    driver.update(1 / 30);
    if (stop) c.offers.find((o) => o.key === 'KeyE')?.action();
  }
  return { c, done, far, driver, notes: c.hud.notify.mock.calls.map((a) => a[0] as string), dialog: (c.hud.dialog.mock.calls[0]?.[1] ?? '') as string };
}

afterEach(() => vi.restoreAllMocks());

describe('kde skončí směna před uzavírkou', () => {
  it('poslední zastávka před nejbližším úsekem, úsek za vozem se nepočítá', () => {
    expect(shiftEnd([], stopS, 0)).toBeNull();
    expect(shiftEnd([250, 260], stopS, 0)).toEqual({ last: 2, at: 244 });
    expect(shiftEnd([203, 260], stopS, 0)).toEqual({ last: 2, at: 200 });
    expect(shiftEnd([50, 60, 250, 260], stopS, 55)).toEqual({ last: 2, at: 244 });
    expect(shiftEnd([50, 60], stopS, 70)).toBeNull();
  });
});

describe.each(['tram', 'bus'] as const)('řidič MHD při závodu: %s', (kind) => {
  it('ví o konci předem, na poslední zastávce skončí bez pokuty a dostane zaplaceno', () => {
    const r = ride(kind, [250, 290]);
    expect(r.driver.shift).toBeNull();
    expect(r.notes.filter((n) => n === t('tram.closureAhead', { name: 'C' }))).toHaveLength(1);
    expect(r.far).toBeLessThan(210);
    expect(r.dialog).toContain(t('tram.closureDone'));
    expect(r.done).toHaveBeenCalledOnce();
    if (kind === 'tram') expect(r.driver.last).toMatchObject({ served: 3, penalties: 0 });
    if (kind === 'tram') expect(r.driver.last.pay).toBe(driverPay(3, r.driver.last.avg, 0));
  });

  it('kdo poslední zastávku projede, na trať nevjede', () => {
    const r = ride(kind, [250, 290], { skip: [2] });
    expect(r.driver.shift).toBeNull();
    expect(r.far).toBeLessThanOrEqual(244);
    expect(r.dialog).toContain(t('tram.closureDone'));
  });

  it('bez uzavírky dojede na konečnou', () => {
    const r = ride(kind, []);
    expect(r.driver.shift).toBeNull();
    expect(r.far).toBeGreaterThan(290);
    expect(r.dialog).not.toContain(t('tram.closureDone'));
  });
});

it('souhrn směny vypíše, za co pokuta byla', () => {
  const r = ride('tram', [250, 290], { skip: [2] }), text = t('tram.missedStop', { name: 'C' });
  const why = text.charAt(0).toLowerCase() + text.slice(1).replace(/[.!]$/, ''); // v závorce za součtem
  expect(r.driver.last.penalties).toBe(80);
  expect(r.dialog).toContain(why);
  expect(ride('tram', [250, 290]).dialog).not.toContain(why);
});
