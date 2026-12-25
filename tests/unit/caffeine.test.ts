import { expect, it } from 'vitest';
import {
  CAFFEINE_HALF_LIFE_SECONDS, CAFFEINE_ONSET_SECONDS, CAFFEINE_PEAK_SECONDS,
  CAFFEINE_PROFILE_VERSION, CAFFEINE_SLEEP_DELAY_SECONDS,
  caffeineAlertness, caffeineSleepDelaySeconds, compactCaffeine, drinkCaffeine, readCaffeine,
} from '../../src/player/caffeine';
import { afterPurchase, resumeEnergy } from '../../src/player/energy';
import { advanceAlcohol, drinkAlcohol, readAlcohol } from '../../src/player/alcohol';
import { SAVE_VERSION, sanitizeSave } from '../../src/save/Save';

const minute = 60;
const hour = 3600;
const at = 1_800_000_000;

it('profil kávy používá skutečný nástup, vrchol a poločas, bez obnovení energie', () => {
  const coffee = drinkCaffeine(readCaffeine(), at, 'item.espresso');
  expect(CAFFEINE_PROFILE_VERSION).toBe(1);
  expect(CAFFEINE_ONSET_SECONDS).toBe(15 * minute);
  expect(CAFFEINE_PEAK_SECONDS).toBe(45 * minute);
  expect(CAFFEINE_HALF_LIFE_SECONDS).toBe(4 * hour);
  expect(caffeineAlertness(coffee, at + 14 * minute)).toBe(0);
  expect(caffeineAlertness(coffee, at + 30 * minute)).toBe(0.5);
  expect(caffeineAlertness(coffee, at + 45 * minute)).toBe(1);
  expect(caffeineAlertness(coffee, at + 45 * minute + 4 * hour)).toBe(0.5);
  expect(caffeineAlertness(coffee, at + 45 * minute + 28 * hour)).toBe(0);
  expect(afterPurchase(25, 'item.espresso', true)).toBe(25);
  expect(afterPurchase(25, 'item.espresso', false)).toBe(26);
});

it('opakované kávy se skládají a záznamy po odeznění modelu bezpečně vyřadí', () => {
  const two = drinkCaffeine(drinkCaffeine(readCaffeine(), at, 'item.espresso'), at, 'item.cappuccino');
  expect(caffeineAlertness(two, at + 45 * minute)).toBe(1);
  expect(caffeineAlertness(two, at + 45 * minute + 8 * hour)).toBe(0.5);
  expect(compactCaffeine(two, at + 45 * minute + 28 * hour).events).toEqual([]);
  expect(caffeineAlertness(readCaffeine(), at + 45 * minute)).toBe(0);
});

it('kofein může přidat nejvýše průměrných devět minut k usnutí, nikoli doplnit spánek', () => {
  const coffee = drinkCaffeine(readCaffeine(), at, 'item.espresso');
  expect(CAFFEINE_SLEEP_DELAY_SECONDS).toBe(9 * minute);
  expect(caffeineSleepDelaySeconds(readCaffeine(), at + 45 * minute)).toBe(0);
  expect(caffeineSleepDelaySeconds(coffee, at + 45 * minute)).toBe(9 * minute);
  expect(caffeineSleepDelaySeconds(coffee, at + 45 * minute + 4 * hour)).toBe(4.5 * minute);
  const sleepDeadline = (at + 45 * minute + 9 * minute) * 1000;
  const delayedSleep = { level: 50, at: sleepDeadline, rest: 'sleep' as const };
  expect(resumeEnergy(delayedSleep, (at + 45 * minute + 8 * minute) * 1000).level).toBe(50);
  expect(resumeEnergy(delayedSleep, (at + 45 * minute + 20 * minute) * 1000).level).toBeCloseTo(50 + 11 * 12.5 / 60);
});

it('souběh zachová oddělené křivky alkoholu a kofeinu, aniž by káva doplnila energii', () => {
  const beer = drinkAlcohol(readAlcohol(), 'item.beer', 'man', at * 1000);
  const withCoffee = drinkCaffeine(readCaffeine(), at, 'item.espresso');
  const afterFourHours = (at + 4 * hour) * 1000;
  expect(caffeineAlertness(withCoffee, at + 45 * minute + 4 * hour)).toBe(0.5);
  expect(advanceAlcohol(beer, afterFourHours).level).toBe(0);
  expect(afterPurchase(25, 'item.espresso', true)).toBe(25);
});

it('validuje uložené události a starý save bez kofeinu zůstane bez účinku', () => {
  expect(readCaffeine({ profile: 99, events: [{ at, caffeineMg: 70 }] })).toEqual({ profile: 1, events: [] });
  expect(readCaffeine({ profile: 1, events: [
    { at, caffeineMg: 70 }, { at: -1, caffeineMg: 70 }, { at, caffeineMg: Infinity }, null,
  ] })).toEqual({ profile: 1, events: [{ at, caffeineMg: 70 }] });
  const save = sanitizeSave({ v: SAVE_VERSION }, { pos: [0, 0], heading: 0, money: 0 });
  expect(readCaffeine(save?.caffeine)).toEqual(readCaffeine());
});

it('skutečně kávové položky mají profil a nealkoholický nápoj nikoli', () => {
  expect(drinkCaffeine(readCaffeine(), at, 'item.water').events).toEqual([]);
  expect(drinkCaffeine(readCaffeine(), at, 'item.coffee').events[0]).toEqual({ at, caffeineMg: 96 });
});
