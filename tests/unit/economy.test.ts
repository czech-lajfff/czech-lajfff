import { describe, expect, it, vi } from 'vitest';
import { Economy, balanceAfter } from '../../src/activities/Economy';
import { GameTime } from '../../src/core/GameTime';

const setup = () => {
  const time = new GameTime(23 * 3600 + 50 * 60, () => Date.UTC(2026, 11, 10));
  return { time, eco: new Economy({ notify: vi.fn() }, time) };
};

it('počítá platnost každé jízdenky od nákupu i přes půlnoc', () => {
  const { time, eco } = setup();
  const money = eco.money;
  expect(eco.buyTicket('30')).toBe(true);
  expect(eco.hasValidTicket('funicular')).toBe(false);
  time.advance(15 * 60);
  expect(eco.ticketMinutes).toBe(15);
  expect(eco.buyTicket('90')).toBe(true);
  expect(eco.money).toBe(money - 36 - 46);
  time.advance(90 * 60 - 1);
  expect(eco.ticketMinutes).toBe(1);
  time.advance(1);
  expect(eco.hasValidTicket()).toBe(false);
  time.advance(500);
  eco.buyTicket('24h');
  expect(eco.money).toBe(money - 36 - 46 - 140);
  expect(eco.ticketMinutes).toBe(1440);
  expect(eco.hasValidTicket('funicular')).toBe(true);
});

it('neúspěšný nákup nic neúčtuje, pokuta může vytvořit dluh', () => {
  const { eco } = setup();
  eco.money = 10;
  expect(eco.buyTicket('30')).toBe(false);
  expect(eco.tickets).toEqual([]);
  expect(eco.log).toHaveLength(0);
  expect(eco.money).toBe(10);
  expect(eco.spend(25, 'pokuta', true)).toBe(true);
  eco.earn(5, 'odměna');
  expect(eco.money).toBe(-10);
  expect(eco.log.map(x => x.amount)).toEqual([5, -25]);
});

describe('Peníze', () => {
  it.each([-10, NaN, Infinity, -Infinity])('částka %s se odmítne i při vynucené platbě', (n) => {
    const notify = vi.fn(), changed = vi.fn();
    const e = new Economy({ notify }, new GameTime());
    e.onChange.push(changed);
    const balance = e.money;
    expect(e.spend(n, 'test')).toBe(false);
    expect(e.spend(n, 'test', true)).toBe(false);
    e.earn(n, 'test');
    expect(e.money).toBe(balance);
    expect(e.log).toHaveLength(0);
    expect(changed).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('částka nečíselného typu neovlivní peněženku, deník ani odměnové posluchače', () => {
    const notify = vi.fn(), changed = vi.fn();
    const e = new Economy({ notify }, new GameTime());
    e.onChange.push(changed);
    const balance = e.money, amount = '200' as unknown as number;
    expect(e.spend(amount, 'test')).toBe(false);
    expect(e.spend(amount, 'test', true)).toBe(false);
    expect(e.balanceAfterEarn(amount)).toBeNull();
    e.earn(amount, 'test');
    expect(e.money).toBe(balance);
    expect(e.log).toHaveLength(0);
    expect(changed).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('transakce nepřeteče a nezaokrouhlí odečtení na nulu', () => {
    expect(balanceAfter(Number.MAX_VALUE, Number.MAX_VALUE, 'earn')).toBeNull();
    expect(balanceAfter(-Number.MAX_VALUE, Number.MAX_VALUE, 'fine')).toBeNull();
    expect(balanceAfter(Number.MAX_VALUE, 1, 'spend')).toBeNull();
  });

  it('nákup nespadne do dluhu, pokuta ano a výplata postupně dluh splatí', () => {
    expect(balanceAfter(99, 100, 'spend')).toBeNull();
    expect(balanceAfter(100, 100, 'spend')).toBe(0);
    expect(balanceAfter(99, 100, 'fine')).toBe(-1);
    expect(balanceAfter(-1, 0.5, 'earn')).toBe(-0.5);
  });
});

it('24 h → 30 min: krátká jízdenka neruší lanovku a může ji přežít', () => {
  const { time, eco } = setup();
  eco.buyTicket('24h');
  time.advance(86400 - 60);
  eco.buyTicket('30');
  expect(eco.hasValidTicket('funicular')).toBe(true);
  time.advance(60);
  expect(eco.hasValidTicket('funicular')).toBe(false);
  expect(eco.ticketMinutes).toBe(29);
});

it('30 min → 24 h: zbývající minuty neprodlouží denní jízdenku', () => {
  const { time, eco } = setup();
  eco.buyTicket('30');
  time.advance(60);
  eco.buyTicket('24h');
  time.advance(86400 - 1);
  expect(eco.hasValidTicket('funicular')).toBe(true);
  time.advance(1);
  expect(eco.hasValidTicket('funicular')).toBe(false);
  expect(eco.hasValidTicket()).toBe(false);
});
