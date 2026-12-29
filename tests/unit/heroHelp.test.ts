import { expect, it } from 'vitest';
import { HERO_HELP_MS, HeroHelp } from '../../src/ui/heroHelp';

it('návod zmizí po skoku a klepnutí ho vrátí', () => {
  const help = new HeroHelp();
  expect(help.update(0, 0, false)).toBe(true);
  expect(help.update(100, 40, false)).toBe(true);
  expect(help.update(200, 0, false)).toBe(false);
  help.reveal(300);
  expect(help.update(400, 0, false)).toBe(true);
});

it('bez skoku zmizí po 10 sekundách', () => {
  const help = new HeroHelp();
  expect(help.update(0, 0, false)).toBe(true);
  expect(help.update(HERO_HELP_MS - 1, 0, false)).toBe(true);
  expect(help.update(HERO_HELP_MS, 0, false)).toBe(false);
});
