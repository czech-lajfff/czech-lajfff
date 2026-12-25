import { expect, it } from 'vitest';
import { phoneCareer } from './phoneCareer';
import { recordRating, type RatingBook } from '../missions/rating';

it('odděluje starší průměr od nových rekordů a nerozdává výplaty při čtení', () => {
  const b: RatingBook = { taxi: { completed: 5, pay: 500, tips: 0, stars: 20 } };
  const app = phoneCareer(() => b);
  expect(app.open()?.[1]).toContain('Stupeň II');
  expect(app.open()?.[1]).toContain('Rekord zatím nezaznamenán');
  recordRating(b, 'fire', { stars: 5, pay: 100, tip: 0 });
  expect(app.open()?.[1]).toContain('Hasiči');
  expect(b.fire?.completed).toBe(1);
  recordRating(b, 'waste', { stars: 4, pay: 70, tip: 0 });
  expect(app.open()?.[1]).toContain('Svoz odpadu');
  expect(app.open()?.[1]).toContain('data-career="waste"');
});

it('zobrazuje skutečné funkční stupně ZZS a zákonné hodnostní označení policie', () => {
  const b: RatingBook = {};
  for (let i = 0; i < 5; i++) recordRating(b, 'ambulance', { stars: 4, pay: 0, tip: 0 });
  for (let i = 0; i < 15; i++) recordRating(b, 'police', { stars: 4, pay: 0, tip: 0 });
  const html = phoneCareer(() => b).open()?.[1] ?? '';
  expect(html).toContain('Zdravotnický záchranář');
  expect(html).toContain('Stupeň II · Zdravotnický záchranář');
  expect(html).toContain('Podpraporčík');
  expect(html).toContain('pátrání po osobě podle popisu');
});
