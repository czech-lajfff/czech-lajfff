import { describe, expect, it } from 'vitest';
import { STYLE_FLAG } from '../../src/world/facade';
import { PROFILE_FLAG } from '../../src/world/modernFacadeProfile';
import { GABLE_ON_BLANK, GABLE_PACK, gableFrames } from '../../src/world/ultra/gableFrames';
import { facadeGlsl } from '../../src/world/ultra/facadeShader';

/** zeď 10 × 8 m s výplní 3 m nad okapem; `wall` = (výška nad terénem u okapu, délka stěny ve vrcholech) */
const fill = (wall?: { y: number; len: number; style?: number }) => {
  const pos: number[] = [], nor: number[] = [], fac: number[] = [], index: number[] = [];
  const quad = (y0: number, y1: number, f: (y: number) => [number, number, number, number]) => {
    const i = pos.length / 3;
    for (const [x, y] of [[0, y0], [10, y0], [10, y1], [0, y1]]) { pos.push(x, y, 0); nor.push(0, 0, 1); fac.push(...f(y)); }
    index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  if (wall) quad(0, 8, (y) => [0, y ? wall.y : 0.01, wall.len, wall.len ? 8 + (wall.style ?? 0) * STYLE_FLAG : 0]);
  quad(8, 11, () => [0, -1, 0, 0]);
  const z = gableFrames(pos, nor, fac, index)!.main[(pos.length / 3 - 1) * 4 + 2];
  return { flag: z % 1, width: Math.floor(z % GABLE_PACK) + Math.floor(z / GABLE_PACK) };
};

describe('komínová tělesa na slepých zdech v Ultra', () => {
  it('nad okapem pokračují jen na štítu slepé zdi, na nástavbě nad okny ani nad střechou ne', () => {
    expect(fill({ y: 8, len: 0 })).toEqual({ flag: GABLE_ON_BLANK, width: 100 });
    for (let style = 0; style <= 11; style++) expect(fill({ y: 8, len: 10, style })).toEqual({ flag: 0, width: 100 });
    expect(fill({ y: 8, len: 10 + PROFILE_FLAG })).toEqual({ flag: 0, width: 100 });
    expect(fill()).toEqual({ flag: 0, width: 100 });
    expect(facadeGlsl.branch).toContain('vFac.y > 0.0 || (gFrame && fract(vGabK.x) > 0.25)');
  });
});
