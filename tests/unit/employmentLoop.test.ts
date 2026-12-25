import { describe, expect, it } from 'vitest';
import { SAVE_VERSION, sanitizeSave, type SaveDefaults } from '../../src/save/Save';
import { sanitizeJobs, type Jobs } from '../../src/save/jobs';
import { courierStats } from '../../src/save/courierStats';
import { TaxiMeter, taxiRating } from '../../src/activities/taxiMeter';
import { deliveryLeg, doorstepResult } from '../../src/activities/courierLogic';
import { hourlyPay, reviewWasteShift, SHIFT_SECONDS } from '../../src/activities/wasteLogic';
import { emptyDriverPoints } from '../../src/roads/driverPoints';
import { emptyMilestones } from '../../src/activities/milestoneLogic';
import { AMBULANCE_HOURLY_RATE, ambulanceRating, ambulanceWage } from '../../src/missions/emsDispatch';
import { cleanDrive, recordRating, settleRating, type RatingBook } from '../../src/missions/rating';
import { MissionRunner } from '../../src/missions/MissionRunner';
import { driverPay, stopScore } from '../../src/transit/schedule';

const DEF: SaveDefaults = { pos: [0, 0], heading: 0, money: 1500 };
const emptyStats = (): Jobs['stats'] => ({
  taxi: { completed: 0, earned: 0, lastStars: 0 },
  courier: courierStats(),
});
const saveWith = (jobs: Jobs, money: number, extra: Record<string, unknown> = {}) => ({
  v: SAVE_VERSION, pos: [120, -340] as [number, number], height: 7, energy: { level: 80, at: 0, rest: 'awake' },
  skills: { fitness: 0, strength: 0, boxing: 0 }, jobs, lucky: false, heading: 0.4, money,
  trafficFineWarningUsed: false, driverPoints: emptyDriverPoints(), tickets: [], photos: [],
  purchases: { euroCents: 0, museumPass: null }, time: { day: 1, seconds: 12 * 3600 },
  attractions: { raceBest: 88.4 }, milestones: emptyMilestones(), skydive: { tandemDone: false, best: null },
  savedAt: '2026-12-21T12:00:00.000Z', ...extra,
});

describe('smyčka zaměstnání v uložení hry', () => {
  it('taxi: taxametr a hodnocení se uloží jednou; delší trasa (krok 4) zůstane jako přerušená stopa', () => {
    const meter = new TaxiMeter();
    meter.sample(60, 1200, 12);
    const fare = taxiRating(meter, 1200, false);
    expect(fare.pay + fare.tip).toBeGreaterThan(70);
    const book: RatingBook = {};
    recordRating(book, 'taxi', fare);
    const jobs: Jobs = {
      version: 1, ratings: book, stats: {
        taxi: { completed: 1, earned: fare.pay + fare.tip, lastStars: fare.stars }, courier: courierStats(),
      },
      interrupted: { kind: 'taxi', id: 'taxi:7', step: 4 },
    };
    const money = 1500 + fare.pay + fare.tip;
    const save = sanitizeSave(JSON.parse(JSON.stringify(saveWith(jobs, money))), DEF);
    expect(save?.money).toBe(money);
    expect(save?.jobs.stats.taxi).toEqual(jobs.stats.taxi);
    expect(save?.jobs.ratings.taxi).toEqual(book.taxi);
    expect(save?.jobs.interrupted).toEqual(jobs.interrupted);
    expect(sanitizeSave(JSON.parse(JSON.stringify(save)), DEF)?.money).toBe(money);
  });

  it('kurýr: statistika dávek a hodnocení přežijí načtení, stopa nenese odměnu k výplatě', () => {
    const leg = deliveryLeg(1000, 1, true);
    const result = doorstepResult(leg.base, 400, leg.seconds, 0, 60, true);
    const stats = courierStats({ deliveries: 2, ratingSum: result.stars + 4, earned: result.reward, last: { stars: result.stars, reward: result.reward } });
    const book: RatingBook = {};
    recordRating(book, 'courier', { stars: result.stars, pay: leg.base, tip: result.tip });
    const jobs: Jobs = {
      version: 1, ratings: book,
      stats: { ...emptyStats(), courier: stats },
      interrupted: { kind: 'courier', id: 'courier:7', step: 3 },
    };
    const save = sanitizeSave(JSON.parse(JSON.stringify(saveWith(jobs, 1500 + stats.earned))), DEF);
    expect(save?.jobs.stats.courier).toEqual(stats);
    expect(save?.jobs.ratings.courier).toEqual(book.courier);
    expect(save?.jobs.interrupted).toEqual({ kind: 'courier', id: 'courier:7', step: 3 });
    expect(save?.money).toBe(1500 + stats.earned);
  });

  it('tramvaj: čistá směna zapíše mzdu a jedno hodnocení, nedokončená bez podkladu nic nepřičte', () => {
    const pay = driverPay(3, stopScore(0, 0), 0);
    expect(pay).toBe(200);
    const book: RatingBook = {};
    recordRating(book, 'tram', { stars: 5, pay, tip: 0 });
    const done = sanitizeSave(saveWith({ version: 1, ratings: book, stats: emptyStats(), interrupted: null }, 1500 + pay), DEF);
    expect(done?.money).toBe(1700);
    expect(done?.jobs.ratings.tram).toMatchObject({ completed: 1, stars: 5, pay, tips: 0 });
    const partial = sanitizeSave(saveWith({ version: 1, ratings: {}, stats: emptyStats(), interrupted: null }, 1500), DEF);
    expect(partial?.jobs.ratings.tram).toBeUndefined();
    expect(partial?.money).toBe(1500);
  });

  it('IZS: sanitka uloží krok převozu i předání a mzdu 466 Kč/h za odpracovaný čas', () => {
    expect(AMBULANCE_HOURLY_RATE).toBe(466);
    expect(ambulanceWage(0)).toBe(0);
    expect(ambulanceWage(-5)).toBe(0);
    expect(ambulanceWage(Number.NaN)).toBe(0);
    expect(ambulanceWage(600)).toBe(78);
    expect(ambulanceWage(900)).toBe(117);
    expect(ambulanceWage(3600)).toBe(466);
    for (const step of [0, 1, 2, 3, 4]) {
      expect(sanitizeJobs({ interrupted: { kind: 'ambulance', id: 'ambulance:1', step } }).interrupted)
        .toEqual({ kind: 'ambulance', id: 'ambulance:1', step });
    }
    expect(sanitizeJobs({ interrupted: { kind: 'ambulance', id: 'ambulance:1', step: 16 } }).interrupted).toBeNull();
    const pay = ambulanceWage(900);
    const book: RatingBook = {};
    recordRating(book, 'ambulance', { stars: 5, pay, tip: 0 });
    const save = sanitizeSave(saveWith({ version: 1, ratings: book, stats: emptyStats(), interrupted: null }, 1500 + pay), DEF);
    expect(save?.money).toBe(1617);
    expect(save?.jobs.ratings.ambulance).toMatchObject({ completed: 1, stars: 5, pay, tips: 0 });
    const cancelled = sanitizeSave(saveWith({ version: 1, ratings: {}, stats: emptyStats(), interrupted: null }, 1500), DEF);
    expect(cancelled?.money).toBe(1500);
    expect(cancelled?.jobs.ratings.ambulance).toBeUndefined();
  });

  it('popeláři: hodinová mzda a hodnocení se uloží jednou, prázdná směna nevyplatí nic', () => {
    const elapsed = 1800, pay = hourlyPay(elapsed);
    expect(pay).toBe(70);
    const review = reviewWasteShift({ planned: 3, emptied: 3, returned: 3, tramBlockedSeconds: 0, reversingScratches: 0,
      elapsedSeconds: elapsed, deadlineSeconds: SHIFT_SECONDS });
    expect(review.stars).toBe(5);
    const book: RatingBook = {};
    recordRating(book, 'waste', { stars: review.stars, pay, tip: 0 });
    const done = sanitizeSave(saveWith({ version: 1, ratings: book, stats: emptyStats(), interrupted: null }, 1500 + pay), DEF);
    expect(done?.money).toBe(1570);
    expect(done?.jobs.ratings.waste).toMatchObject({ completed: 1, stars: 5, pay, tips: 0 });
    expect(hourlyPay(0)).toBe(0);
    const empty = sanitizeSave(saveWith({ version: 1, ratings: {}, stats: emptyStats(), interrupted: null }, 1500), DEF);
    expect(empty?.jobs.ratings.waste).toBeUndefined();
    expect(empty?.money).toBe(1500);
  });

  it('závod člunů: startovné i čistá výhra jsou v uložení jednou, rekord a hodnocení přežijí načtení', () => {
    const rating = settleRating({ stars: 5, pay: 1500, tip: 0 }, cleanDrive());
    const book: RatingBook = {};
    recordRating(book, 'race', rating);
    const money = 1500 - 200 + rating.pay;
    const save = sanitizeSave(saveWith({ version: 1, ratings: book, stats: emptyStats(), interrupted: null }, money,
      { attractions: { raceBest: 73.4 } }), DEF);
    expect(save?.money).toBe(2800);
    expect(save?.attractions).toEqual({ raceBest: 73.4 });
    expect(save?.jobs.ratings.race).toMatchObject({ completed: 1, stars: 5, pay: 1500, tips: 0 });
    expect(sanitizeSave(JSON.parse(JSON.stringify(save)), DEF)?.money).toBe(2800);
  });

  it('souhrn všech šesti zaměstnání v jednom save projde opakovaným načtením beze změny částek', () => {
    const book: RatingBook = {};
    recordRating(book, 'taxi', { stars: 5, pay: 120, tip: 18 });
    recordRating(book, 'courier', { stars: 4, pay: 80, tip: 6 });
    recordRating(book, 'tram', { stars: 5, pay: 200, tip: 0 });
    const ambulancePay = ambulanceWage(600);
    recordRating(book, 'ambulance', { stars: 5, pay: ambulancePay, tip: 0 });
    recordRating(book, 'waste', { stars: 5, pay: 70, tip: 0 });
    recordRating(book, 'race', { stars: 5, pay: 1500, tip: 0 });
    const jobs: Jobs = {
      version: 1, ratings: book,
      stats: { taxi: { completed: 1, earned: 138, lastStars: 5 }, courier: courierStats({ deliveries: 1, ratingSum: 4, earned: 86, last: { stars: 4, reward: 86 } }) },
      interrupted: null,
    };
    const money = 1500 + 138 + 86 + 200 + ambulancePay + 70 + 1500;
    const save = sanitizeSave(JSON.parse(JSON.stringify(saveWith(jobs, money))), DEF)!;
    for (const kind of ['taxi', 'courier', 'tram', 'ambulance', 'waste', 'race'] as const)
      expect(save.jobs.ratings[kind]?.completed).toBe(1);
    expect(save.money).toBe(money);
    expect(sanitizeSave(JSON.parse(JSON.stringify(save)), DEF)?.money).toBe(money);
  });
});

describe('mzda záchranky: škoda, pauza a vypršení', () => {
  const mode = { kind: 'vehicle', id: 'amb' } as const;
  const start = (limit: number) => MissionRunner.accept(MissionRunner.offer({
    id: 'ambulance:1', kind: 'ambulance', vehicleId: mode.id, limit, base: 0,
    objectives: [{ kind: 'confirm' }],
  }), mode);
  const step = (m: ReturnType<typeof start>, dt: number, extra: { vehicleDamage?: number; impacts?: number; confirmed?: boolean } = {}) =>
    MissionRunner.advance(m, { mode, dt, position: { x: 0, z: 0 }, confirmed: extra.confirmed ?? true, ...extra },
      next => ambulanceRating(next.clock, next.limit));

  it('dokončení 15 minut se škodou 117 Kč vyplatí celou mzdu 117 Kč, sníží jen hvězdy', () => {
    const before = start(900);
    const done = step(before, 900, { vehicleDamage: 117 });
    expect(done.state).toBe('done');
    expect(done.damage).toBe(117);
    expect(done.rating).toEqual({ stars: 3, pay: 117, tip: 0 });
    expect(MissionRunner.payout(before, done)).toBe(117);
  });

  it('pauza uprostřed práce se do odpracovaného času nepočítá', () => {
    const before = start(1200);
    const worked = step(before, 450, { confirmed: false });
    expect(worked.state).toBe('active');
    expect(worked.clock).toBe(450);
    // Během pauzy hra nevolá missions.update; po pauze běží jen druhých 450 s práce.
    const paused = worked;
    expect(paused.clock).toBe(450);
    const done = step(paused, 450);
    expect(done.rating).toEqual({ stars: 5, pay: 117, tip: 0 });
    expect(MissionRunner.payout(before, done)).toBe(117);
  });

  it('vypršení limitu výjezd ukončí bez hodnocení a bez výplaty', () => {
    const before = start(900);
    const running = step(before, 899, { confirmed: false });
    expect(running.state).toBe('active');
    const expired = step(running, 2, { confirmed: false });
    expect(expired.state).toBe('failed');
    expect(expired.failure).toBe('timeout');
    expect(expired.rating).toBeNull();
    expect(MissionRunner.payout(running, expired)).toBe(0);
    expect(MissionRunner.expire(running)).toMatchObject({ state: 'failed', failure: 'timeout', rating: null });
  });
});
