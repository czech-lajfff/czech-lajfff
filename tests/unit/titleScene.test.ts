import { describe, expect, it } from 'vitest';
import { TERRAIN_UPLOAD_BYTES } from '../../src/world/Terrain';
import { TITLE_FOCUS, TITLE_STREAM_INTERVAL_MS, TITLE_UPLOAD_BYTES, TITLE_UPLOAD_WAIT_MS, titleDrawReady, titleStreamDue, titleUnloadRadius } from '../../src/core/titleScene';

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

  it('první snímek úvodu počká na terén a nenahraje 64 MB naráz', () => {
    expect(TITLE_UPLOAD_BYTES).toBe(TERRAIN_UPLOAD_BYTES);
    expect(TITLE_UPLOAD_BYTES).toBeLessThan(64 << 20);
    expect(titleDrawReady(true, false, 0)).toBe(false);
    expect(titleDrawReady(false, true, 100)).toBe(false);
    expect(titleDrawReady(false, false, 0)).toBe(true);
    expect(titleDrawReady(true, true, TITLE_UPLOAD_WAIT_MS)).toBe(true);
  });
});
