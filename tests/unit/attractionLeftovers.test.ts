import { expect, it, vi } from 'vitest';
import { Fountain } from '../../src/attractions/Fountain';
import { TrojaSlalom } from '../../src/attractions/TrojaSlalom';
import { Zoo } from '../../src/attractions/Zoo';

it('rekord raftu i kajaku přežije uložení, staré uložení jen s kajakem se načte', () => {
  const slalom = (best: number | null, raftBest: number | null) => Object.assign(Object.create(TrojaSlalom.prototype), { best, raftBest }) as TrojaSlalom;
  const from = slalom(80, 120), to = slalom(null, null);
  to.load(from.serialize(), from.serializeRaft());
  expect([to.serialize(), to.serializeRaft()]).toEqual([80, 120]);
  const old = slalom(null, null);
  old.load(90, undefined);
  expect([old.serialize(), old.serializeRaft()]).toEqual([90, null]);
});

it('hudba fontány po vstupu do budovy ztichne', () => {
  const setVolume = vi.fn();
  Fountain.prototype.muffle.call({ synth: { setVolume } } as unknown as Fountain);
  expect(setVolume).toHaveBeenCalledWith(0);
});

it('vstupenku do zoo z dialogu otevřeného přes zavíračku nelze koupit', () => {
  let open = true;
  const buyTicket = vi.fn(() => true), dialog = vi.fn();
  const zoo = Object.assign(Object.create(Zoo.prototype), {
    isOpen: () => open,
    a: { day: { y: 2026, m: 7, d: 15 }, hasTicket: () => false, buyTicket, ctx: { hud: { dialog, notify: vi.fn() }, input: { bindings: {} } } },
  }) as { cashDesk(): void };
  zoo.cashDesk();
  const [buy] = dialog.mock.calls[0][2];
  open = false;
  buy.action();
  expect(buyTicket).not.toHaveBeenCalled();
  expect(dialog.mock.calls[1][2]).toEqual([]);
});
