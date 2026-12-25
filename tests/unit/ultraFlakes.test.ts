import { describe, expect, it } from 'vitest';
import { snowShutter } from '../../src/render/UltraSnow';

describe('protažení vloček pohybem kamery', () => {
  it('bere z posunu za snímek jen dobu osvitu, takže nezávisí na FPS', () => {
    expect(snowShutter(0.2, 1 / 25)).toBeCloseTo(0.5);
    // stejná rychlost, dvojnásobné FPS: poloviční posun, dvojnásobný podíl
    expect(0.1 * snowShutter(0.1, 1 / 50)).toBeCloseTo(0.2 * snowShutter(0.2, 1 / 25));
    expect(snowShutter(0.02, 1 / 240)).toBe(1);
  });

  it('po skoku kamery a při pozastavené hře vločky neprotáhne', () => {
    expect(snowShutter(400, 1 / 60)).toBe(0);
    expect(snowShutter(0.1, 0)).toBe(0);
    expect(snowShutter(0.1, -300)).toBe(0);
  });
});
