import { expect, it } from 'vitest';
import { octDecode, octNormal } from '../../src/vehicles/ultra/shellPack';

it('normála ve dvou Int16 se vrátí s odchylkou pod setinu stupně, osy přesně', () => {
  const out = new Int16Array(2);
  const check = (x: number, y: number, z: number): number => {
    const l = Math.hypot(x, y, z);
    octNormal(x / l, y / l, z / l, out, 0);
    const [a, b, c] = octDecode(out, 0);
    // z délky rozdílu, acos skalárního součinu má u nuly malou přesnost
    return Math.hypot(a - x / l, b - y / l, c - z / l) * 180 / Math.PI;
  };
  for (const s of [1, -1]) for (const [x, y, z] of [[s, 0, 0], [0, s, 0], [0, 0, s]]) expect(check(x, y, z)).toBe(0);
  let worst = 0;
  for (let i = 0; i < 20_000; i++) {
    const z = 1 - 2 * (i + 0.5) / 20_000, r = Math.sqrt(1 - z * z), a = i * 2.399963;
    worst = Math.max(worst, check(r * Math.cos(a), r * Math.sin(a), z));
  }
  expect(worst).toBeLessThan(0.01);
});
