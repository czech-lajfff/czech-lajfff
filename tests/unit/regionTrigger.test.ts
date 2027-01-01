import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { AirportSystem } from '../../src/airport/AirportSystem';

/** Systém jen s tím, co čte `update` a `requestRegion`; kamera stojí, kde ji nechalo úvodní panorama. */
function system(height: number, { plane = false, inCity = true, state = 'idle' } = {}) {
  const ensureRegion = vi.fn(async () => {});
  const airport = Object.assign(Object.create(AirportSystem.prototype), {
    ensureRegion,
    region: { state },
    balloon: { update() {} },
    hud: { update() {} },
    build: null,
    airport: null,
    vehicles: { current: plane ? { kind: 'plane', pos: { x: 0, y: 0, z: 0 } } : null },
    ctx: { camera: { position: { x: 0, y: height, z: 0 } }, player: { pos: { x: 0, y: 0, z: 0 } }, world: { has: () => inCity }, collision: { groundAt: () => ({ y: 0 }) } },
  }) as AirportSystem;
  return { airport, ensureRegion };
}

describe('načtení okolí Prahy', () => {
  it('update nespustí načtení podle kamery, která ještě není umístěná', () => {
    const { airport, ensureRegion } = system(346);
    airport.update(0.016, 0);
    expect(ensureRegion).not.toHaveBeenCalled();
  });

  it.each([
    ['pohled z výšky (God, dron, vyhlídka)', 346, {}, 1],
    ['letadlo i na zemi', 2, { plane: true }, 1],
    ['hráč mimo město', 2, { inCity: false }, 1],
    ['pěšky ve městě', 2, {}, 0],
    ['okolí už se načítá', 346, { state: 'loading' }, 0],
  ] as const)('%s', (_, height, options, calls) => {
    const { airport, ensureRegion } = system(height, options);
    airport.requestRegion();
    expect(ensureRegion).toHaveBeenCalledTimes(calls);
  });

  it('Game žádá o okolí až po umístění kamery', () => {
    const game = readFileSync(new URL('../../src/core/Game.ts', import.meta.url), 'utf8');
    const request = game.indexOf('this.airport.requestRegion()');
    for (const camera of ['this.rig.update(dt,', 'freeCamera?.apply()', 'this.director?.camera()']) {
      expect(game.indexOf(camera)).toBeGreaterThan(-1);
      expect(request).toBeGreaterThan(game.indexOf(camera));
    }
  });
});
