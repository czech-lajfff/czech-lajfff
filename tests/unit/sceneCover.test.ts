import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sceneCovered } from '../../src/core/sceneCover';
import { FrameLimiter } from '../../src/core/framePacing';

describe('zakrytá 3D scéna', () => {
  const state = { bigMap: true, photoPending: false, director: false };
  it('nekreslí se jen pod velkou mapou a ne, když snímek někdo potřebuje', () => {
    expect(sceneCovered(state)).toBe(true);
    expect(sceneCovered({ ...state, bigMap: false })).toBe(false);
    expect(sceneCovered({ ...state, photoPending: true })).toBe(false);
    expect(sceneCovered({ ...state, director: true })).toBe(false);
  });

  it('velká mapa má neprůhledné pozadí přes celé okno (jinak se pod ní musí kreslit dál)', () => {
    const rule = /^#bigmap \{([^}]*)\}/m.exec(readFileSync('src/ui/map.css', 'utf8'))?.[1];
    expect(rule).toContain('position: fixed');
    expect(rule).toContain('inset: 0');
    expect(rule).toMatch(/background: #[0-9a-f]{6};/);
  });

  it('po zavření nepozdrží první snímek mez snímků za sekundu', () => {
    const limiter = new FrameLimiter();
    limiter.limit = 30;
    expect(limiter.skip(1000)).toBe(false);
    expect(limiter.skip(1010)).toBe(true);
    limiter.now();
    expect(limiter.skip(1010)).toBe(false);
  });
});
