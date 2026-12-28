import { describe, it, expect } from 'vitest';
import {
  zooHours, zooFeedings, chairliftHours, sealionsClosed, ZOO_PRICES, CHAIRLIFT_PRICE, VENUES, venueStatus, nextOpening, isOpenAt, hhmm,
  matejskaRange, matejskaHours, signalRange, signalActive, newYearPhase, privateFireworksAllowed, easterSunday,
  fountainRegularShow, fountainRentable, HYDROPOLIS_OPENING, ymd, addDays, weekday,
} from '../../src/attractions/calendar';
import { MAX_POINTS, COLORS, TOOLS } from '../../src/attractions/Lennon';
import { LANDMARKS } from '../../src/data/landmarks';
import { toLocal } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';

const D = (y: number, m: number, d: number) => ({ y, m, d });

describe('kalendář: pomocné funkce', () => {
  it('Velikonoce a dny v týdnu', () => {
    expect(easterSunday(2026)).toEqual(D(2026, 4, 5));
    expect(easterSunday(2027)).toEqual(D(2027, 3, 28));
    expect(weekday(D(2026, 12, 1))).toBe(2); // úterý
    expect(ymd(addDays(D(2026, 12, 31), 1))).toBe(20270101);
  });
  it('formát času', () => {
    expect(hhmm(15.75)).toBe('15:45');
    expect(hhmm(10.999)).toBe('11:00');
    expect(isOpenAt({ open: 9, close: 16 }, 15.9)).toBe(true);
    expect(isOpenAt({ open: 9, close: 16, lastEntry: 15.5 }, 15.6)).toBe(false);
    expect(isOpenAt(null, 12)).toBe(false);
  });
});

describe('Zoo Praha', () => {
  it('otevírací doba podle měsíce (zoopraha.cz)', () => {
    expect(zooHours(D(2027, 1, 15))).toMatchObject({ open: 9, close: 16 });
    expect(zooHours(D(2027, 3, 10)).close).toBe(17);
    expect(zooHours(D(2027, 5, 10)).close).toBe(18);
    expect(zooHours(D(2027, 6, 10)).close).toBe(19);
    expect(zooHours(D(2027, 8, 10))).toMatchObject({ close: 21, lastEntry: 19 });
    expect(zooHours(D(2027, 9, 10)).close).toBe(18);
    expect(zooHours(D(2026, 10, 10)).close).toBe(17);
    // po přechodu na zimní čas (poslední neděle v říjnu 2026 = 25. 10.)
    expect(zooHours(D(2026, 10, 25)).close).toBe(16);
    expect(zooHours(D(2026, 12, 24))).toMatchObject({ close: 16, lastEntry: 14 });
  });
  it('vstupné a lachtani', () => {
    expect(ZOO_PRICES).toEqual({ adult: 330, child: 250, senior: 150, family: 1000 });
    expect(sealionsClosed(D(2026, 12, 31))).toBe(true); // před Novým rokem
    expect(zooFeedings(D(2026, 12, 24))).toContainEqual(expect.objectContaining({ species: 'sealion', time: 13.5 }));
    expect(sealionsClosed(D(2026, 12, 24))).toBe(false); // zveřejněná ukázka
    expect(sealionsClosed(D(2026, 12, 25))).toBe(false);
    expect(sealionsClosed(D(2026, 12, 4))).toBe(true); // pátek
    expect(sealionsClosed(D(2026, 12, 5))).toBe(false);
  });
  it('komentovaná krmení: v zimě jen o víkendech', () => {
    expect(zooFeedings(D(2026, 12, 1))).toEqual([]); // úterý
    const sat = zooFeedings(D(2026, 12, 5));
    expect(sat.find((f) => f.species === 'gorilla')?.time).toBe(15);
    expect(sat.find((f) => f.species === 'penguin')?.time).toBe(11);
    expect(sat.some((f) => f.species === 'monitor')).toBe(false);
    expect(zooFeedings(D(2026, 12, 6)).some((f) => f.species === 'monitor')).toBe(true); // neděle
    // Doložený výcvik o Velikonočním pondělí není pravidelným krmením.
    expect(sat.some((f) => f.species === 'sealion')).toBe(false);
    expect(zooFeedings(D(2026, 4, 6)).find((f) => f.species === 'sealion')?.time).toBe(13.5);
    expect(zooFeedings(D(2027, 6, 2)).find((f) => f.species === 'sealion')?.time).toBe(13.5);
    expect(zooFeedings(D(2027, 6, 4)).some((f) => f.species === 'sealion')).toBe(false);
    expect([...sat].sort((a, b) => a.time - b.time)).toEqual(sat);
  });
  it('sedačková lanovka (provozní kalendář DPP)', () => {
    expect(CHAIRLIFT_PRICE).toBe(40);
    expect(chairliftHours(D(2026, 12, 1))).toBeNull(); // úterý, 21. 11.–20. 12. jen víkendy
    expect(chairliftHours(D(2026, 12, 5))).toEqual({ open: 9.5, close: 16 });
    expect(chairliftHours(D(2026, 12, 21))).toBeNull();
    expect(chairliftHours(D(2026, 12, 28))).toBeNull();
    expect(chairliftHours(D(2026, 12, 23))).toEqual({ open: 9.5, close: 16 });
    expect(chairliftHours(D(2026, 12, 31))).toEqual({ open: 9.5, close: 14 });
    expect(chairliftHours(D(2027, 1, 3))).not.toBeNull();
    expect(chairliftHours(D(2027, 1, 4))).toBeNull(); // provoz ukončen
    expect(chairliftHours(D(2026, 7, 15))).toEqual({ open: 9.5, close: 19 });
    expect(chairliftHours(D(2026, 3, 19))).toBeNull();
  });
});

describe('muzea a památky', () => {
  it('ceník', () => {
    expect(VENUES.zlata.price).toBe(450);
    expect(VENUES.ntm.price).toBe(330);
    expect(VENUES.strahov.price).toBe(220);
    expect(VENUES.botanic.price).toBe(240);
    expect(VENUES.troja.price).toBe(200);
    expect(VENUES.vitkov.price).toBe(0);
  });
  it('otevírací doby', () => {
    expect(VENUES.ntm.hours(D(2026, 11, 30))).toBeNull(); // pondělí
    expect(VENUES.ntm.hours(D(2026, 12, 1))).toEqual({ open: 9, close: 18 });
    expect(VENUES.zlata.hours(D(2026, 12, 24))).toBeNull();
    expect(VENUES.zlata.hours(D(2026, 12, 1))?.close).toBe(17);
    expect(VENUES.zlata.hours(D(2027, 7, 1))?.close).toBe(17);
    expect(VENUES.strahov.hours(D(2026, 12, 25))).toBeNull();
    expect(VENUES.strahov.hours(D(2026, 12, 31))).toEqual({ open: 9, close: 12 });
    expect(VENUES.fatamorgana.hours(D(2026, 11, 30))).toBeNull();
    expect(VENUES.botanic.hours(D(2026, 12, 3))?.close).toBe(21); // čtvrtek, Křišťálová zahrada
    expect(VENUES.botanic.hours(D(2026, 12, 1))?.close).toBe(16);
    expect(VENUES.troja.hours(D(2026, 12, 1))).toBeNull(); // mimo sezónu
    expect(VENUES.troja.hours(D(2026, 7, 3))).toEqual({ open: 13, close: 18 }); // pátek
    expect(VENUES.lapidarium.hours(D(2027, 5, 5))).toBeNull();
  });
  it('stav u vchodu', () => {
    expect(venueStatus('ntm', D(2026, 12, 1), 10).open).toBe(true);
    expect(venueStatus('ntm', D(2026, 12, 1), 8).text).toContain('09:00');
    expect(venueStatus('lapidarium', D(2026, 12, 1), 10).text).toContain('do odvolání');
    // zavřeno: kdy se zase otevírá (NTM v pondělí zavřené)
    expect(venueStatus('ntm', D(2026, 12, 1), 20).text).toContain('zítra v 09:00');
    expect(venueStatus('ntm', D(2026, 12, 6), 20).text).toContain('8. 12. v 09:00');
    expect(venueStatus('ntm', D(2026, 12, 7), 2).text).toContain('zítra v 09:00');
    expect(nextOpening(VENUES.ntm.hours, D(2026, 12, 8), 2)).toBe('v 09:00');
    expect(nextOpening(VENUES.lapidarium.hours, D(2026, 12, 8), 2)).toBeNull();
    expect(venueStatus('troja', D(2026, 12, 1), 12).text).toContain('mimo sezónu');
  });
  it('Hydropolis až od otevření (jaro 2028)', () => {
    expect(VENUES.hydropolis.hours(D(2028, 3, 31))).toBeNull();
    expect(ymd(HYDROPOLIS_OPENING)).toBe(20280401);
    expect(VENUES.hydropolis.hours(D(2028, 4, 1))).not.toBeNull();
  });
});

it('sváteční rozpisy mají přednost před běžným týdnem a večerní výstavou', () => {
  const ntm = VENUES.ntm.hours, zahrada = VENUES.botanic.hours, fatamorgana = VENUES.fatamorgana.hours;
  expect(ntm(D(2026, 12, 24))).toBeNull();
  expect(ntm(D(2026, 12, 25))).toEqual({ open: 11, close: 18 });
  expect(ntm(D(2026, 12, 28))).toEqual({ open: 9, close: 18 });
  expect(ntm(D(2026, 12, 31))).toEqual({ open: 9, close: 16 });
  expect(ntm(D(2027, 1, 1))).toEqual({ open: 11, close: 18 });
  expect(ntm(D(2027, 1, 4))).toBeNull();
  expect([24, 25, 26, 31].map(d => zahrada(D(2026, 12, d))?.close)).toEqual([14, 16, 21, 14]);
  expect(fatamorgana(D(2026, 12, 24))).toEqual({ open: 9, close: 14, lastEntry: 13.5 });
  expect(fatamorgana(D(2026, 12, 25))).toEqual({ open: 9, close: 16, lastEntry: 15.5 });
  expect(fatamorgana(D(2026, 12, 31))).toEqual({ open: 9, close: 14, lastEntry: 13.5 });
  expect(fatamorgana(D(2027, 1, 1))).toEqual({ open: 9, close: 16, lastEntry: 15.5 });
  expect(fatamorgana(D(2026, 12, 28))).toBeNull(); // pondělí
  expect(VENUES.strahov.hours(D(2027, 3, 28))).toBeNull();
});

describe('sezónní eventy', () => {
  it('Matějská pouť 2026 a odhad 2027', () => {
    const r = matejskaRange(2026);
    expect(r).toMatchObject({ from: D(2026, 2, 21), to: D(2026, 4, 19), estimated: false });
    const e = matejskaRange(2027);
    expect(e.estimated).toBe(true);
    expect(weekday(e.from)).toBe(6);
    expect(e.from).toEqual(D(2027, 2, 20));
    expect(matejskaHours(D(2026, 3, 7))).toEqual({ open: 10, close: 22, entry: 30 }); // sobota
    expect(matejskaHours(D(2026, 3, 10))).toEqual({ open: 13, close: 21, entry: 0 }); // úterý
    expect(matejskaHours(D(2026, 3, 9))).toBeNull(); // pondělí
    expect(matejskaHours(D(2026, 4, 3))).toEqual({ open: 10, close: 22, entry: 30 }); // Velký pátek
    expect(matejskaHours(D(2026, 4, 6))).toEqual({ open: 10, close: 22, entry: 30 }); // Velikonoční pondělí
    expect(matejskaHours(D(2026, 5, 1))).toBeNull();
  });
  it('Signal Festival', () => {
    expect(signalRange(2026)).toMatchObject({ from: D(2026, 10, 15), to: D(2026, 10, 18), estimated: false });
    expect(signalActive(D(2026, 10, 16), 20)).toBe(true);
    expect(signalActive(D(2026, 10, 16), 12)).toBe(false);
    expect(signalActive(D(2026, 10, 16), 18.99)).toBe(false);
    expect(signalActive(D(2026, 10, 16), 19)).toBe(true);
    expect(signalActive(D(2026, 10, 16), 22.99)).toBe(true);
    expect(signalActive(D(2026, 10, 16), 23)).toBe(true);
    expect(signalActive(D(2026, 10, 16), 23.5)).toBe(true);
    expect(signalActive(D(2026, 10, 16), 23.99)).toBe(true);
    expect(signalActive(D(2026, 10, 18), 23.5)).toBe(true);
    expect(signalActive(D(2026, 10, 19), 0)).toBe(false);
    expect(signalActive(D(2026, 10, 20), 20)).toBe(false);
    expect(signalRange(2027)).toEqual({ from: D(2027, 10, 14), to: D(2027, 10, 17), estimated: false });
    const e = signalRange(2028);
    expect(e.estimated).toBe(true);
    expect(weekday(e.from)).toBe(4);
    expect(e.from.d).toBeGreaterThanOrEqual(15);
  });
  it('Silvestr: davy, půlnoc, soukromé ohňostroje jen v čase výjimky', () => {
    expect(newYearPhase(D(2026, 12, 31), 21)).toBe('none');
    expect(newYearPhase(D(2026, 12, 31), 23.5)).toBe('crowds');
    expect(newYearPhase(D(2027, 1, 1), 0.1)).toBe('midnight');
    expect(newYearPhase(D(2027, 1, 1), 1)).toBe('crowds');
    expect(newYearPhase(D(2027, 1, 1), 3)).toBe('none');
    expect(privateFireworksAllowed(D(2026, 12, 31), 16.9)).toBe(false);
    expect(privateFireworksAllowed(D(2026, 12, 31), 17)).toBe(true);
    expect(privateFireworksAllowed(D(2027, 1, 1), 1.9)).toBe(true);
    expect(privateFireworksAllowed(D(2027, 1, 1), 2)).toBe(false);
  });
  it('Křižíkova fontána: pravidelná show v roce 2026 není, pronájem jen večer', () => {
    expect(fountainRegularShow(D(2026, 7, 1))).toBe(false);
    expect(fountainRegularShow(D(2025, 7, 1))).toBe(true);
    expect(fountainRentable(20, true)).toBe(true);
    expect(fountainRentable(14, false)).toBe(false);
  });
});

describe('Lennonova zeď a památky', () => {
  it('rozumné limity kresby', () => {
    expect(MAX_POINTS).toBeLessThanOrEqual(5000);
    expect(COLORS.length).toBeGreaterThan(4);
    expect(TOOLS.map((t) => t.name)).toEqual(['Tužka', 'Fixa', 'Křída']);
  });
  it('nové památky jsou v bboxu a mají unikátní id', () => {
    const ids = LANDMARKS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['zoo', 'troja', 'botanicka', 'prumyslovy', 'krizik', 'vitkov', 'stromovka', 'metronom', 'hydropolis']) expect(ids).toContain(id);
    for (const l of LANDMARKS) {
      expect(l.lat).toBeGreaterThan(BBOX.south); expect(l.lat).toBeLessThan(BBOX.north);
      expect(l.lon).toBeGreaterThan(BBOX.west); expect(l.lon).toBeLessThan(BBOX.east);
      expect(Number.isFinite(toLocal(l.lat, l.lon)[0])).toBe(true);
    }
  });
});

describe('Zrcadlové bludiště', () => {
  const hours = VENUES.maze.hours;
  it('mění hodiny v dubnu, červenci a říjnu', () => {
    for (const [m, open, close] of [[3,10,18],[4,9,19],[6,9,19],[7,9,19.5],[9,9,19.5],[10,10,18]]) {
      expect(hours(D(2026,m,1))).toEqual({open,close});
    }
  });
  it('první hodina je za polovinu kromě 25. prosince a Nového roku', () => {
    const v = VENUES.maze;
    expect(v.priceAt!(D(2026, 8, 1), 9.99)).toBe(75);
    expect(v.priceAt!(D(2026, 8, 1), 10)).toBe(150);
    expect(v.priceAt!(D(2026, 12, 25), 11)).toBe(150);
    expect(v.priceAt!(D(2027, 1, 1), 11)).toBe(150);
  });
  it('sváteční výjimky neopakuje v dalších letech', () => {
    expect(hours(D(2026,12,24))?.close).toBe(15);
    expect(hours(D(2027,1,1))).toEqual({open:11,close:19});
    expect(hours(D(2027,12,24))?.close).toBe(18);
  });
});
