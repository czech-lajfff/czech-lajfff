import { expect, it, vi } from 'vitest';
import { Phone } from '../../src/ui/Phone';

it('otevřený telefon po půlnoci ukáže nové datum i čas', () => {
  const clock = { textContent: '23:59' }, date = { textContent: 'čtvrtek 31. prosince · Praha' };
  const phone = Object.assign(Object.create(Phone.prototype), {
    ctx: { hud: { dateText: 'pátek 1. ledna · Praha' } },
    el: { querySelectorAll: (q: string) => q === '.phone-date' ? [date] : [clock] },
    view: { a: 'home' },
  });
  Object.defineProperty(phone, 'open', { value: true });
  phone.setTime('00:00');
  expect(clock.textContent).toBe('00:00');
  expect(date.textContent).toBe('pátek 1. ledna · Praha');
});

it('změna hodin překreslí jen aplikaci, která o to na dané obrazovce požádala', () => {
  const refreshApp = vi.fn(), refreshOnClock = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
  const phone = Object.assign(Object.create(Phone.prototype), {
    ctx: { hud: { dateText: '' } },
    el: { querySelectorAll: () => [] },
    open: true,
    view: { app: 'attractions' },
    extraApps: [{ id: 'attractions', refreshOnClock }],
    refreshApp,
  });
  phone.setTime('00:00');
  phone.setTime('00:01');
  expect(refreshApp.mock.calls).toEqual([['attractions']]);
});
