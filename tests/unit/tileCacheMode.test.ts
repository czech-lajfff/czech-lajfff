import { expect, it } from 'vitest';
import { tileCacheMode } from '../../src/data/dataPath';

const hash = 'a0'.repeat(32);

it('pomocné čtení dlaždic může znovu použít data téže verze i pod podcestou', () => {
  expect(tileCacheMode(`https://example.org/praha/data/${hash}/`)).toBe('force-cache');
  expect(tileCacheMode(`./data/${hash}/`)).toBe('force-cache');
});

it('bez otisku musí být možné ověřit starou dlaždici po novém vydání', () => {
  expect(tileCacheMode('https://example.org/praha/data/')).toBe('default');
  expect(tileCacheMode('./data/')).toBe('default');
  expect(tileCacheMode(`/data/${hash.slice(1)}/`)).toBe('default');
  expect(tileCacheMode(`/data/${hash}/test/`)).toBe('default');
});
