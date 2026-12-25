import { describe, expect, it } from 'vitest';
import { frontEaves } from '../../src/world/iprFacadeLevels';
import { registerIprFrontEavesShard } from '../offline/ipr-front-eaves-test-support.mjs';

registerIprFrontEavesShard(0, 9);

describe('frontEaves', () => {
  const p = new Float32Array([0, 0, 10, 0, 10, 10, 0, 10]);
  const edge = (i, y) => {
    const k = (i + 1) % 4, a = [p[2 * i], y, p[2 * i + 1]], b = [p[2 * k], y, p[2 * k + 1]], len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    return { a, b, nx: (b[2] - a[2]) / len, nz: (a[0] - b[0]) / len };
  };
  const roof = (near, far = near) => ({ eave: 5, joins: near.map((y, i) => edge(i, y)), farJoins: far.map((y, i) => edge(i, y)) });

  it('zvedne jen hrany s vyšším okapem', () => {
    expect(frontEaves(roof([5, 12, 12, 7]), [p])).toEqual([[undefined, 12, 12, undefined]]);
  });
  it('bere nižší okap z obou úrovní a rovný okap nechá být', () => {
    expect(frontEaves(roof([5, 12, 12, 5], [5, 11, 6, 5]), [p])).toEqual([[undefined, 11, undefined, undefined]]);
    expect(frontEaves(roof([5, 6, 7, 5]), [p])).toBeUndefined();
  });
  it('hranu bez celé střechy nezvedne', () => {
    const r = roof([5, 12, 12, 5]);
    r.joins[1] = { ...r.joins[1], b: [10, 12, 6] };
    expect(frontEaves(r, [p])).toEqual([[undefined, undefined, 12, undefined]]);
  });
});
