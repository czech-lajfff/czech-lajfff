import { describe, expect, it } from 'vitest';
import { emptyRaceBook, openRace, readRaceBook, repChange, settleRace, TIERS, unlockedTiers, type RaceResult } from '../../src/racing/raceBook';
import { meetsNow, nightHour } from '../../src/racing/raceMeet';

const result = (o: Partial<RaceResult> = {}): RaceResult =>
  ({ kind: 'sprint', routeId: 'sprint:1:2:2000', tier: 0, end: 'finished', place: 1, field: 2, time: 90, ...o });

describe('sázky a pověst', () => {
  it('výhra vyplatí vklady všech, prohra nic a vypořádá se jen jednou', () => {
    const won = settleRace(openRace(emptyRaceBook(), 500), result());
    expect(won.prize).toBe(1000);
    expect(won.book).toMatchObject({ wins: 1, starts: 1, balance: 500, open: null });
    expect(settleRace(won.book, result()).prize).toBe(0);
    const lost = settleRace(openRace(emptyRaceBook(), 500), result({ place: 2 }));
    expect(lost).toMatchObject({ prize: 0, book: { wins: 0, balance: -500 } });
  });

  it('zásah policie a havárie berou sázku i pověst, ujetí hlídce ji zvedá', () => {
    const b = { ...emptyRaceBook(), rep: 20 };
    for (const end of ['out', 'police'] as const) {
      const r = settleRace(openRace(b, 2000), result({ end, place: 1 }));
      expect(r.prize).toBe(0);
      expect(r.book.rep).toBeLessThan(20);
      expect(r.record).toBe(false);
    }
    expect(repChange(result({ escaped: true }))).toBeGreaterThan(repChange(result()));
    expect(settleRace(openRace(emptyRaceBook(), 500), result({ end: 'police' })).book.rep).toBe(0);
  });

  it('výhry postupně otevřou vyšší stupně', () => {
    expect(unlockedTiers(0)).toBe(1);
    expect(unlockedTiers(100)).toBe(TIERS.length);
    let b = emptyRaceBook(), races = 0;
    while (unlockedTiers(b.rep) < TIERS.length) { b = settleRace(openRace(b, 500), result({ tier: unlockedTiers(b.rep) - 1 })).book; races++; }
    expect(races).toBeGreaterThan(6);
    expect(races).toBeLessThan(20);
  });

  it('rekord drží jen nejlepší dojetý čas', () => {
    let b = settleRace(openRace(emptyRaceBook(), 500), result({ time: 90 })).book;
    expect(settleRace(openRace(b, 500), result({ time: 95 })).record).toBe(false);
    b = settleRace(openRace(b, 500), result({ time: 80.123 })).book;
    expect(b.best['sprint:1:2:2000']).toBe(80.12);
  });

  it('uložení: starý save, poškozená data a rozjetý závod', () => {
    for (const raw of [undefined, null, 5, [], 'x', { rep: NaN, best: 3, open: 4 }]) expect(readRaceBook(raw)).toEqual(emptyRaceBook());
    const b = settleRace(openRace(emptyRaceBook(), 500), result()).book;
    expect(readRaceBook(JSON.parse(JSON.stringify(b)))).toEqual(b);
    const running = openRace({ ...b, rep: 20 }, 2000), back = readRaceBook(JSON.parse(JSON.stringify(running)));
    expect(back.open).toBeNull();
    expect(back.rep).toBeLessThan(20);
    expect(back.balance).toBe(running.balance);
    expect(readRaceBook({ rep: 500, starts: 2, wins: 9, best: { 'sprint:1': -4, hack: 5 } })).toMatchObject({ rep: 100, wins: 2, best: {} });
  });
});

describe('noční srazy', () => {
  it('jen od 22 do 4 hodin', () => {
    expect([21.9, 22, 23.5, 0, 3.9, 4, 12].map(nightHour).map((h) => (h === null ? null : +h.toFixed(1)))).toEqual([null, 0, 1.5, 2, 5.9, null, null]);
    for (let day = 0; day < 200; day++) for (const hours of [4, 9, 15, 21.9]) expect(meetsNow({ day, wd: day % 7, hours, wet: 0, snow: 0 })).toEqual([]);
  });

  const share = (night: number, wet = 0, snow = 0) => {
    let n = 0;
    for (let w = 0; w < 200; w++) n += meetsNow({ day: w * 7 + night, wd: night, hours: 23.9, wet, snow }).length;
    return n / 200;
  };
  it('víc v noci na sobotu a na neděli, méně na mokru, na sněhu skoro vůbec', () => {
    expect(share(5)).toBeGreaterThan(2 * share(2));
    expect(share(5, 1)).toBeLessThan(share(5));
    expect(share(5, 0, 1)).toBeLessThan(0.3 * share(5));
  });

  it('přes půlnoc běží tentýž sraz', () => {
    let same = 0;
    for (let w = 0; w < 100; w++) {
      const a = meetsNow({ day: w * 7 + 6, wd: 6, hours: 23.99, wet: 0, snow: 0 }), b = meetsNow({ day: w * 7 + 7, wd: 0, hours: 0.01, wet: 0, snow: 0 });
      expect(b.map((m) => m.seed)).toEqual(a.map((m) => m.seed));
      same += a.length;
    }
    expect(same).toBeGreaterThan(50);
  });
});
