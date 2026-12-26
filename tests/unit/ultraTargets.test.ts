import { PerspectiveCamera, Vector2, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { expect, it } from 'vitest';
import { UltraPipeline } from '../../src/render/UltraPipeline';

it('zastínění, zrcadlení a opar střídají dva cíle bez čtení z právě zapisované textury', () => {
  let target: WebGLRenderTarget | null = null;
  const writes: string[] = [];
  const renderer = {
    info: { autoReset: true, render: { calls: 0 } },
    getDrawingBufferSize: () => new Vector2(2160, 1350),
    setRenderTarget: (next: WebGLRenderTarget | null) => { target = next; },
    render(mesh: { material: { uniforms: Record<string, { value: unknown }> } }) {
      if (!target) return;
      writes.push(target.texture.name);
      for (const u of Object.values(mesh.material.uniforms)) expect(u.value).not.toBe(target.texture);
    },
  };
  const pipeline = new UltraPipeline(renderer as unknown as WebGLRenderer);
  const camera = new PerspectiveCamera();
  expect(pipeline.describe().targets.filter(t => t.width === 2160)).toHaveLength(4);
  for (const ao of [1, 0]) for (const mirror of [true, false]) for (const air of [1, 0]) {
    Object.assign(pipeline.tuning, { ao, mirror, air, bloom: false });
    writes.length = 0;
    pipeline.compose(camera);
    expect(writes).toEqual([
      ...(ao ? ['ultra:mirrored', 'ultra:hdr', 'ultra:mirrored'] : []),
      'ultra:shaded', ...(mirror ? ['ultra:mirrored'] : []), ...(air ? ['ultra:hdr'] : []),
    ]);
  }
  pipeline.dispose();
});

it('vypnutí záře vrátí všech jedenáct cílů jednou při každém přechodu', () => {
  const renderer = { getDrawingBufferSize: () => new Vector2(2160, 1350) };
  const pipeline = new UltraPipeline(renderer as unknown as WebGLRenderer);
  const bloom = pipeline['bloom'];
  const targets = [bloom.renderTargetBright, ...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical];
  const released: WebGLRenderTarget[] = [];
  for (const target of targets) target.addEventListener('dispose', () => released.push(target));
  expect(targets).toHaveLength(11);
  for (let i = 0; i < 2; i++) {
    pipeline.setParts(['ao']);
    expect(released).toHaveLength(0);
    pipeline.setParts(['bloom']);
    pipeline.setParts(['bloom', 'air']);
    expect(released).toEqual(targets);
    released.length = 0;
  }
  pipeline.dispose();
});
