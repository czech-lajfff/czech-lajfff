import { DataArrayTexture, LinearMipmapLinearFilter } from 'three';
import { WebGLCapabilities } from 'three/src/renderers/webgl/WebGLCapabilities.js';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLState } from 'three/src/renderers/webgl/WebGLState.js';
import { WebGLTextures } from 'three/src/renderers/webgl/WebGLTextures.js';
import { WebGLUtils } from 'three/src/renderers/webgl/WebGLUtils.js';
import { afterEach, describe, expect, it } from 'vitest';
import { uploadBudget } from '../../src/core/uploadBudget';
import { bindArrayUpload, pumpArrayUploads, queueArrayUpload, resetArrayUploads, unbindArrayUpload } from '../../src/render/arrayUpload';
import { uploadOnce } from '../../src/render/uploadOnce';

afterEach(() => unbindArrayUpload());

const fake = (sent: number[], lost = { value: false }) => ({
  properties: { get: () => ({ __webglTexture: {} }) },
  state: { bindTexture() {}, unbindTexture() {} },
  getContext: () => ({ isContextLost: () => lost.value, generateMipmap() {}, TEXTURE_2D_ARRAY: 0x8c1a }),
  initTexture(texture: DataArrayTexture) {
    sent.push(texture.layerUpdates.size);
    texture.onUpdate?.(texture);
    texture.clearLayerUpdates();
  },
});

/** skutečný WebGLTextures three.js 0.188 nad falešným GL: klíč textury, texStorage3D a vrstvy */
function card() {
  const layers = new Map<number, Set<number>>();
  const log: string[] = [];
  let next = 1, bound = 0;
  const names: Record<string, number> = {
    TEXTURE_2D: 0x0de1, TEXTURE_2D_ARRAY: 0x8c1a, TEXTURE0: 0x84c0, TEXTURE_CUBE_MAP: 0x8513,
    UNSIGNED_BYTE: 0x1401, RGBA: 0x1908, RGBA8: 0x8058, SRGB8_ALPHA8: 0x8c43,
    TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803, TEXTURE_WRAP_R: 0x8072,
    TEXTURE_MAG_FILTER: 0x2800, TEXTURE_MIN_FILTER: 0x2801,
    LINEAR: 0x2601, LINEAR_MIPMAP_LINEAR: 0x2703, REPEAT: 0x2901, CLAMP_TO_EDGE: 0x812f,
    MAX_TEXTURE_IMAGE_UNITS: 0x8872, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 0x8b4c, MAX_TEXTURE_SIZE: 0x0d33,
    MAX_CUBE_MAP_TEXTURE_SIZE: 0x851c, MAX_VERTEX_ATTRIBS: 0x8869, MAX_VERTEX_UNIFORM_VECTORS: 0x8dfb,
    MAX_VARYING_VECTORS: 0x8dfc, MAX_FRAGMENT_UNIFORM_VECTORS: 0x8dfd, MAX_SAMPLES: 0x8d57, SAMPLES: 0x80a9,
    VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, HIGH_FLOAT: 0x8df2, MEDIUM_FLOAT: 0x8df1,
    UNPACK_FLIP_Y_WEBGL: 0x9240, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241, UNPACK_COLORSPACE_CONVERSION_WEBGL: 0x9243,
    UNPACK_ALIGNMENT: 0x0cf5, BROWSER_DEFAULT_WEBGL: 0x9244, FRAMEBUFFER: 0x8d40, DRAW_FRAMEBUFFER: 0x8ca9, READ_FRAMEBUFFER: 0x8ca8,
    BACK: 0x0405, CCW: 0x0901, ALWAYS: 0x0207, KEEP: 0x1e00, TEXTURE: 0x1702,
    VERSION: 0x1f02, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 0x8b4d, SCISSOR_BOX: 0x0c10, VIEWPORT: 0x0ba2,
  };
  const gl = new Proxy({
    canvas: { width: 8, height: 8 },
    createTexture() { const id = next++; layers.set(id, new Set()); log.push(`create ${id}`); return { id }; },
    deleteTexture(tex: { id: number }) { layers.delete(tex.id); log.push(`deleteTexture ${tex.id}`); },
    bindTexture(_t: number, tex: { id: number } | null) { bound = tex?.id ?? 0; },
    texStorage3D(_t: number, _l: number, _f: number, _w: number, _h: number, depth: number) { log.push(`texStorage3D tex ${bound} depth ${depth}`); },
    texSubImage3D(_t: number, _l: number, _x: number, _y: number, z: number) { layers.get(bound)?.add(z); log.push(`texSubImage3D tex ${bound} vrstva ${z}`); },
    generateMipmap() { log.push(`generateMipmap tex ${bound}`); },
    getParameter(p: number) {
      if (p === names.VERSION) return 'WebGL 2.0';
      if (p === names.SCISSOR_BOX || p === names.VIEWPORT) return [0, 0, 8, 8];
      return p === names.MAX_TEXTURE_SIZE || p === names.MAX_CUBE_MAP_TEXTURE_SIZE ? 4096 : 16;
    },
    getShaderPrecisionFormat() { return { precision: 23 }; },
    getExtension() { return null; },
    isContextLost() { return false; },
  } as Record<string, unknown>, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (typeof prop === 'string' && prop in names) return names[prop];
      if (typeof prop === 'string' && /^[A-Z0-9_]+$/.test(prop)) return 1;
      return () => {};
    },
  }) as unknown as WebGL2RenderingContext;
  const extensions = { has: () => false, get: () => null, init() {} };
  const Utils = WebGLUtils as unknown as new (...args: unknown[]) => WebGLUtils;
  const Caps = WebGLCapabilities as unknown as new (...args: unknown[]) => WebGLCapabilities;
  const State = WebGLState as unknown as new (...args: unknown[]) => WebGLState;
  const Textures = WebGLTextures as unknown as new (...args: unknown[]) => WebGLTextures;
  const utils = new Utils(gl, extensions);
  const capabilities = new Caps(gl, extensions, {}, utils);
  const state = new State(gl, extensions);
  const properties = new WebGLProperties();
  const info = { memory: { textures: 0 } };
  const textures = new Textures(gl, extensions, state, properties, capabilities, utils, info);
  const renderer = {
    properties,
    state,
    getContext: () => gl,
    initTexture(texture: DataArrayTexture) {
      textures.setTexture2DArray(texture, 0);
      state.unbindTexture();
    },
  };
  return { renderer, log, layers, bound: () => bound };
}

const pumpAll = (n: number, from = 1) => {
  for (let i = 0; i < n; i++) { uploadBudget.frame(from + i); pumpArrayUploads(); }
};

describe('nahrání pole textur po vrstvách', () => {
  it('bez vykreslovače nechá three.js nahrát pole jako dřív', async () => {
    const t = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 2), 4, 4, 2);
    const version = t.version;
    await queueArrayUpload(t);
    expect(t.version).toBeGreaterThan(version);
  });

  it('s vykreslovačem pošle v jednom snímku jen jednu vrstvu a data uvolní až po poslední', async () => {
    const sent: number[] = [];
    bindArrayUpload(fake(sent) as never);
    const raw = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 3), 4, 4, 3);
    raw.name = 'pole';
    const t = uploadOnce(raw);
    const done = queueArrayUpload(t);
    expect(t.image.data).toHaveLength(192);
    uploadBudget.frame(1);
    pumpArrayUploads();
    expect(sent).toEqual([1]);
    expect(t.image.data).toHaveLength(192);
    pumpAll(2, 2);
    await done;
    expect(sent).toEqual([1, 1, 1]);
    expect(() => t.image.data).toThrow('pole');
  });

  it('po resetu další zařazení pole znovu nahraje', async () => {
    const sent: number[] = [];
    bindArrayUpload(fake(sent) as never);
    const t = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 2), 4, 4, 2);
    const first = queueArrayUpload(t);
    uploadBudget.frame(1);
    pumpArrayUploads();
    resetArrayUploads();
    await first;
    const again = queueArrayUpload(t);
    expect(again).not.toBe(first);
    pumpAll(2, 2);
    await again;
    expect(sent).toEqual([1, 1, 1]);
  });

  it('po dokončení další zařazení pole znovu nenahrává', async () => {
    const sent: number[] = [];
    bindArrayUpload(fake(sent) as never);
    const t = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 2), 4, 4, 2);
    const first = queueArrayUpload(t);
    pumpAll(2);
    await first;
    await queueArrayUpload(t);
    pumpAll(2, 3);
    expect(sent).toEqual([1, 1]);
  });

  it('uvolněné pole uprostřed nahrávání přeskočí a další zařazení začne znovu', async () => {
    const sent: number[] = [];
    bindArrayUpload(fake(sent) as never);
    const t = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 3), 4, 4, 3);
    const first = queueArrayUpload(t);
    uploadBudget.frame(1);
    pumpArrayUploads();
    t.dispose();
    await first;
    uploadBudget.frame(2);
    pumpArrayUploads();
    expect(sent).toEqual([1]);
    const again = queueArrayUpload(t);
    pumpAll(3, 3);
    await again;
    expect(sent).toEqual([1, 1, 1, 1]);
  });

  it('při ztrátě grafiky nahrávání zastaví a příslib dokončí', async () => {
    const lost = { value: false };
    const sent: number[] = [];
    bindArrayUpload(fake(sent, lost) as never);
    const t = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 2), 4, 4, 2);
    const done = queueArrayUpload(t);
    lost.value = true;
    uploadBudget.frame(1);
    pumpArrayUploads();
    await done;
    expect(sent).toEqual([]);
  });

  it('WebGLTextures nahraje všechny vrstvy do jedné textury a mipmapy spočítá až nakonec', async () => {
    const gpu = card();
    bindArrayUpload(gpu.renderer as never);
    const t = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 4), 4, 4, 4);
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    const key = t.mipmapsAutoUpdate;
    const done = queueArrayUpload(t);
    expect(t.mipmapsAutoUpdate).toBe(false);
    expect(t.version).toBe(0);
    pumpAll(4);
    await done;
    expect(t.mipmapsAutoUpdate).toBe(false);
    const filled = [...gpu.layers.values()].find((s) => s.size);
    expect(filled).toEqual(new Set([0, 1, 2, 3]));
    expect(gpu.log.filter((l) => l.startsWith('deleteTexture'))).toEqual([]);
    expect(gpu.log.filter((l) => l.startsWith('texStorage3D'))).toHaveLength(1);
    const mip = gpu.log.filter((l) => l.startsWith('generateMipmap'));
    expect(mip).toHaveLength(1);
    expect(mip[0]).not.toBe('generateMipmap tex 0');
    expect(gpu.bound()).toBe(0);
    expect(gpu.log.filter((l) => l.startsWith('texSubImage3D')).map((l) => l.slice(-1))).toEqual(['0', '1', '2', '3']);
    expect(key).toBe(true);
  });

  it('WebGLTextures po dokončení druhé zařazení texturu nesmaže', async () => {
    const gpu = card();
    bindArrayUpload(gpu.renderer as never);
    const raw = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 2), 4, 4, 2);
    raw.name = 'kura';
    const t = uploadOnce(raw);
    const first = queueArrayUpload(t);
    pumpAll(2);
    await first;
    expect(() => t.image.data).toThrow('kura');
    await queueArrayUpload(t);
    gpu.renderer.initTexture(t);
    expect(gpu.log.filter((l) => l.startsWith('deleteTexture'))).toEqual([]);
    expect([...gpu.layers.values()].find((s) => s.size)).toEqual(new Set([0, 1]));
  });
});

describe('chyba při nahrávání dvojice polí', () => {
  it.each(['barva', 'normály', 'mipmapy'])('odmítne celou dvojici, uvolní obě pole a další pokus uspěje (%s)', async (step) => {
    const gpu = card();
    const make = () => {
      const t = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 3), 4, 4, 3);
      t.generateMipmaps = true;
      return t;
    };
    const a = make(), b = make(), disposed: DataArrayTexture[] = [];
    for (const t of [a, b]) t.addEventListener('dispose', () => disposed.push(t));
    const init = gpu.renderer.initTexture;
    const gl = gpu.renderer.getContext(), mip = gl.generateMipmap;
    const error = new Error(step);
    if (step === 'mipmapy') gl.generateMipmap = () => { throw error; };
    else gpu.renderer.initTexture = t => {
      if (t === (step === 'barva' ? a : b) && t.layerUpdates.has(1)) throw error;
      init(t);
    };
    bindArrayUpload(gpu.renderer as never);
    const failed = queueArrayUpload(a, b);
    pumpAll(step === 'barva' ? 2 : step === 'normály' ? 4 : 3);
    await expect(failed).rejects.toBe(error);
    expect(disposed).toEqual([a, b]);
    expect(gpu.bound()).toBe(0);
    expect([...gpu.layers.values()].some(layers => layers.size)).toBe(false);

    gpu.renderer.initTexture = init;
    gl.generateMipmap = mip;
    const retry = queueArrayUpload(a, b);
    pumpAll(6, 10);
    await retry;
    expect([...gpu.layers.values()].filter(layers => layers.size).map(layers => [...layers])).toEqual([[0, 1, 2], [0, 1, 2]]);
  });
});
