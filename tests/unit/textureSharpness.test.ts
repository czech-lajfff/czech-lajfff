import { expect, it } from 'vitest';
import type { WebGLRenderer } from 'three';
import { TextureSharpness } from '../../src/render/textureSharpness';

it('ostrost přepíše filtr jen u živých textur a umí ho vrátit', () => {
  const ANISO = 1, TEXTURE_2D = 2, BINDING_2D = 3, filter = new Map<object, number>();
  let bound: object | null = null, resets = 0;
  const gl = {
    TEXTURE_2D, TEXTURE_BINDING_2D: BINDING_2D, getExtension: () => ({ TEXTURE_MAX_ANISOTROPY_EXT: ANISO }),
    getParameter: () => bound, bindTexture: (_: number, t: object) => { bound = t; },
    texParameterf: (_: number, pname: number, v: number) => { if (pname === ANISO && bound) filter.set(bound, v); },
    deleteTexture: (t: object | null) => { if (t) filter.delete(t); },
  };
  const sharp = new TextureSharpness({ getContext: () => gl, resetState: () => { resets++; } } as unknown as WebGLRenderer);
  const ground = {}, sign = {}, plain = {}, gone = {};
  for (const [t, v] of [[ground, 16], [sign, 4], [plain, 1], [gone, 8]] as const) { gl.bindTexture(TEXTURE_2D, t); gl.texParameterf(TEXTURE_2D, ANISO, v); }
  gl.deleteTexture(gone);
  gl.deleteTexture(null);
  const values = () => [ground, sign, plain].map((t) => filter.get(t));
  sharp.set(2);
  expect(values()).toEqual([2, 2, 1]);
  sharp.set(16);
  expect(values()).toEqual([16, 4, 1]);
  expect(filter.has(gone)).toBe(false);
  expect(resets).toBe(2);
});
