import { describe, expect, it } from 'vitest';
import { TITLE_FOCUS, TITLE_STREAM_INTERVAL_MS, titleStreamDue, titleUnloadRadius } from '../../src/core/titleScene';

describe('živé panorama úvodní obrazovky', () => {
  it('použije stále stejný střed mostů pro obraz i dopravu', () => {
    expect(TITLE_FOCUS).toEqual({ x: -720, z: 0 });
  });

  it('načítá dlaždice nejvýše zhruba osmkrát za sekundu', () => {
    expect(titleStreamDue(119, 0)).toBe(false);
    expect(titleStreamDue(TITLE_STREAM_INTERVAL_MS, 0)).toBe(true);
    expect(titleStreamDue(300, 120)).toBe(true);
  });

  it('během nabídky nepustí z paměti žádné už načtené dlaždice', () => {
    expect(titleUnloadRadius(1200, 720, 500)).toBe(1221);
    expect(titleUnloadRadius(1200, 2720, 500)).toBe(3221);
  });
});
