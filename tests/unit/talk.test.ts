import { expect, it } from 'vitest';
import { dialogue } from '../../src/city/talkLogic';
import { cs, en } from '../../src/i18n/dict';

it('vybírá pozdrav podle hodiny, při sněžení nepoužívá déšť', () => {
  expect([4, 5, 10, 18].map(h => dialogue(1, h, 'park', 0, 0).hello))
    .toEqual(['talk.night', 'talk.morning', 'talk.day', 'talk.evening']);
  expect(dialogue(1, 12, 'park', 1, 1).reply).toBe('talk.snow0');
  expect(dialogue(1, 12, 'park', 1, 0).reply).toBe('talk.rain0');
  expect(dialogue(1, 12, 'park', 0, 0).reply).toBe('talk.park0');
});

it('nabízí přes dvacet různých replik v obou slovnících', () => {
  const keys = new Set();
  for (const place of ['street', 'square', 'park'] as const) for (const hour of [8, 12, 21])
    for (const [rain, snow] of [[0, 0], [1, 0], [0, 1]]) for (let seed = 0; seed < 9; seed++) {
      const { reply } = dialogue(seed, hour, place, rain, snow);
      expect(cs[reply]).toBeTruthy(); expect(en[reply]).toBeTruthy(); keys.add(reply);
    }
  expect(keys.size).toBe(21);
});
