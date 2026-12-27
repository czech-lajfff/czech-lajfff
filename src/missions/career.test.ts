import { expect, it } from 'vitest';
import { recordRating, type RatingBook } from './rating';
import { ambulanceCallTier, careerRank, courierVehicle, policeSearchUnlocked } from './career';
import { sanitizeJobs } from '../save/jobs';

it('povýšení z posledních pěti směn je trvalé a nepřenosné mezi profesemi', () => {
  const b: RatingBook = {};
  const finish = (stars: number) => recordRating(b, 'courier', { stars, pay: 10, tip: 2 });
  for (let i = 0; i < 4; i++) finish(5);
  expect(careerRank(b.courier)).toBe(1);
  finish(5);
  expect(careerRank(b.courier)).toBe(2);
  for (let i = 0; i < 10; i++) finish(3);
  expect(courierVehicle('van', b.courier)).toBe(false);
  for (let i = 0; i < 5; i++) finish(4);
  finish(1);
  expect(courierVehicle('van', sanitizeJobs({ ratings: b }).ratings.courier)).toBe(true);
  expect(careerRank(b.taxi)).toBe(1);
  expect(b.courier?.career).toMatchObject({ bestPay: 12, bestStars: 5, recent: [4,4,4,4,1] });
});

it('nákladní elektrokolo je způsobilé pro stejnou kurýrní směnu jako běžné e-kolo', () => {
  expect(courierVehicle('cargoBike')).toBe(true);
});

it('starší součet stačí na II, ale nedokládá posledních pět známek ani rekord', () => {
  const b = sanitizeJobs({ ratings: { taxi: { completed: 20, stars: 100 } } }).ratings;
  expect(careerRank(b.taxi)).toBe(2);
  expect(b.taxi?.career).toBeUndefined();
  for (let i = 0; i < 4; i++) recordRating(b, 'taxi', { stars: 5, pay: 10, tip: 2 });
  expect(careerRank(b.taxi)).toBe(2);
  recordRating(b, 'taxi', { stars: 1, pay: 0, tip: 0 });
  expect(careerRank(b.taxi)).toBe(3);
});

it('záchranářská náročnost a policejní pátrání odemykají podle vlastní služby', () => {
  expect(ambulanceCallTier(1)).toBe(1);
  expect(ambulanceCallTier(2)).toBe(2);
  expect(ambulanceCallTier(3)).toBe(3);
  expect(policeSearchUnlocked(1)).toBe(false);
  expect(policeSearchUnlocked(2)).toBe(true);
  const b: RatingBook = {};
  for (let i = 0; i < 5; i++) recordRating(b, 'ambulance', { stars: 4, pay: 0, tip: 0 });
  expect(careerRank(b.ambulance)).toBe(2);
  expect(careerRank(b.police)).toBe(1);
  for (let i = 0; i < 10; i++) recordRating(b, 'ambulance', { stars: 4, pay: 0, tip: 0 });
  expect(careerRank(b.ambulance)).toBe(3);
});

it('odvolané pronásledování se nezapočítá do pětice pro povýšení', () => {
  const b: RatingBook = {};
  for (let i = 0; i < 15; i++) recordRating(b, 'police', { stars: i < 11 ? 2 : 4, pay: 0, tip: 0 });
  recordRating(b, 'police', { stars: 4, pay: 108, tip: 0, cancelled: true });
  expect(b.police).toMatchObject({ completed: 15, cancelled: 1, pay: 108, career: { recent: [2,4,4,4,4] } });
  expect(careerRank(b.police)).toBe(2);
});
