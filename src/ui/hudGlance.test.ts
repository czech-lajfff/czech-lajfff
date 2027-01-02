import { describe, expect, it } from 'vitest';
import { HELP_MS, HudGlance, INTRO_MS, PlaceSign, lightLine, upcomingStops, type GlanceInput } from './hudGlance';

const base: GlanceInput = { now: 0, mode: 'foot', all: false, money: 500, energy: 80, ticket: 0, alcohol: 0, date: 'úterý' };
/** HUD po úvodním představení, bez jediné změny. */
function calm() {
  const g = new HudGlance();
  g.update(base);
  return { g, at: (over: Partial<GlanceInput>) => g.update({ ...base, now: INTRO_MS + 100_000, ...over }) };
}

describe('viditelnost údajů HUD', () => {
  it('po startu ukáže vše, potom nechá jen potřebné', () => {
    const g = new HudGlance();
    expect(g.update(base)).toEqual({ money: true, energy: true, ticket: true, alcohol: false, date: true, help: true });
    expect(g.update({ ...base, now: INTRO_MS + 1 })).toEqual({ money: false, energy: false, ticket: false, alcohol: false, date: false, help: true });
    expect(g.update({ ...base, now: HELP_MS + 1 }).help).toBe(false);
  });
  it('klávesy chůze ukazuje jen pěšky a v interiéru, ve vozidle by kryly panely a neplatí', () => {
    for (const mode of ['car', 'transit', 'flight'] as const) for (const all of [false, true]) expect(new HudGlance().update({ ...base, mode, all }).help).toBe(false);
    for (const mode of ['foot', 'indoor'] as const) expect(new HudGlance().update({ ...base, mode }).help).toBe(true);
  });
  it('změnu peněz ukáže na několik sekund a dluh stále', () => {
    const { g, at } = calm(), now = INTRO_MS + 100_000;
    expect(at({}).money).toBe(false);
    expect(at({ money: 440 }).money).toBe(true);
    expect(g.update({ ...base, now: now + 8_000, money: 440 }).money).toBe(false);
    expect(g.update({ ...base, now: now + 60_000, money: -10 }).money).toBe(true);
    expect(g.update({ ...base, now: now + 90_000, money: -10 }).money).toBe(true);
  });
  it('pomalá únava nebliká, nízký stav a skok se ukážou', () => {
    const { at } = calm();
    for (let e = 79; e > 36; e--) expect(at({ energy: e }).energy, String(e)).toBe(false);
    expect(at({ energy: 35 }).energy).toBe(true);
    expect(at({ energy: 70 }).energy).toBe(true);
  });
  it('jízdenku ukáže v MHD, před koncem a po koupi', () => {
    const { at } = calm();
    expect(at({ mode: 'transit' }).ticket).toBe(true);
    expect(at({}).ticket).toBe(false);
    expect(at({ ticket: 90 }).ticket).toBe(true);
    const long = calm(); long.at({ ticket: 90 });
    expect(long.g.update({ ...base, now: INTRO_MS + 200_000, ticket: 60 }).ticket).toBe(false);
    expect(long.g.update({ ...base, now: INTRO_MS + 201_000, ticket: 10 }).ticket).toBe(true);
  });
  it('otevřené okno nebo nastavení ukáže vše kromě nulového alkoholu', () => {
    const v = calm().at({ all: true });
    expect([v.money, v.energy, v.ticket, v.date, v.help, v.alcohol]).toEqual([true, true, true, true, true, false]);
  });
});

describe('uliční tabulka', () => {
  it('čeká na ustálení, po chvíli zmizí a stejnou ulici hned neopakuje', () => {
    const p = new PlaceSign();
    expect(p.update('Karlova', 0)).toBeNull();
    expect(p.update('Husova', 1_000)).toBeNull(); // jen křižovatka
    expect(p.update('Karlova', 1_500)).toBeNull();
    expect(p.update('Karlova', 3_400)).toBe('Karlova');
    expect(p.update('Karlova', 9_000)).toBeNull();
    p.update('Husova', 10_000);
    expect(p.update('Husova', 12_000)).toBe('Husova');
    p.update('Karlova', 20_000);
    expect(p.update('Karlova', 22_000)).toBeNull();
    p.update(undefined, 200_000); p.update('Husova', 200_100);
    expect(p.update('Husova', 202_000)).toBe('Husova');
  });
});

describe('jízda MHD', () => {
  const stops = ['Malostranská', 'Staroměstská', 'Národní divadlo', 'Karlovo náměstí', 'Albertov'];
  it('vypíše příští zastávky nejvýš k cíli', () => {
    expect(upcomingStops(stops, 1, undefined)).toEqual(['Staroměstská', 'Národní divadlo', 'Karlovo náměstí']);
    expect(upcomingStops(stops, 1, 2)).toEqual(['Staroměstská', 'Národní divadlo']);
    expect(upcomingStops(stops, 4, undefined)).toEqual(['Albertov']);
    expect(upcomingStops(stops, 9, undefined)).toEqual([]);
  });
  it('na světlé barvě linky volí tmavý text', () => {
    expect(lightLine('#FFC90E')).toBe(true);
    expect(lightLine('#7A0603')).toBe(false);
    expect(lightLine('neznámá')).toBe(false);
  });
});

it('stálá tabulka vydrží, na křižovatce počká a mimo ulici zmizí', () => {
  const p = new PlaceSign();
  expect(p.update('Karlova', 0, true)).toBeNull();
  expect(p.update('Karlova', 1800, true)).toBe('Karlova');
  expect(p.update('Husova', 9000, true)).toBe('Karlova');
  expect(p.update('Husova', 10799, true)).toBe('Karlova');
  expect(p.update('Husova', 10800, true)).toBe('Husova');
  expect(p.update('Husova', 22000, false)).toBeNull();
  expect(p.update('Husova', 22001, true)).toBe('Husova');
  expect(p.update(undefined, 23000, true)).toBeNull();
  expect(p.update('Husova', 24000, true)).toBeNull();
});
