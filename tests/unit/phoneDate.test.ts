import { expect, it } from 'vitest';
import { Phone } from '../../src/ui/Phone';

it('otevřený telefon po půlnoci ukáže nové datum i čas', () => {
  const clock = { textContent: '23:59' }, date = { textContent: 'čtvrtek 31. prosince · Praha' };
  const phone = Object.assign(Object.create(Phone.prototype), {
    ctx: { hud: { dateText: 'pátek 1. ledna · Praha' } },
    el: { querySelectorAll: (q: string) => q === '.phone-date' ? [date] : [clock] },
  });
  Object.defineProperty(phone, 'open', { value: true });
  phone.setTime('00:00');
  expect(clock.textContent).toBe('00:00');
  expect(date.textContent).toBe('pátek 1. ledna · Praha');
});
