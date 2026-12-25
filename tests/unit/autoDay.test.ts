import { describe, expect, it } from 'vitest';
import { calendarDay, type SavedStay } from '../../src/activities/lodgingLogic';
import { nextShifts, type Employment } from '../../src/activities/workPlan';
import { newAutoDay, runAuto, stopAuto, type AutoDayState, type AutoFacts, type AutoPrefs } from '../../src/auto/autoDay';
import { pragueInstant } from '../../src/auto/autoClock';
import { Travel, TransitNet } from '../../src/auto/autoTravel';

const H = 3_600_000, MIN = 60_000;
const monday = calendarDay(2027, 4, 12), at = (day: number, h: number) => pragueInstant(day, h * 3600);
const home = { x: 0, z: 0 };
/** Přímá pěší síť bez zajížďky; metry odpovídají vzdálenosti. */
const walk = (from: { x: number; z: number }, to: { x: number; z: number }) => ({ meters: Math.hypot(to.x - from.x, to.z - from.z), points: [from.x, from.z, to.x, to.z] });
const facts = (o: Partial<AutoFacts> = {}): AutoFacts => {
  const travel = new Travel(walk, null);
  return { flat: home, shifts: () => [], sights: [{ id: 'orloj', x: 600, z: 0 }, { id: 'tyn', x: 0, z: 700 }, { id: 'hus', x: 500, z: 500 }],
    food: { cafe: [[1, 150, 0]], restaurant: [[2, 0, 200]], pub: [[3, 250, 0]], fast_food: [] },
    trip: (a, b, t, opts) => travel.trip(a, b, t, opts), wet: () => false, reserveCents: 20_000, fit: (energy) => energy >= 10, ...o };
};
const prefs = (o: Partial<AutoPrefs> = {}): AutoPrefs => ({ nature: 'relaxed', dailyCents: 60_000, renew: false, ...o });
const begin = (ms: number, o: { money?: number; energy?: number; day?: Partial<AutoDayState> } = {}) => ({
  checkpoint: { atMs: ms, energy: { level: o.energy ?? 80, at: ms, rest: 'awake' as const }, fitnessPoints: 0, moneyCents: o.money ?? 300_000,
    spentCents: 0, seed: 7, decision: 0, usedOpportunityIds: [], active: null },
  day: newAutoDay(home, { at: 'home', ...o.day }),
});
const job: Employment = { kind: 'bus', since: at(monday, 0), place: { x: 1500, z: 0 } };

describe('den samostatného života', () => {
  it('ve volném dni osm hodin spí, třikrát jí, podívá se do města a vrátí se domů', () => {
    const run = runAuto(begin(at(monday, 7), { energy: 100 }), at(monday + 1, 7), facts(), prefs());
    // osm hodin v kuse až do rána; unavená postava si smí lehnout dřív
    const sleep = run.entries.filter((e) => e.what === 'sleep'), last = sleep[sleep.length - 1];
    expect(last.toMs).toBe(at(monday + 1, 7));
    expect((last.toMs - last.fromMs) / H).toBeGreaterThanOrEqual(8);
    expect((last.toMs - last.fromMs) / H).toBeLessThanOrEqual(10);
    expect(run.entries.filter((e) => e.what === 'meal').map((e) => e.place.split(':')[1])).toEqual(['cafe', expect.stringMatching(/restaurant|pub/), expect.stringMatching(/restaurant|pub/)]);
    expect(run.entries.some((e) => e.what === 'visit')).toBe(true);
    expect(run.day.at).toBe('home');
    // bloky na sebe navazují beze spár a překryvů
    run.entries.forEach((e, i) => { if (i) expect(e.fromMs).toBe(run.entries[i - 1].toMs); });
  });

  it('dělený běh dá stejné bloky, peníze i místo jako běh vcelku', () => {
    const f = facts({ shifts: (now) => nextShifts(job, now, 3) }), start = at(monday, 3), end = at(monday + 3, 13);
    const whole = runAuto(begin(start), end, f, prefs({ nature: 'tourist' }));
    let part = runAuto(begin(start), start + 1000, f, prefs({ nature: 'tourist' }));
    const seen = new Set(part.entries.map((e) => `${e.what} ${e.place}`));
    for (let ms = start; part.checkpoint.atMs < end;) { ms += 37 * MIN; part = runAuto(part, Math.min(ms, end), f, prefs({ nature: 'tourist' })); part.entries.forEach((e) => seen.add(`${e.what} ${e.place}`)); }
    expect(part.checkpoint.moneyCents).toBe(whole.checkpoint.moneyCents);
    expect(part.checkpoint.decision).toBe(whole.checkpoint.decision);
    expect(part.day).toEqual(whole.day);
    expect(part.checkpoint.energy.level).toBeCloseTo(whole.checkpoint.energy.level, 6);
    expect([...seen].sort()).toEqual([...new Set(whole.entries.map((e) => `${e.what} ${e.place}`))].sort());
  });

  it('za deště nechodí na procházky a v noci zůstane v posteli', () => {
    const run = runAuto(begin(at(monday, 7)), at(monday + 1, 7), facts({ wet: () => true }), prefs({ nature: 'tourist' }));
    expect(run.entries.some((e) => e.what === 'visit' || e.what === 'run')).toBe(false);
    expect(run.entries.filter((e) => e.what === 'meal')).toHaveLength(3);
  });

  it('bez domova spí venku jen napůl a nejvýš do tří čtvrtin', () => {
    const run = runAuto(begin(at(monday, 22), { energy: 30, day: { at: '' } }), at(monday + 1, 7), facts({ flat: undefined }), prefs());
    expect(run.entries.some((e) => e.what === 'nap')).toBe(true);
    expect(run.entries.some((e) => e.what === 'sleep')).toBe(false);
    expect(run.checkpoint.energy.level).toBeLessThanOrEqual(75);
  });
});

describe('práce', () => {
  const f = facts({ shifts: (now) => nextShifts(job, now, 3) });
  const pay = nextShifts(job, at(monday, 1), 1)[0].payCents;
  it('přijde včas, odpracuje směnu a dostane mzdu právě jednou', () => {
    const run = runAuto(begin(at(monday, 3)), at(monday, 23), f, prefs({ dailyCents: 30_000 }));
    const work = run.entries.filter((e) => e.what === 'work');
    expect(work).toHaveLength(1);
    expect(work[0]).toMatchObject({ fromMs: at(monday, 6), toMs: at(monday, 14.5), complete: true, moneyCents: pay });
    const again = runAuto(run, at(monday + 1, 1), f, prefs());
    expect(again.entries.some((e) => e.what === 'work')).toBe(false);
  });

  it('po převzetí v polovině směny dostane jen odpracovaný díl a zbytek jde dokončit', () => {
    const half = at(monday, 6) + 4.25 * H;
    const stopped = stopAuto(runAuto(begin(at(monday, 3)), half, f, prefs()));
    expect(stopped.entries[stopped.entries.length - 1]).toMatchObject({ what: 'work', interrupted: true, moneyCents: Math.floor(pay / 2) });
    const spent = stopped.entries.reduce((n, e) => n + (e.moneyCents ?? 0), 0);
    expect(stopped.checkpoint.moneyCents).toBe(300_000 + spent);
    const rest = runAuto(stopped, at(monday, 15), f, prefs());
    const paid = rest.entries.filter((e) => e.what === 'work').reduce((n, e) => n + (e.moneyCents ?? 0), 0);
    expect(rest.entries[0]).toMatchObject({ what: 'work', toMs: at(monday, 14.5), complete: true });
    expect(paid + Math.floor(pay / 2)).toBeLessThanOrEqual(pay);
    expect(paid + Math.floor(pay / 2)).toBeGreaterThan(pay - 2);
  });

  it('kdo směnu nestihne nebo není způsobilý, nedostane nic a den pokračuje', () => {
    for (const run of [runAuto(begin(at(monday, 5.9)), at(monday, 20), f, prefs()), runAuto(begin(at(monday, 3)), at(monday, 20), { ...f, fit: () => false }, prefs())]) {
      expect(run.entries.some((e) => e.what === 'work')).toBe(false);
      expect(run.day.missed).toBe(`bus:${monday}`);
      expect(run.entries.some((e) => e.what === 'meal')).toBe(true);
      expect(run.limited).toBe(false);
    }
  });
});

describe('peníze a meze', () => {
  it('nepřekročí denní rozpočet ani rezervu a bez peněz jen nejí', () => {
    const run = runAuto(begin(at(monday, 7), { money: 40_000 }), at(monday + 7, 7), facts(), prefs({ dailyCents: 30_000 }));
    expect(run.checkpoint.moneyCents).toBeGreaterThanOrEqual(20_000);
    const byDay = new Map<number, number>();
    const rich = runAuto(begin(at(monday, 7)), at(monday + 5, 7), facts(), prefs({ dailyCents: 30_000 }));
    for (const e of rich.entries) { const d = Math.floor((e.fromMs + 2 * H) / 86_400_000); byDay.set(d, (byDay.get(d) ?? 0) - (e.moneyCents ?? 0)); }
    for (const n of byDay.values()) expect(n).toBeLessThanOrEqual(30_000);
    const poor = runAuto(begin(at(monday, 7), { money: 20_000 }), at(monday + 2, 7), facts(), prefs());
    expect(poor.checkpoint.moneyCents).toBe(20_000);
    expect(poor.limited).toBe(false);
  });

  it('snídaně v ceně pobytu nic nestojí a nocleh prodlouží jen se souhlasem', () => {
    const stay: SavedStay = { v: 2, id: 84, kind: 'guest_house', day: monday, nights: 1, paid: true, inside: true, entrance: home };
    const f = facts({ flat: undefined });
    const run = runAuto(begin(at(monday, 20), { day: { stay } }), at(monday + 2, 9), f, prefs());
    expect(run.entries.filter((e) => e.what === 'breakfast')).toHaveLength(1);
    expect(run.entries.some((e) => e.what === 'lodging')).toBe(false);
    expect(run.entries.some((e) => e.what === 'nap')).toBe(true); // po odjezdu nemá kde spát
    const longer = runAuto(begin(at(monday, 20), { money: 900_000, day: { stay } }), at(monday + 2, 9), f, prefs({ renew: true }));
    const nights = longer.entries.filter((e) => e.what === 'lodging');
    expect(nights.length).toBeGreaterThan(0);
    expect(nights[0].moneyCents).toBeLessThan(-100_000);
    expect(longer.entries.some((e) => e.what === 'nap')).toBe(false);
  });
});

describe('MHD bez načteného světa', () => {
  const stop = (id: string, x: number, t: number) => ({ id, name: id, s: x, x, z: 0, t });
  const net = new TransitNet({ routes: [
    { id: 'L1', short: '1', long: '', mode: 'tram', color: '', textColor: '', variants: [{ dir: 0, headsign: '', shape: [0, 0, 6000, 0], length: 6000,
      stops: [stop('A', 0, 0), stop('B', 3000, 300), stop('C', 6000, 600)], headwaySec: 600, runSec: 600, span: [5 * 3600, 23 * 3600] }] },
  ] });
  const travel = new Travel(walk, net);
  it('jede podle odjezdů, čeká na zastávce a v noci spoj nenabídne', () => {
    const trip = travel.trip({ x: 10, z: 0 }, { x: 5990, z: 0 }, at(monday, 8) + 2 * MIN, { ride: true })!;
    const ride = trip.legs.find((l) => l.mode === 'tram')!;
    expect(ride).toMatchObject({ line: '1', from: 'A', to: 'C', ms: 600_000 });
    // odjezd z první zastávky v 8:10
    expect(trip.legs[0].ms + (ride.mode === 'tram' ? ride.waitMs : 0)).toBe(8 * MIN);
    expect(travel.trip({ x: 10, z: 0 }, { x: 5990, z: 0 }, at(monday, 2), { ride: true })?.rides).toBe(0);
    expect(travel.trip({ x: 5990, z: 0 }, { x: 10, z: 0 }, at(monday, 8), { ride: true })?.rides).toBe(0); // opačný směr linka nemá
  });
  it('jízdenka stojí podle doby jízdy a platná se nekupuje znovu', () => {
    const far = facts({ trip: (a, b, t, o) => travel.trip(a, b, t, o), sights: [{ id: 'orloj', x: 5900, z: 0 }], food: null });
    const run = runAuto(begin(at(monday, 10)), at(monday, 14), far, prefs({ nature: 'tourist' }));
    const rides = run.entries.filter((e) => e.lines);
    expect(rides[0]).toMatchObject({ lines: ['1'], stops: ['A', 'C'], moneyCents: -3600 });
    const holder = runAuto(begin(at(monday, 10), { day: { ticketUntilMs: at(monday, 20) } }), at(monday, 11), far, prefs({ nature: 'tourist' }));
    expect(holder.entries.find((e) => e.lines)?.moneyCents).toBeUndefined();
  });
});

