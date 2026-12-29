import { expect, it, vi } from 'vitest';
import { Zoo } from '../../src/attractions/Zoo';

it('druhé potvrzení pokladny zoo už vstupenku znovu nekoupí', () => {
  let owned = false;
  const buyTicket = vi.fn(() => { owned = true; return true; });
  const dialog = vi.fn();
  const zoo = Object.assign(Object.create(Zoo.prototype), {
    isOpen: () => true,
    a: {
      day: { y: 2026, m: 7, d: 15 },
      hasTicket: () => owned,
      buyTicket,
      ctx: { hud: { dialog, notify: vi.fn() }, input: { bindings: {} } },
    },
  }) as { cashDesk(): void };
  zoo.cashDesk();
  const [buy] = dialog.mock.calls[0][2];
  buy.action();
  buy.action();
  expect(buyTicket).toHaveBeenCalledTimes(1);
});
