import { expect, it } from 'vitest';
import { LANDMARKS, isGameplayTarget } from '../../src/data/landmarks';
import { sanitizeSave } from '../../src/save/Save';
import { photoPassDone, photoPassLandmarks } from '../../src/ui/phonePhotos';

it('fotopas vede jen hratelné cíle a vynechá památky mimo hru', () => {
  const targets = photoPassLandmarks();
  expect(targets.length).toBe(LANDMARKS.filter(isGameplayTarget).length);
  expect(targets.length).toBeLessThan(LANDMARKS.length);
  expect(targets.every(isGameplayTarget)).toBe(true);
  expect(targets.some((landmark) => landmark.id === 'stary-zidovsky-hrbitov')).toBe(false);
});

it('starý save s vyfocenou památkou mimo hratelné cíle nezvýší počet fotopasu', () => {
  const targets = photoPassLandmarks();
  const [first, second] = targets;
  const oldSave = sanitizeSave({
    v: 8,
    pos: [0, 0],
    heading: 0,
    money: 500,
    photos: ['stary-zidovsky-hrbitov', 'zrusena-pamatka', first.id],
  }, { pos: [0, 0], heading: 0, money: 0 });
  expect(oldSave).not.toBeNull();
  expect(oldSave!.photos).toContain('stary-zidovsky-hrbitov');
  const taken = new Set(oldSave!.photos);
  expect(photoPassDone(targets, taken)).toBe(1);
  taken.add(second.id);
  expect(photoPassDone(targets, taken)).toBe(2);
});
