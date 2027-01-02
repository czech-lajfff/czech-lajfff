import { describe, expect, it } from 'vitest';
import { dateKey, exchangeBalance, exchangeOffer, exchangeQuote, galleryAdmission, museumAdmission, museumHours, MUSEUM_TICKET_SECONDS, validMuseumPass } from '../../src/activities/purchaseLogic';
import { concertOffer, CONCERT_MINUTES, scheduledOffer, SHOW_MINUTES, showState } from '../../src/attractions/performanceLogic';
import { CONCERT_MODEL_SUMMER_BREAK, CONCERT_SCHEDULE, modelConcertSchedule } from '../../src/attractions/calendar';
import { Economy } from '../../src/activities/Economy';
import { GameTime } from '../../src/core/GameTime';
import { SAVE_VERSION, sanitizeSave } from '../../src/save/Save';

describe('směna peněz', () => {
  const rates = exchangeOffer('sports', 20261210)!.rates;
  it('vyžaduje doložený denní kurz a nesměšuje jeho nákupní a prodejní stranu', () => {
    const record = { date: 20261210, buyEuro: 25125, sellEuro: 23801, source: 'testovací podklad' };
    expect(exchangeOffer('real-life', 20251231)).toBeNull(); // samotný kurz ČNB nelze použít
    expect(exchangeOffer('real-life', 20261211, [record])).toBeNull();
    expect(exchangeOffer('real-life', 20261210, [record])).toEqual({ kind: 'documented', rates: record });
    expect(exchangeQuote('buy', record)).toBe(251.25);
    expect(exchangeQuote('sell', record)).toBe(238.01);
  });
  it('odděluje směnu ve sportovním režimu od účtu božské hry', () => {
    const time = new GameTime(12 * 3600, () => Date.UTC(2026, 11, 10));
    const god = new Economy({ notify: () => {} }, time, true, 'sports');
    const regular = new Economy({ notify: () => {} }, time, false, 'sports');
    const start = regular.money;
    expect(regular.exchange('buy')).toBe(true);
    expect(regular.euroCents).toBe(1000);
    expect(god.exchangeOffer).toBeNull();
    expect(god.exchange('buy')).toBe(false);
    expect(god.exchange('sell')).toBe(false);
    expect([god.money, god.euroCents, god.log.length]).toEqual([start, 0, 0]);
    expect(regular.exchange('sell')).toBe(true);
    expect(regular.exchange('sell')).toBe(false);
    expect([regular.money, regular.euroCents, regular.log.length]).toEqual([start, 0, 2]);
  });

  it('účtuje obě měny atomicky bez zisku ze zpětné směny', () => {
    expect(exchangeQuote('buy', rates)).toBe(242.45);
    expect(exchangeQuote('sell', rates)).toBe(242.45);
    const bought = exchangeBalance(1500, 0, 'buy', rates);
    expect(bought).toEqual({ czk: 1257.55, euroCents: 1000 });
    expect(exchangeBalance(bought!.czk, bought!.euroCents, 'sell', rates)).toEqual({ czk: 1500, euroCents: 0 });
  });

  it('odmítne nedostatek peněz, vadný zůstatek i přeplnění', () => {
    expect(exchangeBalance(242.44, 0, 'buy', rates)).toBeNull();
    expect(exchangeBalance(-10, 999, 'sell', rates)).toBeNull();
    expect(exchangeBalance(Infinity, 0, 'buy', rates)).toBeNull();
    expect(exchangeBalance(1e308, 0, 'buy', rates)).toBeNull();
    expect(exchangeBalance(1000, -1, 'buy', rates)).toBeNull();
    expect(exchangeBalance(1000, 100000000, 'buy', rates)).toBeNull();
    expect(exchangeBalance(-80, 1000, 'sell', rates)).toEqual({ czk: 162.45, euroCents: 0 });
  });
});

describe('výstavy', () => {
  const day = (m: number, d: number, wd: number) => ({ y: 2026, m, d, wd });
  it('Veletržní palác má volnou první neděli v měsíci i v roce 2027, zvláštní dny jen v roce 2026', () => {
    expect(galleryAdmission({ y: 2027, m: 1, d: 3, wd: 0 })?.price).toBe(0);
    expect(galleryAdmission({ y: 2027, m: 2, d: 7, wd: 0 })?.price).toBe(0);
    expect(galleryAdmission({ y: 2027, m: 1, d: 10, wd: 0 })?.price).toBe(250);
    expect(galleryAdmission({ y: 2027, m: 11, d: 17, wd: 3 })?.price).toBe(250);
  });

  it('dodrží normální hodiny, svátky a bezplatné dny', () => {
    expect(museumHours(day(12, 24, 4))).toBeNull();
    expect(museumHours(day(12, 25, 5))).toEqual({ open: 10, close: 18 });
    expect(galleryAdmission(day(12, 7, 1))).toBeNull();
    expect(galleryAdmission(day(12, 6, 0))?.price).toBe(0);
    expect(galleryAdmission(day(11, 17, 2))?.price).toBe(0);
    expect(galleryAdmission(day(12, 31, 4))).toEqual({ price: 250, open: 10, close: 16 });
  });

  it('doložený den zdarma má přednost před již koupeným lístkem, ale ne před zavřením', () => {
    expect(museumAdmission('real-life', day(12, 6, 0), 11, false)).toBe('free');
    expect(museumAdmission('real-life', day(12, 6, 0), 11, true)).toBe('free');
    expect(museumAdmission('real-life', day(12, 6, 0), 18, true)).toBe('closed');
    expect(museumAdmission('real-life', day(12, 13, 0), 11, false)).toBe('ticket');
    expect(museumAdmission('sports', day(12, 6, 0), 11, true)).toBe('pass');
  });

  it('ověřuje obě hranice platnosti, také při změně času zpět', () => {
    const pass = { from: 1000, until: 1000 + MUSEUM_TICKET_SECONDS };
    expect(validMuseumPass(null, 1000)).toBe(false);
    expect(validMuseumPass(pass, 999)).toBe(false);
    expect(validMuseumPass(pass, 1000)).toBe(true);
    expect(validMuseumPass(pass, pass.until - .001)).toBe(true);
    expect(validMuseumPass(pass, pass.until)).toBe(false);
  });
});

describe('představení', () => {
  it('nabídne doložený termín i cenu jen ve správném režimu, dni a čase', () => {
    const start = 19 * 3600;
    expect(scheduledOffer('real-life', 'theatre', 20261220, start - 60)).toMatchObject({ price: 250, start });
    expect(scheduledOffer('real-life', 'theatre', 20261220, start)).toBeNull();
    expect(scheduledOffer('real-life', 'theatre', 20261220, start - 901)).toBeNull();
    expect(scheduledOffer('real-life', 'theatre', 20261221, start - 60)).toBeNull();
    expect(scheduledOffer('real-life', 'planetarium', 20261220, start - 60)).toBeNull();
    expect(scheduledOffer('sports', 'theatre', 20261220, start - 60)).toBeNull();
    expect(showState('theatre', start, start - 60).waiting).toBe(60);
  });

  it('běží podle rozdílu skutečných časových razítek a nepřekročí konec', () => {
    const start = 1_798_500_000;
    expect(showState('theatre', start, start - 60).seconds).toBe(0);
    expect(showState('theatre', start, start + 45 * 60 - 1).cue).toBe(0);
    expect(showState('theatre', start, start + 45 * 60).cue).toBe(1);
    expect(showState('theatre', start, start + 65 * 60).cue).toBe(2);
    expect(showState('theatre', start, start + 180 * 60)).toMatchObject({ remaining: 0, progress: 1 });
    expect(SHOW_MINUTES.planetarium).toBe(50);
    expect(showState('planetarium', start, start + 50 * 60 - 1).remaining).toBe(1);
    expect(showState('planetarium', start, start + 50 * 60).remaining).toBe(0);
  });

  it('nabídne koncert jen v daném pražském sále a čtvrthodině před začátkem', () => {
    expect(CONCERT_SCHEDULE).toHaveLength(2);
    expect(concertOffer('real-life', 'rudolfinum', 20261218, 19.25 * 3600)).toMatchObject({ start: 19.5 * 3600, duration: 90, model: false, price: 390 });
    expect(concertOffer('real-life', 'rudolfinum', 20261218, 19.5 * 3600)).toBeNull();
    expect(concertOffer('real-life', 'rudolfinum', 20261218, 19.25 * 3600 - 1)).toBeNull();
    expect(concertOffer('real-life', 'smetana', 20261219, 19.75 * 3600)).toMatchObject({ start: 20 * 3600, model: false });
    // Přesný doložený den má přednost před týdenním modelem, zatímco sousední den je pouze model.
    expect(concertOffer('real-life', 'rudolfinum', 20261218, 19.25 * 3600)?.model).toBe(false);
    expect(concertOffer('real-life', 'rudolfinum', 20261225, 19.25 * 3600)).toMatchObject({ model: true, price: 550, priceRange: { min: 550, max: 1800 } });
    expect(concertOffer('real-life', 'smetana', 20261223, 19.25 * 3600)).toMatchObject({ model: true, price: 500, priceRange: { min: 500, max: 1200 } });
    expect(concertOffer('sports', 'smetana', 20261223, 19.25 * 3600)).toMatchObject({ model: true, price: 500, priceRange: { min: 500, max: 1200 } });
    expect(concertOffer('real-life', 'rudolfinum', 20261223, 19.25 * 3600)).toMatchObject({ model: true, price: 550 });
    expect(concertOffer('real-life', 'rudolfinum', 20261223, 19.5 * 3600)).toBeNull();
    expect(concertOffer('real-life', 'smetana', 20270714, 19.25 * 3600)).toBeNull();
    expect(concertOffer('real-life', 'smetana', 20261224, 14.75 * 3600)).toMatchObject({ model: true, start: 15 * 3600 });
    expect(concertOffer('real-life', 'rudolfinum', 20261224, 14.75 * 3600)).toBeNull();
    expect(concertOffer('real-life', 'rudolfinum', 20270101, 14.75 * 3600)).toMatchObject({ model: true, start: 15 * 3600 });
    expect(concertOffer('real-life', 'smetana', 20261224, 16.75 * 3600)).toMatchObject({ start: 17 * 3600 }); // druhé představení téhož dne
    expect(concertOffer('real-life', 'rudolfinum', 20270101, 19.75 * 3600)).toMatchObject({ start: 20 * 3600 });
  });

  it('nabídne stabilní modelový rozpis odvozený pouze z data a dodrží sezonu, svátky i letní čas', () => {
    const sample = { y: 2027, m: 3, d: 26 }; // pátek před jarním přechodem na letní čas
    expect(modelConcertSchedule(sample)).toEqual(modelConcertSchedule(sample));
    expect(modelConcertSchedule({ y: 2027, m: 3, d: 26 }).map(s => [s.venue, s.start]))
      .toEqual([['rudolfinum', 19.5 * 3600]]);
    expect(modelConcertSchedule({ y: 2027, m: 3, d: 31 }).map(s => s.start)).toEqual([19.5 * 3600, 19.5 * 3600]);
    expect(modelConcertSchedule({ y: 2027, m: 2, d: 29 })).toEqual([]); // neplatné datum
    expect(modelConcertSchedule({ y: 2027, m: 12, d: 24 }).map(s => [s.venue, s.start]))
      .toEqual([['smetana', 15 * 3600], ['smetana', 17 * 3600]]);
    expect(modelConcertSchedule({ y: 2027, m: 12, d: 31 }).map(s => [s.venue, s.start]))
      .toEqual([['rudolfinum', 15 * 3600], ['smetana', 16 * 3600], ['smetana', 19 * 3600]]);
    expect(modelConcertSchedule({ y: 2028, m: 1, d: 1 }).map(s => [s.venue, s.start]))
      .toEqual([['rudolfinum', 15 * 3600], ['rudolfinum', 20 * 3600], ['smetana', 15 * 3600], ['smetana', 19.5 * 3600]]);
    expect(modelConcertSchedule({ y: 2027, m: 6, d: 30 })).toHaveLength(2);
    expect(modelConcertSchedule({ y: 2027, m: 9, d: 1 })).toHaveLength(2);

    const breakDays: number[] = [];
    for (let ms = Date.UTC(2027, CONCERT_MODEL_SUMMER_BREAK.from.m - 1, CONCERT_MODEL_SUMMER_BREAK.from.d);
         ms <= Date.UTC(2027, CONCERT_MODEL_SUMMER_BREAK.through.m - 1, CONCERT_MODEL_SUMMER_BREAK.through.d); ms += 86400000) {
      const d = new Date(ms);
      expect(modelConcertSchedule({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() })).toEqual([]);
      breakDays.push(ms);
    }
    expect(breakDays).toHaveLength(62);
  });

  it('přes celý rok nepřekročí délku letní přestávky a obnoví nákupní okno ze save před i po koncertu', () => {
    const dates: number[] = [];
    for (let ms = Date.UTC(2027, 0, 1); ms <= Date.UTC(2027, 11, 31); ms += 86400000) {
      const d = new Date(ms);
      const date = { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
      if (modelConcertSchedule(date).length) dates.push(ms);
    }
    const longestHole = Math.max(...dates.slice(1).map((value, i) => (value - dates[i]) / 86400000 - 1));
    const summerBreakDays = Date.UTC(2027, 8, 1) / 86400000 - Date.UTC(2027, 5, 30) / 86400000 - 1;
    expect(longestHole).toBeLessThanOrEqual(summerBreakDays);

    const time = new GameTime(undefined, () => Date.UTC(2026, 11, 23, 18, 15));
    time.setInstant(Date.UTC(2026, 11, 23, 18, 15)); // 19.15 v Praze, prodej začíná 15 minut před
    const date = dateKey(time.today);
    const offer = concertOffer('real-life', 'smetana', date, time.seconds)!;
    expect(offer.model).toBe(true);
    const economy = new Economy({ notify: () => {} }, time, false, 'real-life');
    expect(economy.spend(offer.price, 'Modelový koncert')).toBe(true);

    const defaults = { pos: [0, 0] as [number, number], heading: 0, money: 1500 };
    const saveBefore = sanitizeSave({ v: SAVE_VERSION, pos: defaults.pos, heading: 0, money: economy.money,
      time: { day: time.day, seconds: time.seconds } }, defaults)!;
    const savedDate = new Date(saveBefore.time.day * 86400000);
    const savedDateKey = savedDate.getUTCFullYear() * 10000 + (savedDate.getUTCMonth() + 1) * 100 + savedDate.getUTCDate();
    expect(saveBefore.money).toBe(1000);
    expect(concertOffer('real-life', 'smetana', savedDateKey, saveBefore.time.seconds)).toMatchObject({ model: true, price: 500 });

    time.setInstant(Date.UTC(2026, 11, 23, 20, 0)); // koncert skončil v 21.00 pražského času
    const saveAfter = sanitizeSave({ v: SAVE_VERSION, pos: defaults.pos, heading: 0, money: economy.money,
      time: { day: time.day, seconds: time.seconds } }, defaults)!;
    const afterDate = new Date(saveAfter.time.day * 86400000);
    const afterDateKey = afterDate.getUTCFullYear() * 10000 + (afterDate.getUTCMonth() + 1) * 100 + afterDate.getUTCDate();
    expect(concertOffer('real-life', 'smetana', afterDateKey, saveAfter.time.seconds)).toBeNull();
  });

  it('má koncert skutečnou délku modelu, přestávku, druhou část a konec', () => {
    const start = 1_798_500_000;
    expect(CONCERT_MINUTES).toBe(90);
    expect(showState('concert', start, start + 40 * 60).cue).toBe(1);
    expect(showState('concert', start, start + 55 * 60).cue).toBe(2);
    expect(showState('concert', start, start + 87 * 60).cue).toBe(3);
    expect(showState('concert', start, start + 90 * 60 - 1).remaining).toBe(1);
    expect(showState('concert', start, start + 90 * 60)).toMatchObject({ remaining: 0, progress: 1 });
  });
});

describe('uložení nakoupených věcí', () => {
  const def = { money: 1500, pos: [0, 0] as [number, number], heading: 0 };
  it('v4 přidá prázdný stav a ponechá dluh i existující atrakce', () => {
    const attractions = { tickets: { planetarium: 20261210, ntm: 20261210 } };
    expect(sanitizeSave({ v: 4, money: -42, attractions }, def)).toMatchObject({
      v: SAVE_VERSION, money: -42, attractions, purchases: { euroCents: 0, museumPass: null },
    });
  });
  it('při načtení zachová nakoupená eura a platnost vstupenky, odmítne neplatný formát', () => {
    const purchases = { euroCents: 1000, museumPass: { from: 1000, until: 1000 + MUSEUM_TICKET_SECONDS } };
    expect(sanitizeSave({ v: SAVE_VERSION, purchases }, def)?.purchases).toEqual(purchases);
    expect(sanitizeSave({ v: SAVE_VERSION, purchases: { euroCents: '1000', museumPass: { from: 1000, until: 1001 } } }, def)?.purchases)
      .toEqual({ euroCents: 0, museumPass: null });
  });
});
