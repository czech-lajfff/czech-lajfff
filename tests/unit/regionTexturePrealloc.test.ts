import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { inOwnFrame } from '../../src/airport/ownFrame';
import { Terrain } from '../../src/world/Terrain';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('textura okolí se alokuje až s okolím', () => {
  it('ve vlastním snímku a pokračuje až v dalším', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    const work = vi.fn(), done = vi.fn();
    void inOwnFrame(work, 10_000).then(done);
    await settle();
    expect(work).not.toHaveBeenCalled();
    frames.shift()!(0);
    await settle();
    expect(work).toHaveBeenCalledOnce();
    expect(done).not.toHaveBeenCalled();
    frames.shift()!(16);
    await settle();
    expect(done).toHaveBeenCalledOnce();
  });

  it('ve skryté kartě nezůstane viset', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const work = vi.fn(), done = vi.fn();
    void inOwnFrame(work, 250).then(done);
    await vi.advanceTimersByTimeAsync(500);
    expect(work).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });

  it('jen jednou', () => {
    const textures = new Map<unknown, { __webglTexture?: object }>();
    const gl = { generateMipmap: vi.fn(), TEXTURE_2D: 1 };
    const renderer = {
      properties: { get: (t: unknown) => textures.get(t) ?? textures.set(t, {}).get(t)! },
      getContext: () => gl, getRenderTarget: () => null, clearColor: vi.fn(),
      setRenderTarget: vi.fn((target: { texture: unknown } | null) => { if (target) textures.set(target.texture, { __webglTexture: {} }); }),
      state: { bindTexture: vi.fn() },
    };
    const terrain = Object.assign(Object.create(Terrain.prototype), { texCache: new Map(), maxAniso: 8 }) as Terrain;
    terrain.preallocRegionTexture(renderer as unknown as THREE.WebGLRenderer, 4096);
    terrain.preallocRegionTexture(renderer as unknown as THREE.WebGLRenderer, 4096);
    expect(renderer.clearColor).toHaveBeenCalledOnce();
    expect(gl.generateMipmap).toHaveBeenCalledOnce();
  });
});
