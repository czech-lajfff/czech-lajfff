import { expect, it } from 'vitest';
import { RINK_SITES } from '../../src/attractions/rinkSites';
import { boothLight, rinkLights, RINK_GATE, rinkModel } from '../../src/attractions/rinkModel';

it('reflektory svítí nad led, nestojí v bráně ani před pokladnou a jejich sloupky dosáhnou k zemi', () => {
  for (const { width, length } of Object.values(RINK_SITES)) {
    const w = width / 2, l = length / 2, lights = rinkLights(w, l);
    expect(lights).toHaveLength(8);
    for (const { u, v, side } of lights) {
      expect(Math.abs(u)).toBeLessThan(w); expect(Math.abs(v)).toBeLessThan(l);
      if (side < 0) {
        expect(Math.abs(v)).toBeGreaterThan(RINK_GATE + 0.3);
        // pult má střed 2,8 m od brány a šířku 2 m
        expect(Math.abs(v - boothLight(w).v)).toBeGreaterThan(1.1);
      }
    }
    const { pos } = rinkModel(w, l, '#ffffff', 0.6, -0.1, -0.2);
    let low = Infinity;
    for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i] - (w + 0.175)) < 0.001) low = Math.min(low, pos[i + 1]);
    expect(low).toBeCloseTo(-0.6, 5);
  }
});
