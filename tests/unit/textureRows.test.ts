import { describe, expect, it } from 'vitest';
import { installRowUploads } from '../../src/core/textureRows';

describe('installRowUploads', () => {
  it('z části textury předá jen její řádek a nastavení vrátí', () => {
    const calls: unknown[][] = [];
    const gl = {
      RGBA: 1, RGBA_INTEGER: 2, RED: 3, UNPACK_ROW_LENGTH: 10, UNPACK_SKIP_PIXELS: 11, UNPACK_SKIP_ROWS: 12, canvas: new EventTarget(),
      pixelStorei: (...a: unknown[]) => { calls.push(['store', ...a]); }, texSubImage2D: (...a: unknown[]) => { calls.push(['tex', ...a]); },
    };
    installRowUploads(gl as unknown as WebGL2RenderingContext);
    const data = Uint16Array.from({ length: 4 * 8 * 4 }, (_, i) => i), up = gl.texSubImage2D as (...a: unknown[]) => void;
    up(0, 0, 0, 0, 8, 4, gl.RGBA, 5, data);
    expect(calls.at(-1)![9]).toBe(data);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 8); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 2); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 3);
    calls.length = 0;
    up(0, 0, 2, 3, 2, 1, gl.RGBA, 5, data);
    expect(calls.map((c) => c.slice(0, 3))).toEqual([['store', 11, 0], ['store', 12, 0], ['tex', 0, 0], ['store', 11, 2], ['store', 12, 3]]);
    expect(calls[2].slice(1, 9)).toEqual([0, 0, 2, 3, 2, 1, gl.RGBA, 5]);
    expect([...calls[2][9] as Uint16Array]).toEqual([104, 105, 106, 107, 108, 109, 110, 111]);
    // neznámý formát beze změny
    up(0, 0, 2, 3, 2, 1, 99, 5, data);
    expect(calls.at(-1)![9]).toBe(data);
  });
});
