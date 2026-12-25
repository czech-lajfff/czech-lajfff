import { expect, it } from 'vitest';
import { GameTime } from '../../src/core/GameTime';
import { loretaGain, loretaPlays } from '../../src/audio/loreta';

it('automat Lorety zahraje jednou za hodinu pouze v otevírací době', () => {
  const time = new GameTime(8 * 3600 - 1), hours: number[] = [];
  time.onHour.push(h => { if (loretaPlays(h)) hours.push(h); });
  for (let i = 0; i < 12; i++) { time.advance(1); time.advance(3599); }
  expect(hours).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
});

it('útlum zvonů končí na hranici doslechu', () => {
  expect([0, 90, 180, 400].map(loretaGain)).toEqual([1, 0.25, 0, 0]);
});
