import { describe, expect, it } from 'vitest';
import { iprSurveyTop } from '../../src/world/iprRoof';
import type { IprFace } from '../../src/data/ipr3d';

const face = (kind: number, ...ys: number[]) => ({ kind, points: ys.map((y, i) => [i, y, 0]) }) as unknown as IprFace;

describe('iprSurveyTop', () => {
  it('bere nejvyšší bod krytiny, ne detaily', () => {
    expect(iprSurveyTop([face(1, 5, 9, 7), face(2, 14, 12, 12)], 4.3)).toBe(9);
  });
  it('výšku z OSM jen zvyšuje', () => {
    expect(iprSurveyTop([face(1, 8, 9, 8.5)], 9)).toBeUndefined();
    expect(iprSurveyTop([face(2, 30, 30, 30)], 9)).toBeUndefined();
  });
});
