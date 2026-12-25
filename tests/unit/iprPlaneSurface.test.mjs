import { describe, expect, it } from 'vitest';
import { planeSurface } from '../../tools/ipr-3d/plane-surface.mjs';

const a = [0, 10, 0], b = [4, 10, 0], c = [0, 10, 4];
const face = (...points) => ({ kind: 1, points });
const base = face(a, b, c);
const repair = (...faces) => planeSurface(faces, 1000, 1000);

describe('Společná rovina na otevřeném okraji', () => {
  it('ponechá celou desku a detail, odstraní jen plně podložený přeložený klín', () => {
    const detail = { ...base, kind: 2 };
    const fold = face(b, a, [1, 10.0008, .001]);
    expect(repair(base, fold, detail)).toEqual([base, detail]);
    expect(repair(detail, fold, base)).toEqual([detail, base]);
  });

  it('neztotožní jinou výšku ani klín přesahující skutečný obvod', () => {
    expect(() => repair(base, face(b, a, [1, 10.002, .001]))).toThrow();
    expect(() => repair(base, face(b, a, [5, 10, .001]))).toThrow();
  });

  it('odmítne více protějšků na téže straně', () => {
    expect(() => repair(base, face(a, b, [0, 10, 2]), face(b, a, [1, 10, .001])))
      .toThrow(/Více nosných desek/);
  });
});
