import { expect, it, vi } from 'vitest';
import { Phone } from '../../src/ui/Phone';

it('každá jízdenka má celý řádek jako popisek jediného nákupního tlačítka', () => {
  const render = vi.fn();
  const buyTicket = vi.fn(() => true);
  const phone = Object.assign(Object.create(Phone.prototype), {
    actions: {}, ctx: { input: { touchMode: false }, economy: { ticketLabel: () => '', hasValidTicket: () => buyTicket.mock.calls.length > 0, buyTicket } }, render, extraApps: [{ id: 'trip' }], view: { a: 'tickets' },
  });
  phone.act('tickets');
  const html = render.mock.calls[0][1] as string;
  const rows = [...html.matchAll(/<label class="row"><span>[^<]+<\/span><button data-a="buy" data-v="([^"]+)">[^<]+<\/button><\/label>/g)];
  expect(rows.map(r => r[1])).toEqual(['30', '90', '24h']);
  expect(html.match(/data-a="buy"/g)).toHaveLength(3);
  expect(html).not.toContain('data-a="trip"');
  phone.act('buy', rows[2][1]);
  expect(render.mock.calls[1][1]).toContain('data-a="trip"');
  expect(buyTicket).toHaveBeenCalledOnce();
  expect(buyTicket).toHaveBeenCalledWith('24h');
});

it('při kroku Výletu označí jen 24hodinovou jízdenku a po nákupu štítek hned skryje', () => {
  const render = vi.fn();
  const buyTicket = vi.fn(() => true);
  const returnToTrip = { focus: vi.fn() };
  const body = { scrollTop: 140 };
  const phone = Object.assign(Object.create(Phone.prototype), {
    actions: { tripTicket: () => true },
    ctx: { input: { touchMode: false }, economy: { ticketLabel: () => '', hasValidTicket: () => buyTicket.mock.calls.length > 0, buyTicket } },
    el: { querySelector: (selector: string) => selector === '.phone-body' ? body : returnToTrip },
    render, extraApps: [{ id: 'trip' }], view: { a: 'tickets' },
  });
  phone.act('tickets');
  const html = render.mock.calls[0][1] as string;
  expect(html.match(/class="trip-ticket"/g)).toHaveLength(1);
  expect(html).toMatch(/class="trip-ticket">[^<]+<\/small><\/span><button data-a="buy" data-v="24h"/);
  phone.act('buy', '24h');
  expect(render.mock.calls[1][1]).not.toContain('trip-ticket');
  expect(render.mock.calls[1][1]).toContain('data-a="trip"');
  expect(body.scrollTop).toBe(0);
  expect(returnToTrip.focus).toHaveBeenCalledWith({ preventScroll: true });
});

it('na telefonu na šířku po běžném nákupu vrátí platnost jízdenky do výřezu', () => {
  const validity = { focus: vi.fn() };
  const body = { scrollTop: 140 };
  const render = vi.fn();
  const phone = Object.assign(Object.create(Phone.prototype), {
    actions: {},
    ctx: {
      input: { touchMode: true },
      economy: { ticketLabel: () => 'Jízdenka 90 min', hasValidTicket: () => true, buyTicket: () => true },
    },
    el: { querySelector: (selector: string) => selector === '.phone-body' ? body : validity },
    render, extraApps: [], view: { a: 'tickets' },
  });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  try {
    phone.act('buy', '90');
    expect(render.mock.calls[0][1]).toContain('Jízdenka 90 min');
    expect(body.scrollTop).toBe(0);
    expect(validity.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(phone.ticketReceipt?.kind).toBe('90');
  } finally { vi.unstubAllGlobals(); }
});
