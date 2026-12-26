import { afterEach, expect, it, vi } from 'vitest';
import { RepaintTexture } from '../../src/render/repaintTexture';

afterEach(() => { vi.unstubAllGlobals(); });

it('plátno po nahrání nemá žádné body a při opakovaném nahrání se namaluje jednou', () => {
  const canvas = { width: 0, height: 0 };
  vi.stubGlobal('document', { createElement: () => canvas });
  const paint = vi.fn((c: HTMLCanvasElement) => { c.width = 3712; c.height = 2048; });
  const map = new RepaintTexture(paint);
  for (let upload = 1; upload <= 3; upload++) {
    expect(map.image.width).toBe(3712);
    expect(map.image.height).toBe(2048);
    expect(paint).toHaveBeenCalledTimes(upload);
    map.onUpdate!(map);
    expect(canvas.width * canvas.height).toBe(0);
    expect([map.width, map.height]).toEqual([3712, 2048]);
    expect(paint).toHaveBeenCalledTimes(upload);
  }
  map.dispose();
});
