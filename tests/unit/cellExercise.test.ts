import { describe, expect, it } from 'vitest';
import { advanceCellExercise, beatTime, creditedExerciseSeconds, startCellExercise, tapCellExercise } from '../../src/law/cellExercise';
describe('rytmus cvičení v cele', () => {
  it('ocení přesný úder a nezapočítá jej opakovaně', () => {
    const hit = tapCellExercise(advanceCellExercise(startCellExercise(), beatTime(2)));
    expect(hit.hits).toBe(1); expect(creditedExerciseSeconds(startCellExercise(), hit)).toBe(1); expect(tapCellExercise(hit)).toEqual(hit); expect(creditedExerciseSeconds(hit, tapCellExercise(hit))).toBe(0);
  });
  it('chybné načasování nezvýší přesný výsledek', () => {
    const miss = tapCellExercise(advanceCellExercise(startCellExercise(), 0.5));
    expect(miss.attempts).toBe(1); expect(miss.hits).toBe(0);
  });
  it('počítá sérii přesných zásahů a přestávka ji nemaže', () => {
    const first = tapCellExercise(startCellExercise());
    const paused = advanceCellExercise(first, beatTime(3));
    expect(paused.streak).toBe(1);
    const second = tapCellExercise(paused);
    expect(second.streak).toBe(2); expect(second.bestStreak).toBe(2);
    const miss = tapCellExercise(advanceCellExercise(second, beatTime(4) - beatTime(3) + 0.5));
    expect(miss.streak).toBe(0); expect(miss.bestStreak).toBe(2);
    expect(creditedExerciseSeconds(second, miss)).toBe(0);
  });
  it('postupně zrychluje a po dvou minutách skončí', () => {
    expect(beatTime(10) - beatTime(9)).toBeLessThan(beatTime(1));
    const end = advanceCellExercise(startCellExercise(), 121);
    expect(end.elapsed).toBe(120); expect(tapCellExercise(end)).toEqual(end);
  });
});
