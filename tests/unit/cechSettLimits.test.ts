// Dlažba a ústí Čechova mostu platí jen pro povrch na mostovce, ne pro vozovku pod mostem ani dál na jih.
import { describe, expect, it } from 'vitest';
import { inCechDeckMouth, paintCechSett } from '../../src/roads/cechSett';
import { Buf, C, KIND, roadCode } from '../../src/roads/roadGeometry';

const deck = () => 11.4;
/** dlážděný trojúhelník vně obrysu v místě ostrůvku u západního přechodu */
function stray(y: number): number[] {
  const b = new Buf(), code = roadCode(0, false, 0, false, true, KIND.carriage);
  const v = [[-361.5, -696.5], [-360.5, -696.5], [-361, -695.5]].map(([x, z]) => b.v(x, y, z, C.sett, 0, 0, 1, code, 0));
  b.idx.push(...v);
  paintCechSett(b, deck);
  return [...b.col.slice(3 * b.idx[0], 3 * b.idx[0] + 3)];
}

describe('meze dlažby a ústí Čechova mostu', () => {
  it('přebarví na asfalt jen ostrůvek na mostovce', () => {
    expect(stray(11.4)).toEqual([...C.asphalt]);
    expect(stray(3)).toEqual([...C.sett]);
  });
  it('za ústí mostu nepovažuje vozovku pod mostem, jižní část ani místo bez mostovky', () => {
    expect(inCechDeckMouth(-340, 11.42, -700, deck)).toBe(true);
    expect(inCechDeckMouth(-340, 4, -700, deck)).toBe(false);
    expect(inCechDeckMouth(-340, 11.42, -650, deck)).toBe(false);
    expect(inCechDeckMouth(-340, 11.42, -700, () => null)).toBe(false);
  });
});
