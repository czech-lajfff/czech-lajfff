import { expect, it } from 'vitest';
import { RIDE_CHOICES } from '../../src/modes/rideChoices';
import { cs, en } from '../../src/i18n/dict';
import { activeMode, selectedMode } from '../../src/core/gameMode';
import { activeSaveSlot, saveSlot } from '../../src/save/saveSlots';

it('nabídka nemá duplicity, má texty v obou jazycích a chybí v ní tramvaj, autobus, vlak i motorka', () => {
  expect(new Set(RIDE_CHOICES.map(c => c.id)).size).toBe(RIDE_CHOICES.length);
  for (const choice of RIDE_CHOICES) {
    expect(Boolean(choice.vehicle) !== Boolean(choice.board)).toBe(true);
    for (const key of [choice.name, `ride.help.${choice.controls}`, `ride.help.${choice.controls}.touch`] as (keyof typeof cs)[]) {
      expect(cs[key]).toBeTruthy();
      expect(en[key]).toBeTruthy();
    }
  }
  expect(RIDE_CHOICES.some(c => /tram|bus|train|moto(?!rboat)/i.test(c.id))).toBe(false);
});

it('zkušební vstup Jízdy vybere Jízdu a má vlastní slot', () => {
  expect(activeMode('?rideTrial=1')).toBe('ride');
  expect(selectedMode('?rideTrial=1')).toBe('ride');
  expect(activeSaveSlot('?rideTrial=1')).toEqual(saveSlot('ride'));
  expect(activeSaveSlot('?rideTrial=1').key).not.toBe(saveSlot('real-life').key);
});
