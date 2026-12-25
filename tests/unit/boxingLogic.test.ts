import { describe, expect, it } from 'vitest';
import { advanceBout, boutCue, boutResult, cleanHitPoints, defends, newBout, padMove, SPAR } from '../../src/interiors/boxingLogic';

describe('boxerský sparing', () => {
  it('udrží tři tříminutová kola a dvě minutové přestávky', () => {
    let bout = newBout();
    bout = advanceBout(bout, 180);
    expect(bout).toMatchObject({ phase:'rest', round:1, remaining:60 });
    bout = advanceBout(bout, 240);
    expect(bout).toMatchObject({ phase:'rest', round:2, remaining:60 });
    bout = advanceBout(bout, 60);
    expect(bout).toMatchObject({ phase:'round', round:3, remaining:180 });
    expect(advanceBout(bout, 180)).toMatchObject({ phase:'done', round:3, remaining:0 });
    expect(advanceBout(newBout(), 181)).toMatchObject({ phase:'rest', elapsed:180 });
    expect(advanceBout(newBout(), 241)).toMatchObject({ phase:'round', round:2, elapsed:181 });
    expect(boutResult({ ...bout, phase:'done', playerPoints:2, opponentPoints:1 })).toBe('win');
  });

  it('střídá otevřený povolený cíl a nepočítá úder mimo dosah ani mimo čelní sektor', () => {
    expect(boutCue(0).open).toBe('body');
    expect(boutCue(2.5).open).toBeNull();
    expect(cleanHitPoints('cross','body','body',.9,1,1)).toBe(1);
    expect(cleanHitPoints('cross','body','head',1,1,10)).toBe(0);
    expect(cleanHitPoints('jab','head','head',1.24,1,1)).toBe(0);
    expect(cleanHitPoints('jab','head','head',1.24,1,10)).toBe(1);
    expect(cleanHitPoints('uppercut','head','head',.8,1,1)).toBe(0);
    expect(cleanHitPoints('uppercut','head','head',.8,1,10)).toBe(1);
    expect(cleanHitPoints('uppercut','head','head',.8,.4,10)).toBe(0);
    expect(cleanHitPoints('guard','head','head',.8,1,10)).toBe(0);
  });

  it('krytí, úhyb a práce nohou zastaví jen útok v příslušném dosahu', () => {
    expect(defends('guard','head',1.7)).toBe(true);
    expect(defends('slip','body',1.5)).toBe(false);
    expect(defends('slip','head',1.3)).toBe(true);
    expect(defends('footwork','body',1.3)).toBe(true);
    expect(defends('footwork','body',1.1)).toBe(false);
  });

  it('trenér střídá rozpoznatelné údery v krátké kombinaci', () => {
    expect(Array.from({length:8},(_,i)=>padMove(i))).toEqual(['jab','cross','jab','hook','cross','jab','uppercut','cross']);
    expect(SPAR).toMatchObject({ rounds:3, roundSeconds:180, restSeconds:60 });
  });
});
