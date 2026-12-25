// Kresba sněhu zblízka v Ultra (snowShader.ts): vrstvy nesmějí ležet v osách mapy ani spolu, jinak je ve sněhu vidět čtvercová mřížka.
import { expect, it } from 'vitest';
import { snowCommon } from '../../src/world/ultra/snowShader';

const num = '(-?[\\d.]+)', layers = [...snowCommon.matchAll(new RegExp(`ugSnowLayer\\(h, p, foot, ${num}, ${num}, vec2\\(${num}, ${num}\\)\\)`, 'g'))].map((m) => m.slice(1).map(Number));
const patches = [...snowCommon.matchAll(new RegExp(`mat2\\(${num}, ${num}, ${num}, ${num}\\)`, 'g'))].map((m) => m.slice(1).map(Number));
/** pootočení čtvercové mřížky proti osám mapy (stupně, 0–90) */
const turn = (x: number, y: number): number => ((Math.atan2(y, x) * 180 / Math.PI) % 90 + 90) % 90;
const apart = (a: number, b: number): number => { const d = Math.abs(a - b); return Math.min(d, 90 - d); };

it('vrstvy reliéfu a skvrny v barvě jsou pootočené mimo osy mapy a každá jinak', () => {
  expect(layers).toHaveLength(4); expect(patches).toHaveLength(2);
  const turns = [...layers.map((l) => turn(l[2], l[3])), ...patches.map((m) => turn(m[0], m[1]))];
  for (const t of turns) expect(apart(t, 0)).toBeGreaterThan(10);
  const relief = turns.slice(0, 4);
  relief.forEach((a, i) => relief.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(5)));
  for (const l of layers) expect(Math.hypot(l[2], l[3])).toBeCloseTo(1, 2);
  for (const [a, b, c, d] of patches) expect(a * d - b * c).toBeCloseTo(1, 2);
});
it('jemnější vrstva je nižší a sklon žádné z nich nepřekřičí stopy', () => {
  for (let i = 1; i < layers.length; i++) { expect(layers[i][0]).toBeGreaterThan(layers[i - 1][0] * 2); expect(layers[i][1]).toBeLessThan(layers[i - 1][1]); }
  for (const [freq, amp] of layers) expect(freq * amp).toBeLessThan(0.05);
});
