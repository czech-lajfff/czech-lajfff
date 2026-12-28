import { describe, expect, it, vi } from 'vitest';
import { DroneMode } from '../../src/drone/DroneMode';
import { DRONE_PRICES, DRONE_RENT_SECONDS, readGarage } from '../../src/drone/garage';

type Choice = { action: () => void };

/** Nabídka dronu bez světa: vzlet nahrazuje `takesOff`, peněženka jen počítá. */
function offer(takesOff: boolean, money = 100000) {
  const spend = vi.fn(() => true), save = vi.fn();
  let choices: Choice[] = [];
  const g = {
    gameMode: 'real-life', time: { abs: 1000 }, save,
    economy: { isSandbox: false, canSpend: (n: number) => n <= money, spend },
    hud: { notify: vi.fn(), dialog: (_title: string, _body: string, c: Choice[]) => { choices = c; } },
  };
  const garage = readGarage({ packs: [0.2, 0.3, 0.4] }, 1000);
  const launch = vi.fn(() => takesOff);
  const mode = Object.assign(Object.create(DroneMode.prototype), { g, garage, launch }) as { offerDrone(): void };
  mode.offerDrone();
  return { rent: () => choices[0].action(), buy: () => choices[1].action(), garage, spend, save, launch };
}

describe('platba za dron', () => {
  it('bez vzletu se nestrhne nic a sklad zůstane', () => {
    const o = offer(false);
    o.rent();
    o.buy();
    expect(o.launch).toHaveBeenCalledTimes(2);
    expect(o.spend).not.toHaveBeenCalled();
    expect(o.save).not.toHaveBeenCalled();
    expect(o.garage).toMatchObject({ owned: false, rentUntil: 0, packs: [0.2, 0.3, 0.4] });
  });
  it('po vzletu se zaplatí nájem i koupě', () => {
    const rented = offer(true);
    rented.rent();
    expect(rented.spend).toHaveBeenCalledWith(DRONE_PRICES.rent, expect.any(String));
    expect(rented.garage).toMatchObject({ owned: false, rentUntil: 1000 + DRONE_RENT_SECONDS, packs: [1, 1, 1] });
    expect(rented.save).toHaveBeenCalled();
    const bought = offer(true);
    bought.buy();
    expect(bought.spend).toHaveBeenCalledWith(DRONE_PRICES.buy, expect.any(String));
    expect(bought.garage.owned).toBe(true);
  });
  it('bez peněz dron ani nezkusí vzlétnout', () => {
    const o = offer(true, 100);
    o.rent();
    expect(o.launch).not.toHaveBeenCalled();
    expect(o.spend).not.toHaveBeenCalled();
  });
});
