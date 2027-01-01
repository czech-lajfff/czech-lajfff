import { afterEach, expect, it } from 'vitest';
import { trackGpu } from '../dev/lib/gpu-bytes.mjs';

const names = ['activeTexture', 'bindTexture', 'texImage2D', 'texImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D',
  'compressedTexImage3D', 'generateMipmap', 'deleteTexture', 'bindVertexArray', 'bindBuffer', 'bufferData', 'deleteBuffer',
  'bindRenderbuffer', 'renderbufferStorage', 'renderbufferStorageMultisample', 'deleteRenderbuffer'];

afterEach(() => {
  delete (globalThis as Record<string, unknown>).WebGL2RenderingContext;
  delete (globalThis as Record<string, unknown>).window;
});

it('sčítá textury s mipmapami, geometrie a renderbuffery a po smazání je vyřadí', () => {
  class Context {}
  for (const name of names) (Context.prototype as unknown as Record<string, () => void>)[name] = () => {};
  const window: { __gpu?: { entries(): [object, { kind: string; bytes(): number }][] } } = {};
  Object.assign(globalThis, { WebGL2RenderingContext: Context, window });
  trackGpu();
  const gl = new Context() as unknown as Record<string, (...args: unknown[]) => void>;
  const [texture, buffer, target] = [{}, {}, {}];
  gl.bindTexture(0x0DE1, texture);
  gl.texStorage2D(0x0DE1, 3, 0x881A, 4, 4); // RGBA16F, 16 + 4 + 1 texelů
  gl.bindBuffer(0x8892, buffer);
  gl.bufferData(0x8892, new Float32Array(10), 0x88E4);
  gl.bindRenderbuffer(0x8D41, target);
  gl.renderbufferStorageMultisample(0x8D41, 4, 0x8058, 10, 10);
  const { entries } = window.__gpu!;
  expect(entries().map(([, r]) => [r.kind, r.bytes()])).toEqual([['textury', 168], ['geometrie', 40], ['renderbuffery', 1600]]);
  gl.deleteTexture(texture);
  gl.deleteBuffer(buffer);
  gl.deleteRenderbuffer(target);
  expect(entries()).toEqual([]);
});
