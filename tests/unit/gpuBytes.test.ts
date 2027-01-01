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
  gl.generateMipmap(0x0DE1); // texStorage už úrovně započítal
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

it('kreslené buffery jsou jen ty, které má VAO navázané teď; smazané a přepsané nevrací', () => {
  class Context {}
  for (const name of [...names, 'vertexAttribPointer', 'vertexAttribIPointer', 'deleteVertexArray']) (Context.prototype as unknown as Record<string, () => void>)[name] = () => {};
  const window: { __gpu?: { drawn(context: object): object[] } } = {};
  Object.assign(globalThis, { WebGL2RenderingContext: Context, window });
  trackGpu();
  const gl = new Context() as unknown as Record<string, (...args: unknown[]) => void>;
  const [vao, old, next, index, index2, fallback] = [{}, {}, {}, {}, {}, {}];
  const attribute = (buffer: object) => { gl.bindBuffer(0x8892, buffer); gl.bufferData(0x8892, new Float32Array(3), 0x88E4); gl.vertexAttribPointer(0, 3, 0x1406, false, 0, 0); };
  const elements = (buffer: object) => { gl.bindBuffer(0x8893, buffer); gl.bufferData(0x8893, new Uint16Array(3), 0x88E4); };
  // výchozí VAO má vlastní index; po smazání aktivního VAO platí zase ten
  elements(fallback);
  gl.bindVertexArray(vao);
  attribute(old); elements(index);
  attribute(next); elements(index2);
  expect(window.__gpu!.drawn(gl)).toEqual([next, index2]);
  gl.deleteBuffer(next);
  expect(window.__gpu!.drawn(gl)).toEqual([index2]);
  gl.deleteVertexArray(vao);
  expect(window.__gpu!.drawn(gl)).toEqual([fallback]);
});

it('audit oddělí alokaci, kreslení v aktuálním okně a dřívější kreslení', () => {
  const multiDrawElementsWEBGL = () => {};
  class Context {
    getExtension() { return { multiDrawElementsWEBGL }; }
  }
  for (const name of [...names, 'vertexAttribPointer', 'enableVertexAttribArray', 'disableVertexAttribArray',
    'drawArrays', 'drawElements', 'texSubImage2D']) {
    (Context.prototype as unknown as Record<string, () => void>)[name] = () => {};
  }
  type RecordEntry = { allocation: { owner: string; details: { image: string } }; drawOwner?: string };
  const window: { __gpu?: {
    entries(): [object, RecordEntry][];
    withOwner(name: string, draw: () => void): void;
    beginWindow(): void;
    usage(record: RecordEntry): string;
  } } = {};
  Object.assign(globalThis, { WebGL2RenderingContext: Context, window });
  trackGpu({ audit: true });
  const gl = new Context() as unknown as Record<string, (...args: unknown[]) => void>;
  const extension = (gl.getExtension as unknown as (name: string) => Record<string, (...args: unknown[]) => void>)('WEBGL_multi_draw');
  const gpu = window.__gpu!;
  const [vertex, index, inactive, texture] = [{}, {}, {}, {}];
  const entry = (object: object) => new Map(gpu.entries()).get(object)!;
  const attribute = (buffer: object, slot: number) => {
    gl.bindBuffer(0x8892, buffer);
    gl.bufferData(0x8892, new Float32Array(3), 0x88E4);
    gl.vertexAttribPointer(slot, 3, 0x1406, false, 0, 0);
  };
  gpu.withOwner('nahrání', () => {
    attribute(vertex, 0);
    attribute(inactive, 1);
    gl.bindBuffer(0x8893, index);
    gl.bufferData(0x8893, new Uint16Array(3), 0x88E4);
    gl.bindTexture(0x0DE1, texture);
    gl.texStorage2D(0x0DE1, 1, 0x8058, 4, 4);
    gl.texSubImage2D(0x0DE1, 0, 0, 0, 0x1908, 0x1401, { src: '/data/textura.webp' });
  });
  expect(entry(texture).allocation.details.image).toBe('/data/textura.webp');
  gl.enableVertexAttribArray(0);
  gpu.withOwner('kreslení', () => {
    gl.drawArrays(4, 0, 0);
    expect(gpu.usage(entry(vertex))).toBe('bez záznamu kreslení');
    gl.drawArrays(4, 0, 3);
  });
  expect(entry(vertex).allocation.owner).toBe('nahrání');
  expect(entry(vertex).drawOwner).toBe('kreslení');
  expect(gpu.usage(entry(vertex))).toBe('kreslený v okně');
  expect(gpu.usage(entry(index))).toBe('bez záznamu kreslení');
  expect(gpu.usage(entry(inactive))).toBe('bez záznamu kreslení');

  gpu.beginWindow();
  gl.disableVertexAttribArray(0);
  extension.multiDrawElementsWEBGL(4, new Int32Array([0, 3]), 1, 0x1403, new Int32Array(1), 0, 1);
  expect(gpu.usage(entry(vertex))).toBe('mimo okno');
  expect(gpu.usage(entry(index))).toBe('kreslený v okně');
  gl.deleteBuffer(index);
  expect(entry(index)).toBeUndefined();
});

it('generované mipmapy doplní částečný řetězec a pozdější přepis nesečtou dvakrát', () => {
  class Context {}
  for (const name of [...names, 'texParameteri']) (Context.prototype as unknown as Record<string, () => void>)[name] = () => {};
  const window: { __gpu?: { entries(): [object, { bytes(): number; allocation?: { operation: string } }][] } } = {};
  Object.assign(globalThis, { WebGL2RenderingContext: Context, window });
  trackGpu({ audit: true });
  const gl = new Context() as unknown as Record<string, (...args: unknown[]) => void>;
  const [texture, limited, renderbuffer] = [{}, {}, {}];
  const entry = (object: object) => new Map(window.__gpu!.entries()).get(object)!;
  const image = (level: number, size: number) => gl.texImage2D(0x0DE1, level, 0x8058, size, size, 0, 0x1908, 0x1401, null);
  gl.bindTexture(0x0DE1, texture);
  image(0, 8);
  image(1, 4);
  gl.generateMipmap(0x0DE1);
  expect(entry(texture).bytes()).toBe(340);
  image(2, 2);
  expect(entry(texture).bytes()).toBe(340);
  gl.bindTexture(0x0DE1, limited);
  image(0, 8);
  gl.texParameteri(0x0DE1, 0x813D, 1);
  gl.generateMipmap(0x0DE1);
  expect(entry(limited).bytes()).toBe(320);
  gl.bindRenderbuffer(0x8D41, renderbuffer);
  gl.renderbufferStorageMultisample(0x8D41, 4, 0x8058, 5, 5);
  expect(entry(renderbuffer).bytes()).toBe(400);
  expect(entry(renderbuffer).allocation?.operation).toBe('renderbufferStorageMultisample');
});
