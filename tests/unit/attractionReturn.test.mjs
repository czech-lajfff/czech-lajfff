import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Attractions } from '../../src/attractions/Attractions';
import { GameTime } from '../../src/core/GameTime';

describe('návrat ze vstupu atrakce', () => {
  it.each([
    ['anezsky', 'anezsky'],
    ['maze', 'maze'],
    ['southTower', 'vit-tower'],
  ])('%s zachová místo stisku E i při pozdějším potvrzení', async (venue, interior) => {
    const time = new GameTime(13 * 3600);
    time.setDate(2026, 6, 16);
    const player = { pos: new Vector3(9, 4.2, 20), heading: 0.7 };
    const dialog = vi.fn(), enter = vi.fn();
    const a = Object.create(Attractions.prototype);
    a.ctx = { canTravel: true, player, time, hud: { dialog, notify: vi.fn() },
      economy: { spend: vi.fn(() => true), canSpend: vi.fn(() => true) }, audio: { coin: vi.fn() } };
    a.deps = { interiors: { enter }, places: { showViewpoint: vi.fn() } };
    a.tickets = new Map();
    a.prepareInterior = vi.fn(async () => true);
    a.buyTicket = vi.fn(() => true);
    a.openDoor({ venue, interior, lat: 0, lon: 0, x: 10, z: 20 });
    expect(dialog).toHaveBeenCalledOnce();
    const options = dialog.mock.calls[0][2];
    expect(options).toHaveLength(1);
    player.pos.set(9.5, 8, 20.25);
    player.heading = 1.4;
    await options[0].action();
    expect(enter).toHaveBeenCalledOnce();
    expect(enter).toHaveBeenCalledWith(interior, expect.any(String), 10, 20, 1, undefined,
      expect.objectContaining({ visit: expect.objectContaining({ from: { x: 9, z: 20, heightHint: 4.2, heading: 0.7 + Math.PI } }) }));
    // vstupné se strhne až po úspěšném vstupu
    expect(a.buyTicket).not.toHaveBeenCalled();
    const { afterEnter } = enter.mock.calls[0][6];
    afterEnter?.();
    expect(a.buyTicket).toHaveBeenCalledTimes(afterEnter ? 1 : 0);
    const visit = enter.mock.calls[0][6].visit;
    if (venue === 'anezsky') {
      expect(visit.hours.read().open).toBe(true);
      time.seconds = 18 * 3600;
      expect(visit.hours.read().open).toBe(false);
      expect(visit.hours.read().now).toBe(visit.hours.closesAt);
    } else expect(visit.hours).toBeUndefined();
  });

  it('bez peněz se do interiéru nevstoupí a nic se nekoupí', async () => {
    const time = new GameTime(13 * 3600);
    time.setDate(2026, 6, 16);
    const dialog = vi.fn(), enter = vi.fn(), notify = vi.fn();
    const a = Object.create(Attractions.prototype);
    a.ctx = { canTravel: true, player: { pos: new Vector3(9, 4.2, 20), heading: 0.7 }, time, hud: { dialog, notify },
      economy: { canSpend: () => false }, audio: { coin: vi.fn() } };
    a.deps = { interiors: { enter }, places: { showViewpoint: vi.fn() } };
    a.tickets = new Map();
    a.prepareInterior = vi.fn(async () => true);
    a.buyTicket = vi.fn(() => false);
    a.openDoor({ venue: 'anezsky', interior: 'anezsky', lat: 0, lon: 0, x: 10, z: 20 });
    await dialog.mock.calls[0][2][0].action();
    expect(enter).not.toHaveBeenCalled();
    expect(a.buyTicket).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledOnce();
  });
});
