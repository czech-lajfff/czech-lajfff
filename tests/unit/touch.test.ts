import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { closeCode, stickVector, visibleButtons } from '../../src/ui/TouchControls';

describe('dotykový joystick', () => {
  it('mrtvá zóna, kruhové omezení a směr', () => {
    expect(stickVector(0, 0)).toEqual([0, 0]);
    expect(stickVector(3, 0)).toEqual([0, 0]);
    const [x, y] = stickVector(0, -200);
    expect(x).toBeCloseTo(0, 6);
    expect(y).toBeCloseTo(-1, 6);
    const [dx, dy] = stickVector(100, 100);
    expect(Math.hypot(dx, dy)).toBeCloseTo(1, 6);
    const half = stickVector(28 + 0.12 * 28, 0)[0];
    expect(half).toBeGreaterThan(0.4);
    expect(half).toBeLessThan(0.7);
  });
});

describe('rozložení dotykových tlačítek', () => {
  const top = (s: Parameters<typeof visibleButtons>[0]) => visibleButtons(s).filter((id) => ['phone', 'map', 'camera', 'view', 'pause', 'close'].includes(id));
  it('oko je nahoře vedle mapy všude, kde pohled přepíná klávesa V', () => {
    for (const ctx of ['vehicle', 'kayak', 'rowboat', 'tram'] as const) {
      expect(top({ ctx, canView: true })).toEqual(['phone', 'map', 'view', 'pause']);
      expect(top({ ctx, canView: false })).toEqual(['phone', 'map', 'pause']);
    }
    expect(top({ ctx: 'foot', canView: true })).toEqual(['phone', 'map', 'camera', 'view', 'pause']);
  });
  it('na paddleboardu a v letadle oko není ani omylem', () => {
    for (const ctx of ['paddleboard', 'plane', 'ferry', 'ui'] as const) expect(visibleButtons({ ctx, canView: true })).not.toContain('view');
    expect(visibleButtons({ ctx: 'paddleboard' })).toContain('paddleStance');
  });
  it('nabídka BMX a přistání balonu se řídí stavem', () => {
    expect(visibleButtons({ ctx: 'foot' })).not.toContain('bmx-mount');
    expect(visibleButtons({ ctx: 'foot', bmxSite: true })).toContain('bmx-mount');
    expect(visibleButtons({ ctx: 'balloon' })).not.toContain('balloonLand');
    expect(visibleButtons({ ctx: 'balloon', canLand: true })).toContain('balloonLand');
  });
  it('prkno se nenabízí tam, kde nejde použít', () => {
    expect(visibleButtons({ ctx: 'foot' })).toContain('board');
    expect(visibleButtons({ ctx: 'foot', canBoard: false })).not.toContain('board');
  });
  it('otevřená mapa schová páčku i akční tlačítka a po zavření je nechá CSS vrátit', () => {
    const css = readFileSync('src/ui/map.css', 'utf8');
    expect(css).toMatch(/#bigmap:not\(\.hidden\) ~ #touch \.touch-stick-zone/);
    expect(css).toMatch(/#bigmap:not\(\.hidden\) ~ #touch \.touch-look-zone/);
    expect(css).toMatch(/#bigmap:not\(\.hidden\) ~ #touch \.touch-pad/);
    expect(css).toMatch(/#bigmap:not\(\.hidden\) ~ #touch \.touch-top/);
  });
});

it('Další zastávka se ukáže až po odjezdu a při příjezdu zmizí', () => {
  for (const canSkipStop of [false, true, false]) {
    expect(visibleButtons({ ctx: 'transit', canSkipStop }).includes('skip')).toBe(canSkipStop);
  }
  expect(visibleButtons({ ctx: 'foot', canSkipStop: true })).not.toContain('skip');
});

describe('dotykové ✕', () => {
  const shown = (...ids: string[]) => (selector: string) => ids.some((id) => selector === `#${id}:not(.hidden)`);
  it('telefon zavře celý (KeyP), dialog a mapu nad ním jen Esc', () => {
    expect(closeCode(shown('phone'))).toBe('KeyP');
    expect(closeCode(shown('phone', 'dialog'))).toBe('Escape');
    expect(closeCode(shown('phone', 'bigmap'))).toBe('Escape');
    expect(closeCode(shown('dialog'))).toBe('Escape');
    expect(closeCode(shown())).toBe('Escape');
  });
});
