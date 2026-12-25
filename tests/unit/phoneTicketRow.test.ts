import { expect, it, vi } from 'vitest';
import { Phone } from '../../src/ui/Phone';

it('každá jízdenka má celý řádek jako popisek jediného nákupního tlačítka', () => {
  const render = vi.fn();
  const buyTicket = vi.fn();
  const phone = Object.assign(Object.create(Phone.prototype), {
    ctx: { economy: { ticketLabel: () => '', buyTicket } }, render, view: { a: 'tickets' },
  });
  phone.act('tickets');
  const html = render.mock.calls[0][1] as string;
  const rows = [...html.matchAll(/<label class="row"><span>[^<]+<\/span><button data-a="buy" data-v="([^"]+)">[^<]+<\/button><\/label>/g)];
  expect(rows.map(r => r[1])).toEqual(['30', '90', '24h']);
  expect(html.match(/data-a="buy"/g)).toHaveLength(3);
  phone.act('buy', rows[2][1]);
  expect(buyTicket).toHaveBeenCalledOnce();
  expect(buyTicket).toHaveBeenCalledWith('24h');
});
