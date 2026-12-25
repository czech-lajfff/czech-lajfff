import { expect, it } from 'vitest';
import { canRefreshView, dialogChoice } from '../../src/ui/viewLogic';

it('přepnutí jazyka smí překreslit přehled telefonu, ne zopakovat nákup nebo jízdu', () => {
  for (const view of ['tickets', 'wallet', 'taxi', 'photos']) expect(canRefreshView(view)).toBe(true);
  for (const action of ['buy', 'ride', 'save', 'sound']) expect(canRefreshView(action)).toBe(false);
});

it('čísla v dialogu vybírají jen existující akce, nikoli tlačítko zavření', () => {
  expect(dialogChoice('Digit1', 2)).toBe(0);
  expect(dialogChoice('Digit9', 10)).toBe(8);
  expect(dialogChoice('Digit2', 2)).toBeNull();
  expect(dialogChoice('Digit1', 1)).toBeNull();
  for (const key of ['Digit0', 'Digit10', 'KeyA']) expect(dialogChoice(key, 11)).toBeNull();
});
