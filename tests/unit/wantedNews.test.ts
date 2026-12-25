import { expect, it } from 'vitest';
import { wantedNews } from '../../src/ui/hudGlance';

it('pátrání hlásí začátek, změnu stupně a změnu dohledu, beze změny a po konci nic', () => {
  expect(wantedNews(null, { level: 1, watched: true })).toBe('level');
  expect(wantedNews({ level: 1, watched: true }, { level: 3, watched: false })).toBe('level');
  expect(wantedNews({ level: 3, watched: true }, { level: 3, watched: false })).toBe('status');
  // pohled, který se vrátil dřív, než se ohlásil, oznámení nepotřebuje
  expect(wantedNews({ level: 3, watched: true }, { level: 3, watched: true })).toBeNull();
  expect(wantedNews({ level: 1, watched: false }, { level: 0, watched: false })).toBeNull();
});
