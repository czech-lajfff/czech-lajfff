import { describe, expect, it } from 'vitest';
import { GameTime, pragueClock, pragueOffset, resumeUntil } from '../../src/core/GameTime';

const ymd = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];
/** hodiny s řízeným skutečným časem (UTC) */
const at = (iso: string) => {
  let now = Date.parse(iso);
  const time = new GameTime(undefined, () => now);
  const rung: number[] = [];
  time.onHour.push((h) => rung.push(h));
  const days: number[][] = [];
  time.onDay.push(() => days.push(ymd(time.date)));
  return { time, rung, days, to: (next: string) => { now = Date.parse(next); time.update(0.016); } };
};

describe('GameTime: skutečný pražský čas', () => {
  it('zimní i letní čas bez ohledu na pásmo prohlížeče', () => {
    const w = at('2026-12-06T22:15:30Z').time;
    expect([w.format(), w.seconds % 60, ymd(w.date)]).toEqual(['23:15', 30, [2026, 12, 6]]);
    expect(at('2026-07-15T10:00:00Z').time.format()).toBe('12:00');
    // v Praze už je další den
    const n = at('2026-12-06T23:30:00Z').time;
    expect([n.format(), ymd(n.date), n.today.wd]).toEqual(['00:30', [2026, 12, 7], 1]);
  });

  it('za hodinu uběhne hodina, o půlnoci se posune den i datum a odbije se', () => {
    const c = at('2026-12-31T22:59:59Z'), day = c.time.day, abs = c.time.abs;
    c.to('2026-12-31T23:00:00Z');
    expect([c.time.format(), c.time.day - day, c.time.abs - abs, ymd(c.time.date)]).toEqual(['00:00', 1, 1, [2027, 1, 1]]);
    expect(c.rung).toEqual([0]);
    c.to('2026-12-31T23:01:40Z');
    expect(c.time.seconds).toBe(100);
    expect(c.days).toEqual([[2027, 1, 1]]);
  });

  it('změna na letní čas: z 1:59:59 na 3:00:00', () => {
    const c = at('2027-03-28T00:59:59Z'), abs = c.time.abs;
    expect(c.time.format()).toBe('01:59');
    c.to('2027-03-28T01:00:00Z');
    expect([c.time.format(), c.time.abs - abs, c.rung, c.days]).toEqual(['03:00', 1, [3], []]);
  });

  it('změna na zimní čas: z 2:59:59 zpět na 2:00:00, plynulý čas běží dál', () => {
    const c = at('2026-10-25T00:59:59Z'), abs = c.time.abs;
    expect(c.time.format()).toBe('02:59');
    c.to('2026-10-25T01:00:00Z');
    expect([c.time.format(), c.time.abs - abs, c.days]).toEqual(['02:00', 1, []]);
  });

  it('po pauze nebo návratu na kartu se srovná a zmeškané hodiny neodbije', () => {
    const c = at('2026-12-06T10:30:00Z');
    c.time.paused = true;
    c.to('2026-12-07T04:30:00Z');
    expect(c.days).toEqual([]);
    expect(c.time.format()).toBe('11:30');
    c.time.paused = false;
    c.to('2026-12-07T10:30:00Z');
    expect([c.time.format(), c.rung, c.days]).toEqual(['11:30', [], [[2026, 12, 7]]]);
    // přes víc dní
    c.to('2026-12-09T07:00:00Z');
    expect([c.time.format(), ymd(c.time.date), c.rung, c.days]).toEqual(['08:00', [2026, 12, 9], [], [[2026, 12, 7], [2026, 12, 9]]]);
  });

  it('skutečný čas posunout nejde, ručně nastavený běží od nastavené hodnoty', () => {
    const c = at('2026-12-06T10:30:00Z');
    c.time.advance(3600);
    expect(c.time.format()).toBe('11:30');
    c.time.setDate(2026, 12, 4);
    c.time.seconds = 23 * 3600;
    const day = c.time.day;
    c.time.update(60);
    expect([c.time.format(), ymd(c.time.date)]).toEqual(['23:01', [2026, 12, 4]]);
    c.time.advance(2 * 3600);
    expect([c.time.format(), c.time.day - day, ymd(c.time.date)]).toEqual(['01:01', 1, [2026, 12, 5]]);
    expect(c.days).toEqual([[2026, 12, 4], [2026, 12, 5]]);
  });

  it('přelom března a dubna v letním pásmu nastane ve 22:00 UTC', () => {
    const c = at('2027-03-31T21:59:59Z');
    c.to('2027-03-31T22:00:00Z');
    expect([c.time.format(), c.days]).toEqual(['00:00', [[2027, 4, 1]]]);
  });

  it('setDate v pauze oznámí změnu v obou směrech, stejné datum ne; hodiny a platnost neposune', () => {
    const c = at('2027-04-01T10:30:00Z'), abs = c.time.abs;
    c.time.paused = true;
    c.time.setDate(2027, 4, 1);
    c.time.setDate(2027, 3, 31);
    c.time.setDate(2027, 3, 31);
    c.time.setDate(2027, 4, 1);
    expect([c.time.abs, c.rung, c.days]).toEqual([abs, [], [[2027, 3, 31], [2027, 4, 1]]]);
  });

  it('ruční skok přes více půlnocí oznámí jen výsledný den', () => {
    const c = at('2027-03-31T21:59:59Z');
    c.time.setDate(2027, 3, 31);
    c.time.advance(2 * 86400 + 1);
    expect([c.time.format(), c.days]).toEqual(['00:00', [[2027, 4, 3]]]);
  });
});

describe('platnost jízdenky po načtení', () => {
  const now = Date.parse('2026-12-07T00:00:00Z') / 1000;
  it('starší save (sekundy od začátku hry): zachová zbývající dobu', () => {
    const saved = { day: 2, seconds: 3600 }, t = 2 * 86400 + 3600;
    expect(resumeUntil(t + 1800, saved, now)).toBe(now + 1800);
    expect(resumeUntil(t - 60, saved, now)).toBe(now - 60); // propadlá zůstane propadlá
  });
  it('nový save: skutečný čas beze změny (platnost běží i mimo hru)', () => {
    expect(resumeUntil(now - 5, { day: 20793, seconds: 0 }, now)).toBe(now - 5);
    expect(resumeUntil(now + 600, { day: 20793, seconds: 0 }, now)).toBe(now + 600);
  });
});

describe('pragueOffset a pragueClock', () => {
  it('v zimě je posun proti UTC jedna hodina a v létě dvě', () => {
    expect(pragueOffset(Date.parse('2026-01-15T12:00:00Z'))).toBe(3600000);
    expect(pragueOffset(Date.parse('2026-07-15T12:00:00Z'))).toBe(7200000);
  });

  it('na jaře se posun překlopí přesně s přechodem letního času', () => {
    expect(pragueOffset(Date.parse('2026-03-29T00:59:59Z'))).toBe(3600000);
    expect(pragueOffset(Date.parse('2026-03-29T01:00:00Z'))).toBe(7200000);
  });

  it('na podzim se posun překlopí zpět na zimní čas', () => {
    expect(pragueOffset(Date.parse('2026-10-25T00:59:59Z'))).toBe(7200000);
    expect(pragueOffset(Date.parse('2026-10-25T01:00:00Z'))).toBe(3600000);
  });

  it('pragueClock z epochy a lednového poledne UTC dává pražský den a sekundy od půlnoci', () => {
    expect(pragueClock(0)).toEqual({ day: 0, seconds: 3600 });
    const january = pragueClock(Date.parse('2026-01-15T12:00:00Z'));
    expect(january.day).toBe(Date.UTC(2026, 0, 15) / 86400000);
    expect(january.seconds).toBe(13 * 3600);
  });

  it('pragueClock v létě přetéká přes půlnoc do dalšího pražského dne', () => {
    const clock = pragueClock(Date.parse('2026-07-15T22:30:00Z'));
    expect(clock.day).toBe(Date.UTC(2026, 6, 16) / 86400000);
    expect(clock.seconds).toBe(1800);
  });

  it('pragueClock s předaným posunem Intí formátování nepoužije a pro čas před epochou počítá záporně správně', () => {
    expect(pragueClock(0, 7200000)).toEqual({ day: 0, seconds: 7200 });
    expect(pragueClock(-3600000)).toEqual({ day: 0, seconds: 0 });
    const beforeEpoch = pragueClock(-3600001);
    expect(beforeEpoch.day).toBe(-1);
    expect(beforeEpoch.seconds).toBeCloseTo(86399.999, 10);
  });
});

const liveAtMs = (startMs: number) => {
  let now = startMs;
  const time = new GameTime(undefined, () => now);
  const rung: number[] = [];
  time.onHour.push(h => rung.push(h));
  return { time, rung, at: (nextMs: number) => { now = nextMs; time.update(0.016); } };
};

describe('GameTime: přechody času v dalších letech', () => {
  // Poslední neděle března a října 2027–2030; přepnutí je v 01:00 UTC.
  it.each([
    [2027, 28, 31], [2028, 26, 29], [2029, 25, 28], [2030, 31, 27],
  ])('rok %i: posun se na jaře překlopí %i. 3. a na podzim %i. 10. přesně v 01:00 UTC', (year, spring, autumn) => {
    const springAt = Date.UTC(year, 2, spring, 1, 0, 0), autumnAt = Date.UTC(year, 9, autumn, 1, 0, 0);
    expect(pragueOffset(springAt - 1000)).toBe(3600000);
    expect(pragueOffset(springAt)).toBe(7200000);
    expect(pragueOffset(autumnAt - 1000)).toBe(7200000);
    expect(pragueOffset(autumnAt)).toBe(3600000);
  });

  it('pragueOffset a pragueClock drží hranici i s milisekundami', () => {
    const springBefore = Date.UTC(2028, 2, 26, 0, 59, 59, 999), springAt = Date.UTC(2028, 2, 26, 1, 0, 0, 1);
    expect(pragueOffset(springBefore)).toBe(3600000);
    expect(pragueOffset(springAt)).toBe(7200000);
    const springClock = pragueClock(Date.UTC(2028, 2, 26, 1, 0, 0, 500));
    expect(springClock.day).toBe(Date.UTC(2028, 2, 26) / 86400000);
    expect(springClock.seconds).toBeCloseTo(3 * 3600 + 0.5, 9);
    const autumnBefore = Date.UTC(2028, 9, 29, 0, 59, 59, 999), autumnAt = Date.UTC(2028, 9, 29, 1, 0, 0, 1);
    expect(pragueOffset(autumnBefore)).toBe(7200000);
    expect(pragueOffset(autumnAt)).toBe(3600000);
    expect(pragueClock(Date.UTC(2028, 9, 29, 1, 0, 0, 500)).seconds).toBeCloseTo(2 * 3600 + 0.5, 9);
  });

  it('jaro 2028 přeskočí 02:00 na 03:00 a přes 120 s zmeškanou hodinu neodbije', () => {
    const c = at('2028-03-26T00:59:59Z');
    expect(c.time.format()).toBe('01:59');
    c.to('2028-03-26T01:00:00Z');
    expect([c.time.format(), c.rung, c.days]).toEqual(['03:00', [3], []]);
    expect(c.time.abs).toBe(Date.parse('2028-03-26T01:00:00Z') / 1000);
  });

  it('podzim 2028 zopakuje 02:00 bez druhého odbití a 03:00 odbije až po skončení opakované hodiny', () => {
    const c = at('2028-10-29T00:59:59Z');
    expect(c.time.format()).toBe('02:59');
    c.to('2028-10-29T01:00:00Z');
    expect([c.time.format(), c.rung, c.days]).toEqual(['02:00', [], []]);
    c.to('2028-10-29T01:59:59Z');
    expect([c.time.format(), c.rung]).toEqual(['02:59', []]);
    c.to('2028-10-29T02:00:00Z');
    expect([c.time.format(), c.rung, c.days]).toEqual(['03:00', [3], []]);
    expect(c.time.abs).toBe(Date.parse('2028-10-29T02:00:00Z') / 1000);
  });

  it('podzim 2027 (poslední říjnová neděle 31. 10.) vrací čas z 02:59:59 na 02:00:00', () => {
    const c = at('2027-10-31T00:59:59Z'), abs = c.time.abs;
    expect(c.time.format()).toBe('02:59');
    c.to('2027-10-31T01:00:00Z');
    expect([c.time.format(), c.time.abs - abs, c.time.abs]).toEqual(['02:00', 1, Date.parse('2027-10-31T01:00:00Z') / 1000]);
  });
});

describe('GameTime: zobrazení nezávislé na pásmu stroje', () => {
  it('pražské datum a den v týdnu odpovídají Praze i v okamžiku, kdy je v UTC ještě předchozí den', () => {
    const summer = at('2026-07-15T22:30:00Z').time;
    expect(summer.format()).toBe('00:30');
    expect(summer.today).toEqual({ y: 2026, m: 7, d: 16, wd: 4 });
    expect([summer.date.getFullYear(), summer.date.getMonth() + 1, summer.date.getDate(), summer.date.getDay()]).toEqual([2026, 7, 16, 4]);

    const winter = at('2026-12-31T23:30:00Z').time;
    expect(winter.format()).toBe('00:30');
    expect(winter.today).toEqual({ y: 2027, m: 1, d: 1, wd: 5 });
    expect([winter.date.getFullYear(), winter.date.getMonth() + 1, winter.date.getDate(), winter.date.getDay()]).toEqual([2027, 1, 1, 5]);
  });

  it('posun Prague je v zimě 1 h a v létě 2 h bez ohledu na datum zobrazené ve stejném okamžiku', () => {
    const summer = Date.parse('2026-07-15T22:30:00Z'), winter = Date.parse('2026-12-31T23:30:00Z');
    expect(pragueOffset(summer)).toBe(2 * 3600000);
    expect(pragueOffset(winter)).toBe(3600000);
    expect(pragueClock(summer)).toEqual({ day: Date.UTC(2026, 6, 16) / 86400000, seconds: 30 * 60 });
    expect(pragueClock(winter)).toEqual({ day: Date.UTC(2027, 0, 1) / 86400000, seconds: 30 * 60 });
  });

  it('půlnoc přepne datum, den v týdnu i odznak vánočních trhů nezávisle na okamžiku UTC', () => {
    const c = at('2026-12-06T22:59:59Z');
    expect([c.time.format(), ymd(c.time.date), c.time.today.wd, c.time.christmasSeason]).toEqual(['23:59', [2026, 12, 6], 0, true]);
    c.to('2026-12-06T23:00:00Z');
    expect([c.time.format(), ymd(c.time.date), c.time.today.wd]).toEqual(['00:00', [2026, 12, 7], 1]);
    expect(c.days).toEqual([[2026, 12, 7]]);
    expect(c.rung).toEqual([0]);
  });
});

describe('GameTime: srovnání po pauze a hranice odbití', () => {
  it('krátká pauza přes jarní přechod se po návratu srovná a odbije 03:00', () => {
    const c = at('2028-03-26T00:59:30Z');
    c.time.paused = true;
    c.to('2028-03-26T01:00:30Z');
    expect([c.time.format(), c.rung, c.days]).toEqual(['01:59', [], []]);
    c.time.paused = false;
    c.to('2028-03-26T01:00:31Z');
    expect([c.time.format(), c.rung, c.days]).toEqual(['03:00', [3], []]);
    expect(c.time.abs).toBeCloseTo(Date.parse('2028-03-26T01:00:31Z') / 1000, 6);
  });

  it('krátká pauza přes podzimní přechod se po návratu srovná a opakovanou 02:00 znovu neodbije', () => {
    const c = at('2028-10-29T00:59:30Z');
    c.time.paused = true;
    c.to('2028-10-29T01:00:30Z');
    expect([c.time.format(), c.rung]).toEqual(['02:59', []]);
    c.time.paused = false;
    c.to('2028-10-29T01:00:31Z');
    expect([c.time.format(), c.rung, c.days]).toEqual(['02:00', [], []]);
    expect(c.time.abs).toBeCloseTo(Date.parse('2028-10-29T01:00:31Z') / 1000, 6);
  });

  it('dlouhá pauza přes jarní přechod a půlnoc srovná datum, čas i abs a zmeškanou hodinu neodbije', () => {
    const c = at('2027-03-27T22:59:00Z');
    expect(ymd(c.time.date)).toEqual([2027, 3, 27]);
    c.time.paused = true;
    c.to('2027-03-28T12:00:00Z');
    expect(c.time.format()).toBe('23:59');
    c.time.paused = false;
    c.to('2027-03-28T12:00:01Z');
    expect([c.time.format(), c.rung, c.days]).toEqual(['14:00', [], [[2027, 3, 28]]]);
    expect(c.time.abs).toBeCloseTo(Date.parse('2027-03-28T12:00:01Z') / 1000, 6);
  });

  it('odbití po pauze projde přesně do 120 s včetně, po 121 s už ne', () => {
    const edge = at('2026-12-06T10:58:59Z');
    edge.to('2026-12-06T11:00:59Z');
    expect(edge.rung).toEqual([12]);
    const over = at('2026-12-06T10:58:58Z');
    over.to('2026-12-06T11:00:59Z');
    expect(over.rung).toEqual([]);
    expect(over.time.format()).toBe('12:00');
  });
});

describe('GameTime: time.abs přes půlnoc, konec roku a přestupný den', () => {
  it('abs přes půlnoc odpovídá skutečnému epochovému času a roste přesně o sekundy', () => {
    const c = at('2026-12-10T22:59:59Z');
    expect(c.time.abs).toBe(Date.parse('2026-12-10T22:59:59Z') / 1000);
    const day = c.time.day;
    c.to('2026-12-10T23:00:00Z');
    expect([ymd(c.time.date), c.time.day - day, c.time.abs]).toEqual([[2026, 12, 11], 1, Date.parse('2026-12-10T23:00:00Z') / 1000]);
    expect(c.time.abs - Date.parse('2026-12-10T22:59:59Z') / 1000).toBe(1);
  });

  it('abs přes konec roku 2026/2027 zůstane spojitý a vánoční sezóna drží do 6. ledna', () => {
    const c = at('2026-12-31T22:59:59Z');
    expect(c.time.abs).toBe(Date.parse('2026-12-31T22:59:59Z') / 1000);
    const day = c.time.day;
    c.to('2026-12-31T23:00:00Z');
    expect([c.time.format(), ymd(c.time.date), c.time.today.wd, c.time.day - day]).toEqual(['00:00', [2027, 1, 1], 5, 1]);
    expect(c.time.abs).toBe(Date.parse('2026-12-31T23:00:00Z') / 1000);
    expect(c.days).toEqual([[2027, 1, 1]]);
    expect(c.time.christmasSeason).toBe(true);
    c.time.setDate(2027, 1, 6);
    expect(c.time.christmasSeason).toBe(true);
    c.time.setDate(2027, 1, 7);
    expect(c.time.christmasSeason).toBe(false);
  });

  it('abs přes 29. únor 2028 zůstane spojitý a den v týdnu sedí', () => {
    const c = at('2028-02-28T22:59:59Z');
    const day = c.time.day;
    expect(c.time.abs).toBe(Date.parse('2028-02-28T22:59:59Z') / 1000);
    c.to('2028-02-28T23:00:00Z');
    expect([c.time.format(), ymd(c.time.date), c.time.today.wd, c.time.day - day]).toEqual(['00:00', [2028, 2, 29], 2, 1]);
    expect(c.time.abs).toBe(Date.parse('2028-02-28T23:00:00Z') / 1000);
    c.to('2028-02-29T23:00:00Z');
    expect([c.time.format(), ymd(c.time.date), c.time.today.wd, c.time.day - day]).toEqual(['00:00', [2028, 3, 1], 3, 2]);
    expect(c.time.abs).toBe(Date.parse('2028-02-29T23:00:00Z') / 1000);
    expect(c.days).toEqual([[2028, 2, 29], [2028, 3, 1]]);
  });

  it('abs přes jarní a podzimní přechod se posune přesně o skutečný čas i s milisekundami', () => {
    const spring = liveAtMs(Date.parse('2028-03-26T00:59:59.250Z'));
    expect(spring.time.abs).toBeCloseTo(Date.parse('2028-03-26T00:59:59.250Z') / 1000, 6);
    spring.at(Date.parse('2028-03-26T01:00:00.750Z'));
    expect([spring.time.format(), spring.rung]).toEqual(['03:00', [3]]);
    expect(spring.time.abs).toBeCloseTo(Date.parse('2028-03-26T01:00:00.750Z') / 1000, 6);
    expect(spring.time.abs - Date.parse('2028-03-26T00:59:59.250Z') / 1000).toBeCloseTo(1.5, 6);

    const autumn = liveAtMs(Date.parse('2028-10-29T00:59:59.250Z'));
    autumn.at(Date.parse('2028-10-29T01:00:00.750Z'));
    expect(autumn.time.format()).toBe('02:00');
    expect(autumn.time.abs).toBeCloseTo(Date.parse('2028-10-29T01:00:00.750Z') / 1000, 6);
    expect(autumn.time.abs - Date.parse('2028-10-29T00:59:59.250Z') / 1000).toBeCloseTo(1.5, 6);
  });

  it('ruční advance přes konec roku i přestupný den posune abs o simulované sekundy a datum o dny', () => {
    const year = at('2026-12-31T10:00:00Z');
    year.time.setDate(2026, 12, 31);
    year.time.seconds = 23 * 3600 + 59 * 60 + 59;
    const abs0 = year.time.abs, day0 = year.time.day;
    year.time.advance(120);
    expect([year.time.format(), year.time.seconds, year.time.day - day0, year.time.abs - abs0]).toEqual(['00:01', 119, 1, 120]);
    expect(year.days.at(-1)).toEqual([2027, 1, 1]);
    expect(year.rung.at(-1)).toBe(0);

    const leap = at('2028-02-28T10:00:00Z');
    leap.time.setDate(2028, 2, 28);
    leap.time.seconds = 23 * 3600 + 59 * 60 + 59;
    const leapAbs = leap.time.abs, leapDay = leap.time.day;
    leap.time.advance(2);
    expect([leap.time.format(), leap.time.day - leapDay, ymd(leap.time.date), leap.time.abs - leapAbs]).toEqual(['00:00', 1, [2028, 2, 29], 2]);
    leap.time.advance(86400);
    expect([leap.time.format(), leap.time.day - leapDay, ymd(leap.time.date), leap.time.abs - leapAbs]).toEqual(['00:00', 2, [2028, 3, 1], 86402]);
    expect(leap.days).toEqual([[2028, 2, 29], [2028, 3, 1]]);
  });
});
