// Souhrn směny: kdo dostane mzdu, vidí čas, sazbu i částku; „bez dokončené jízdy“ jen tomu, kdo opravdu nejel a nic nedostal.
import { describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { BusDriver } from '../../src/transit/driverJob';
import { TramDriver } from '../../src/transit/TramDriver';
import { FunicularDuty } from '../../src/transit/FunicularDuty';

const dry = { y: 5, water: false, bridge: false, level: 5 };
const mesh = () => ({ position: { x: 0, y: 5, z: 0, clone() { return this; } }, rotation: { y: 0 } });
const context = () => ({
  outdoors: false, player: { mode: 'transit', speed: 0, setVisible: vi.fn(), spawn: vi.fn() }, rig: { setMode: vi.fn() },
  hud: { notify: vi.fn(), dialog: vi.fn(), setMission: vi.fn() }, economy: { earn: vi.fn() }, audio: { stopEngine: vi.fn() },
  collision: { groundAt: () => dry, inside: () => false, blocksExit: () => false, resolve: (x: number, z: number) => ({ x, z, hit: false, nx: 0, nz: 0 }) },
});
const run = (proto: object, own: object, end: (d: never) => void) => {
  const ctx = context(), d = Object.create(proto);
  Object.assign(d, { ctx }, own);
  end(d as never);
  const text = (ctx.hud.dialog.mock.calls[0][1] as string).replace(/\u00a0|\u202f/g, ' ');
  return { text, paid: (ctx.economy.earn.mock.calls[0]?.[0] ?? 0) as number };
};
const bus = (shift: object, kind = 'bus') => run(BusDriver.prototype, {
  transit: { releaseRoadVehicle: vi.fn() },
  shift: { car: { mesh: mesh() }, run: { kind, line: { route: { short: '112' } } }, served: 0, missed: 0, hits: 0, points: 0, worked: 0, credited: 0, ...shift },
}, (d: BusDriver) => d.end(false, 'Konec'));
const tram = (shift: object) => run(TramDriver.prototype, {
  transit: { ghost: null, leaveTram: vi.fn() },
  shift: { mesh: mesh(), line: { route: { short: '22' }, stopS: [0, 400, 800] }, startIdx: 0, s: 0, full: true, served: 0, scoreSum: 0, penalties: 0, fines: new Map(), worked: 0, credited: 0, missedStop: false, ...shift },
}, (d: TramDriver) => d.end('Konec'));
const funicular = (shift: object) => {
  const car = () => ({ mesh: mesh(), line: { variant: { stops: [{ name: 'Újezd' }, { name: 'Petřín' }] }, stopS: [0, 500] } });
  return run(FunicularDuty.prototype, {
    transit: { setFunicularDoors: vi.fn(), funicularExit: () => null, workingFunicular: null }, passengerFigures: new Set(), assignLines: vi.fn(), setDoors: vi.fn(),
    shift: { car: car(), counter: car(), station: 'Újezd', direction: 'up', phase: 'doors', stopKind: 'terminal', stops: 0, completedLegs: 0, smoothEvents: 0, missedStops: 0, intervalScores: [], worked: 0, credited: 0, ...shift },
  }, (d: FunicularDuty) => (d as unknown as { end(at: boolean): void }).end(true));
};
const none = t('transit.dutyNoRide');

describe('souhrn směny', () => {
  it.each([
    ['autobus', () => bus({ served: 1, worked: 300, points: 90 })],
    ['trolejbus', () => bus({ served: 1, worked: 300, points: 90 }, 'trolleybus')],
    ['tramvaj', () => tram({ served: 1, worked: 300, scoreSum: 90 })],
    ['lanovka', () => funicular({ worked: 300 })],
  ])('%s: jen otevřené dveře na výchozí zastávce nejsou jízda a nic nevynesou', (_, end) => {
    const { text, paid } = end();
    expect(paid).toBe(0); expect(text).toContain(none); expect(text).not.toMatch(/\/\s?100/);
  });

  it.each([
    ['autobus', () => bus({ served: 2, worked: 720, credited: 900, points: 160 }), '12 min × 269,5 Kč/h = 54 Kč', 54],
    ['tramvaj', () => tram({ served: 2, worked: 720, credited: 900, scoreSum: 160 }), '12 min × 269,5 Kč/h = 54 Kč', 54],
    ['lanovka', () => funicular({ worked: 720, credited: 1200, completedLegs: 2, stops: 3 }), '12 min × 250,2 Kč/h = 50 Kč', 50],
  ] as const)('%s: mzda za čas ukazuje čas, sazbu i částku', (_, end, line, pay) => {
    const got = end();
    expect(got.text).toContain(line); expect(got.paid).toBe(pay); expect(got.text).not.toContain(none);
  });

  it('po pokutách je vidět mzda i to, co z ní zbylo; pokuta i s důvodem', () => {
    const { text, paid } = tram({ served: 2, worked: 720, credited: 900, scoreSum: 160, penalties: 80, fines: new Map([['Jízda na červenou!', 80]]) });
    expect(paid).toBe(0); expect(text).toContain('12 min × 269,5 Kč/h = 54 Kč, po pokutách 0 Kč');
    expect(text).toContain('80 Kč (jízda na červenou)'); expect(text).not.toContain(none);
  });

  it('pokuta před první další zastávkou je v souhrnu vidět i bez dokončené jízdy', () => {
    const { text, paid } = tram({ served: 1, worked: 60, scoreSum: 90, penalties: 100, fines: new Map([['Jízda na červenou!', 100]]) });
    expect(paid).toBe(0); expect(text).toContain('100 Kč (jízda na červenou)'); expect(text).not.toContain(none);
  });

  it('důvod konce směny zůstane i u textu bez dokončené jízdy', () => {
    for (const { text } of [bus({ served: 1 }), tram({ served: 1 })]) { expect(text).toContain('Konec<br>'); expect(text).toContain(none); }
  });

  it('kdo zastávku projel, ten jel: souhrn bez výplaty zůstane s výsledkem', () => {
    for (const { text, paid } of [bus({ served: 1, missed: 1, worked: 200 }), tram({ served: 1, missedStop: true, worked: 200, penalties: 80, fines: new Map([['Vynechaná zastávka', 80]]) })]) {
      expect(paid).toBe(0); expect(text).not.toContain(none);
    }
  });

  it('lanovka neplatí stání: nejvýš jeden interval na dokončenou jízdu', () => {
    expect(funicular({ worked: 7200, credited: 600, completedLegs: 1, stops: 1 }).paid).toBe(42);
  });
});
