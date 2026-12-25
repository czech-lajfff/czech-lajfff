import { describe, expect, it } from 'vitest';
import { markGreenPaths, markWooded, slopeAt, steepShare, STEEP_SLOPE } from '../../src/world/woodland';
import type { AreaRec, RoadRec } from '../../src/data/types';

const square = (x0: number, z0: number, s: number) => new Float32Array([x0, z0, x0 + s, z0, x0 + s, z0 + s, x0, z0 + s]);
// svah stoupá na západ (x < 0) o 20 %, východně od x = 0 rovina
const hill = (x: number) => (x < 0 ? -0.2 * x : 0);

describe('zalesněné parky na svazích', () => {
  it('sklon v bodě', () => {
    expect(slopeAt(hill, -50, 0)).toBeCloseTo(0.2, 5);
    expect(slopeAt(hill, 50, 0)).toBe(0);
    expect(slopeAt(() => 0, 0, 0)).toBe(0);
  });

  it('podíl strmých míst plochy', () => {
    expect(steepShare({ id: 1, k: 'park', p: square(-200, 0, 100) }, hill)).toBe(1);
    expect(steepShare({ id: 2, k: 'park', p: square(100, 0, 100) }, hill)).toBe(0);
    // napůl svah, napůl rovina
    expect(steepShare({ id: 3, k: 'park', p: square(-100, 0, 200) }, hill)).toBeCloseTo(0.5, 1);
  });

  it('díra v ploše se nepočítá', () => {
    const a: AreaRec = { id: 4, k: 'park', p: square(-100, 0, 200), holes: [square(-100, 0, 100)] };
    expect(steepShare(a, hill)).toBeLessThan(0.5);
  });

  it('zalesněné jsou jen parky převážně na svahu', () => {
    const areas: AreaRec[] = [
      { id: 1, k: 'park', p: square(-200, 0, 100) },
      { id: 2, k: 'park', p: square(100, 0, 100) },
      { id: 3, k: 'grass', p: square(-200, 0, 100) },
    ];
    markWooded(areas, hill);
    expect(areas.map((a) => a.wooded)).toEqual([true, false, undefined]);
    expect(STEEP_SLOPE).toBeLessThan(0.2);
  });
});

describe('cesty v zeleni', () => {
  const road = (t: string, p: number[]): RoadRec => ({ id: 1, t, w: 3, p: new Float32Array(p) });
  const park: AreaRec = { id: 1, k: 'park', p: square(0, 0, 100), holes: [square(40, 40, 20)] };
  const green = (r: RoadRec, areas = [park]) => { markGreenPaths([r], areas, 0, 0, 500); return r.green; };
  it('označí cestu vedoucí převážně parkem, chodník vedle něj a silnici ne', () => {
    expect(green(road('footway', [10, 10, 90, 10]))).toBe(1);
    expect(green(road('footway', [60, 10, 300, 10]))).toBeUndefined();
    expect(green(road('footway', [42, 50, 58, 50]))).toBeUndefined();
    expect(green(road('residential', [10, 10, 90, 10]))).toBeUndefined();
    expect(green(road('footway', [10, 10, 90, 10]), [{ ...park, k: 'square' }])).toBeUndefined();
  });
  it('pojmenovanou pěší ulici a tunel neoznačí, promenádu ve Stromovce ano', () => {
    const walk = (name: string) => green({ ...road('pedestrian', [10, 10, 90, 10]), name });
    expect(walk('V Pevnosti')).toBeUndefined();
    expect(walk('Královská obora')).toBe(1);
    expect(green({ ...road('footway', [10, 10, 90, 10]), tunnel: 1 })).toBeUndefined();
  });
  it('cestu po náměstí označí zvlášť, park má přednost', () => {
    const at = (areas: AreaRec[]) => { const r = road('footway', [10, 10, 90, 10]); markGreenPaths([r], areas, 0, 0, 500); return [r.green, r.square]; };
    expect(at([{ ...park, k: 'square' }])).toEqual([undefined, 1]);
    expect(at([{ ...park, k: 'square' }, park])).toEqual([1, undefined]);
  });
  it('úsek za hranou dlaždice nerozhoduje, protože jeho plochy v dlaždici nejsou', () => {
    expect(green(road('path', [50, 10, -400, 10]))).toBe(1);
  });
});
