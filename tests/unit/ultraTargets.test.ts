import { PerspectiveCamera, Vector2, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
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

it('za sucha se průchod odrazů vynechá, po prvním snímku je ale jeho shader připravený', () => {
  let target: WebGLRenderTarget | null = null;
  const writes: string[] = [], drawn: string[] = [];
  const renderer = {
    info: { autoReset: true, render: { calls: 0 } }, autoClear: true,
    getDrawingBufferSize: () => new Vector2(2160, 1350), getClearColor: () => {}, getClearAlpha: () => 1, setClearColor: () => {}, clear: () => {},
    setRenderTarget: (next: WebGLRenderTarget | null) => { target = next; },
    render(mesh: { material: { visible: boolean; uniforms: Record<string, { value: unknown }> } }) {
      if (!mesh.material.visible) return; // stejně jako three.js
      drawn.push(target?.texture.name ?? 'plátno');
      if (target) writes.push(target.texture.name);
      else expect([mesh.material.uniforms.uBloom.value, (mesh.material.uniforms.tBloom.value as { name: string } | null)?.name]).toEqual(pipeline.tuning.bloom ? [1, 'UnrealBloomPass.h0'] : [0, undefined]);
    },
  };
  const pipeline = new UltraPipeline(renderer as unknown as WebGLRenderer), camera = new PerspectiveCamera();
  Object.assign(pipeline.tuning, { ao: 0, mirror: true, air: 1, bloom: false });
  const frame = (reflective: boolean) => { writes.length = drawn.length = 0; pipeline.reflective = reflective; pipeline.compose(camera); return [...writes]; };
  expect(frame(false)).toEqual(['ultra:shaded', 'ultra:mirrored', 'ultra:hdr']);
  expect(frame(false)).toEqual(['ultra:shaded', 'ultra:hdr']);
  expect(frame(true)).toEqual(['ultra:shaded', 'ultra:mirrored', 'ultra:hdr']);
  pipeline.tuning.air = 0;
  expect(frame(false)).toEqual(['ultra:shaded', 'ultra:mirrored']);
  // záře se do obrazu v plné velikosti nekreslí, přičte ji výstup
  Object.assign(pipeline.tuning, { air: 1, bloom: true });
  frame(false);
  expect(drawn.filter((name) => name.startsWith('ultra:'))).toEqual(['ultra:shaded', 'ultra:hdr']);
  expect(drawn.filter((name) => name.startsWith('UnrealBloomPass'))).toHaveLength(12);
  expect(drawn.at(-1)).toBe('plátno');
  pipeline.dispose();
});

it('zápornou alfu (podíl odrazu) zapisuje jen zem a led, které hlásí SceneView.reflective', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))
    .filter((f) => /gl_FragColor(\.a)?\s*=[^;]*-\s*16\.0/.test(readFileSync(join('src', f), 'utf8')));
  expect(files.sort()).toEqual(['attractions/rinkIce.ts', 'city/Weather.ts']);
  expect(readFileSync('src/city/Weather.ts', 'utf8')).toContain('if (wetMask > 0.001) {');
  expect(readFileSync('src/core/Game.ts', 'utf8')).toContain('this.view.reflective = () => uWet.value > 0.001 || rinks.some((rink) => rink.iceVisible);');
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
