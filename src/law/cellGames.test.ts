import { describe, expect, it } from 'vitest';
import {
  cleaningResult, diceResult, guessWall, rollDice, standDice, startCleaning, startDice, startWall, stepCleaning,
  tapCode, TAP_ALPHABET, WALL_MESSAGES, wallChoices, wallDone, wipe,
} from './cellGames';

const rolls = (...n: number[]) => () => (n.shift()! - 0.5) / 6;

describe('kostky do 21', () => {
  it('vyhraje bližší součet, přetažení prohrává hned', () => {
    const start = startDice(rolls(6, 6));
    expect(start.player).toBe(12);
    const twenty = rollDice(rollDice(start, rolls(6)), rolls(2));
    expect(twenty.player).toBe(20);
    expect(diceResult(standDice(twenty, rolls(6, 6, 6)))).toBe('won');
    expect(diceResult(standDice(twenty, rolls(6, 6, 4, 5)))).toBe('lost');
    expect(diceResult(standDice(twenty, rolls(6, 6, 4, 4)))).toBe('draw');
    expect(diceResult(standDice(twenty, rolls(6, 6, 4, 6)))).toBe('won');
    expect(diceResult(rollDice(twenty, rolls(5)))).toBe('lost');
  });
});

describe('ťukání na zeď', () => {
  it('používá tabulku 5 × 5 bez K', () => {
    expect(TAP_ALPHABET).toHaveLength(25);
    expect(tapCode('A')).toEqual([1, 1]);
    expect(tapCode('K')).toEqual(tapCode('C'));
    expect(tapCode('Z')).toEqual([5, 5]);
  });
  it('každý vzkaz jde rozluštit a chyba písmeno nepřeskočí', () => {
    for (const message of [...WALL_MESSAGES.cs, ...WALL_MESSAGES.en]) {
      let game = startWall([message], () => 0);
      while (!wallDone(game)) {
        const letter = message[game.index], choices = wallChoices(game);
        expect(choices).toContain(letter);
        expect(new Set(choices).size).toBe(4);
        const wrong = guessWall(game, choices.find(c => c !== letter)!);
        expect(wrong).toMatchObject({ index: game.index, mistakes: game.mistakes + 1 });
        game = guessWall(game, letter);
      }
      expect(game.mistakes).toBe(0);
    }
  });
});

describe('úklid na čas', () => {
  it('skončí po posledním místě nebo vypršením času', () => {
    let state = startCleaning(2);
    expect(cleaningResult(stepCleaning(state, 60))).toBe('late');
    state = wipe(wipe(stepCleaning(state, 10), 1), 1);
    expect(cleaningResult(state)).toBe('running');
    expect(cleaningResult(wipe(state, 0))).toBe('done');
  });
});
