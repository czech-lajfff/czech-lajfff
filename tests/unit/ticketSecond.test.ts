import { expect, it, vi } from 'vitest';
import { Economy, TICKETS, type Ticket } from '../../src/activities/Economy';
import { GameTime, resumeUntil } from '../../src/core/GameTime';
import { sanitizeSave, SAVE_VERSION, type SaveDefaults } from '../../src/save/Save';
import { t } from '../../src/i18n';

const DEF: SaveDefaults = { pos: [0, 0], heading: 0, money: 1500 };

const setup = () => {
  const notify = vi.fn();
  const time = new GameTime(12 * 3600, () => Date.UTC(2026, 11, 10, 11));
  return { time, notify, eco: new Economy({ notify }, time) };
};

const refuseText = (left: number) =>
  left > 120 ? t('ticket.stillValidH', { h: Math.round(left / 60) }) : t('ticket.stillValidMin', { min: left });

it.each(TICKETS)('druhá stejná jízdenka $kind hned po nákupu nestrhne peníze a platnost nechá', ({ kind, minutes, price }) => {
  const { eco, notify } = setup();
  expect(eco.buyTicket(kind)).toBe(true);
  const money = eco.money, until = eco.tickets[0].until, left = eco.ticketMinutes;
  expect(left).toBe(minutes);
  expect(eco.buyTicket(kind)).toBe(false);
  expect(eco.money).toBe(money);
  expect(eco.tickets).toEqual([{ kind, until }]);
  expect(eco.ticketMinutes).toBe(left);
  expect(eco.log.filter((row) => row.amount === -price)).toHaveLength(1);
  expect(notify).toHaveBeenCalledWith(refuseText(left), 'bad');
});

it.each(TICKETS)('druhá stejná jízdenka $kind po 2 s i po 60 s se odmítne', ({ kind, minutes, price }) => {
  for (const wait of [2, 60]) {
    const { time, eco, notify } = setup();
    expect(eco.buyTicket(kind)).toBe(true);
    time.advance(wait);
    const money = eco.money, until = eco.tickets[0].until, left = eco.ticketMinutes;
    expect(eco.buyTicket(kind)).toBe(false);
    expect(eco.money).toBe(money);
    expect(eco.tickets).toEqual([{ kind, until }]);
    expect(eco.ticketMinutes).toBe(left);
    expect(eco.log.filter((row) => row.amount === -price)).toHaveLength(1);
    expect(notify).toHaveBeenCalledWith(refuseText(left), 'bad');
  }
});

it.each(TICKETS)('těsně pod mezí 10 % se $kind odmítne, těsně nad ní se koupí', ({ kind, minutes, price }) => {
  const threshold = minutes * 60 * 0.1;
  {
    const { time, eco } = setup();
    expect(eco.buyTicket(kind)).toBe(true);
    time.advance(threshold - 1);
    const money = eco.money;
    expect(eco.buyTicket(kind)).toBe(false);
    expect(eco.money).toBe(money);
  }
  {
    const { time, eco } = setup();
    expect(eco.buyTicket(kind)).toBe(true);
    time.advance(threshold + 1);
    const money = eco.money;
    expect(eco.buyTicket(kind)).toBe(true);
    expect(eco.money).toBe(money - price);
    expect(eco.ticketMinutes).toBe(minutes);
    expect(eco.tickets.at(-1)).toEqual({ kind, until: time.abs + minutes * 60 });
  }
});

it.each([119, 120, 121])('odmítnutí 24 h po %i minutách ukáže zbývající hodiny', (elapsedMin) => {
  const { time, eco, notify } = setup();
  expect(eco.buyTicket('24h')).toBe(true);
  time.advance(elapsedMin * 60);
  const left = eco.ticketMinutes;
  expect(left).toBe(1440 - elapsedMin);
  expect(left).toBeGreaterThan(120);
  expect(eco.buyTicket('24h')).toBe(false);
  expect(notify).toHaveBeenCalledWith(t('ticket.stillValidH', { h: Math.round(left / 60) }), 'bad');
  expect(Math.round(left / 60)).toBe(22);
});

it('kratší jízdenka se odmítne, dokud delší platí déle, a po jejím doběhu se koupí', () => {
  const { time, eco } = setup();
  expect(eco.buyTicket('24h')).toBe(true);
  const money = eco.money;
  expect(eco.buyTicket('30')).toBe(false);
  expect(eco.buyTicket('90')).toBe(false);
  expect(eco.money).toBe(money);
  time.advance(86400 - 20 * 60);
  expect(eco.ticketMinutes).toBe(20);
  expect(eco.buyTicket('30')).toBe(true);
  expect(eco.ticketMinutes).toBe(30);
});

it('delší jízdenka se koupí i při platné kratší a platnost se počítá od nového nákupu', () => {
  const { time, eco } = setup();
  expect(eco.buyTicket('30')).toBe(true);
  time.advance(10 * 60);
  expect(eco.buyTicket('90')).toBe(true);
  expect(eco.ticketMinutes).toBe(90);
  expect(eco.buyTicket('24h')).toBe(true);
  expect(eco.ticketMinutes).toBe(1440);
  expect(eco.hasValidTicket('funicular')).toBe(true);
});

it.each(['30', '90'] as const)('24hodinová jízdenka na lanovku jde koupit i při platné %s', (kind) => {
  const { eco } = setup();
  expect(eco.buyTicket(kind)).toBe(true);
  expect(eco.hasValidTicket('funicular')).toBe(false);
  const money = eco.money;
  expect(eco.buyTicket('24h')).toBe(true);
  expect(eco.money).toBe(money - 140);
  expect(eco.hasValidTicket('funicular')).toBe(true);
  expect(eco.ticketMinutes).toBe(1440);
});

it.each(TICKETS)('uložená jízdenka $kind po načtení dál brání stejnému nákupu, dokud by platnost téměř neprodloužil', ({ kind, minutes }) => {
  const { time, eco } = setup();
  expect(eco.buyTicket(kind)).toBe(true);
  const savedTickets = eco.tickets.map((tk) => ({ ...tk }));
  const savedTime = { day: time.day, seconds: time.seconds };
  const save = sanitizeSave({
    v: SAVE_VERSION, pos: [0, 0], heading: 0, money: eco.money, tickets: savedTickets, time: savedTime,
  }, DEF)!;
  expect(save.tickets).toEqual(savedTickets);

  const loaded = new Economy({ notify: vi.fn() }, time);
  loaded.money = save.money;
  loaded.tickets = save.tickets.map((tk) => ({ ...tk, until: resumeUntil(tk.until, save.time, time.abs) }));
  expect(loaded.hasValidTicket()).toBe(true);
  expect(loaded.ticketMinutes).toBe(minutes);
  const money = loaded.money;
  expect(loaded.buyTicket(kind)).toBe(false);
  expect(loaded.money).toBe(money);
  expect(loaded.ticketMinutes).toBe(minutes);

  time.advance(2);
  expect(loaded.buyTicket(kind)).toBe(false);
  expect(loaded.money).toBe(money);

  time.advance(minutes * 60 * 0.1);
  expect(loaded.buyTicket(kind)).toBe(true);
  expect(loaded.ticketMinutes).toBe(minutes);
});

it('nabídka telefonu nemá 72hodinovou jízdenku, neznámý druh nic nestrhne', () => {
  const { eco } = setup();
  expect(TICKETS.map((tk) => tk.kind)).toEqual(['30', '90', '24h']);
  const money = eco.money;
  expect(eco.buyTicket('72h' as Ticket['kind'])).toBe(false);
  expect(eco.money).toBe(money);
  expect(eco.tickets).toEqual([]);
});
