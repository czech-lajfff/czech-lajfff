import { LinearMipmapLinearFilter, RepeatWrapping } from 'three';
import { expect, it } from 'vitest';
import { settToneTexture } from '../../src/world/settTone';

it('dlažba má i po zprůměrování skupin kamenů různé odstíny a v dálce neutrální průměr', () => {
  const map = settToneTexture();
  expect(map.wrapS).toBe(RepeatWrapping);
  expect(map.wrapT).toBe(RepeatWrapping);
  expect(map.minFilter).toBe(LinearMipmapLinearFilter);
  expect(map.generateMipmaps).toBe(true);
  const { data, width, height } = map.image;
  if (!data) throw new Error('Chybí data odstínů dlažby.');
  for (const channel of [0, 1, 2]) {
    const groups = [];
    for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) {
      let sum = 0;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++)
        sum += data[4 * ((y + j) * width + x + i) + channel];
      groups.push(sum / 16);
    }
    const mean = groups.reduce((a, b) => a + b) / groups.length;
    expect(Math.abs(mean - 127.5)).toBeLessThan(3);
    expect(Math.max(...groups) - Math.min(...groups)).toBeGreaterThan(50);
  }
});
