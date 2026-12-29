import { expect, it, vi } from 'vitest';
import { Phone } from '../../src/ui/Phone';

it('každá jízdenka má celý řádek jako popisek jediného nákupního tlačítka', () => {
  const render = vi.fn();
  const buyTicket = vi.fn();
  const phone = Object.assign(Object.create(Phone.prototype), {
    ctx: { economy: { ticketLabel: () => '', hasValidTicket: () => buyTicket.mock.calls.length > 0, buyTicket } }, render, extraApps: [{ id: 'trip' }], view: { a: 'tickets' },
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
