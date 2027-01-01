import { Color, DepthTexture, Matrix4, PerspectiveCamera, Vector2, Vector3, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { UltraPipeline, type AirFrame } from '../../src/render/UltraPipeline';
import { airLook } from '../../src/render/ultraAir';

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

it('vypnutí záře vrátí všech deset cílů jednou při každém přechodu', () => {
  const renderer = { getDrawingBufferSize: () => new Vector2(2160, 1350) };
  const pipeline = new UltraPipeline(renderer as unknown as WebGLRenderer);
  const bloom = pipeline['bloom'];
  const targets = [...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical];
  // výběr světlých míst sdílí cíl s první úrovní
  expect(bloom.renderTargetBright).toBe(bloom.renderTargetsVertical[0]);
  const released: WebGLRenderTarget[] = [];
  for (const target of targets) target.addEventListener('dispose', () => released.push(target));
  expect(targets).toHaveLength(10);
  let shared = 0;
  bloom.renderTargetsVertical[0].addEventListener('dispose', () => shared++);
  for (let i = 0; i < 2; i++) {
    pipeline.setParts(['ao']);
    expect(released).toHaveLength(0);
    pipeline.setParts(['bloom']);
    // opar dál kreslí do prvního cíle záře, ten proto zůstává
    expect(released).toHaveLength(9);
    expect(released).not.toContain(bloom.renderTargetsVertical[0]);
    pipeline.setParts(['bloom', 'air']);
    expect(released).toHaveLength(10);
    expect(new Set(released)).toEqual(new Set(targets));
    released.length = 0;
    pipeline.setParts([]);
    // opačné pořadí: se zapnutou září vypnutý opar nic neuvolní
    pipeline.setParts(['air']);
    expect(released).toHaveLength(0);
    pipeline.setParts(['air', 'bloom']);
    expect(released).toHaveLength(10);
    released.length = 0;
    pipeline.setParts([]);
    released.length = 0;
  }
  shared = 0;
  pipeline.dispose();
  expect(shared).toBe(1);
});

it('bez přímého světla v oparu (noc, déšť, sníh) se stínové mapy nečtou', () => {
  const pipeline = new UltraPipeline({ getDrawingBufferSize: () => new Vector2(16, 9) } as unknown as WebGLRenderer);
  const light = { shadow: { map: { depthTexture: new DepthTexture(1, 1) }, matrix: new Matrix4() } };
  const air: AirFrame = {
    look: airLook(30, 0), sunDir: new Vector3(0, 1, 0), sunLight: new Color(1, 1, 1), skyLight: new Color(), glow: new Color(), glowDir: new Vector3(),
    ground: 0, rain: 0, tunnel: 0, shadows: [light, light] as unknown as AirFrame['shadows'],
  };
  const uniforms = pipeline['airPass'].uniforms;
  const mapped = () => { pipeline.air = air; pipeline['setAir'](); return (uniforms.uAir.value as { w: number }).w; };
  expect(mapped()).toBe(1);
  air.sunLight.setScalar(0); // noc
  expect(mapped()).toBe(0);
  air.sunLight.setScalar(1);
  air.look = { ...air.look, shafts: 0 }; // déšť a sníh
  expect(mapped()).toBe(0);
  expect(uniforms.tShadow.value).toBeNull();
  pipeline.dispose();
});

it('opar se počítá v poloviční velikosti do cíle záře a do obrazu ho přenese druhý průchod', () => {
  let target: WebGLRenderTarget | null = null;
  const writes: string[] = [];
  const renderer = {
    info: { autoReset: true, render: { calls: 0 } }, autoClear: true,
    getDrawingBufferSize: () => new Vector2(2160, 1350), setRenderTarget: (next: WebGLRenderTarget | null) => { target = next; },
    render(mesh: { material: { uniforms: Record<string, { value: unknown }>; fragmentShader: string } }) {
      if (!target) return;
      writes.push(target.texture.name);
      // čtou se jen textury, které shader opravdu deklaruje
      for (const [name, u] of Object.entries(mesh.material.uniforms)) if (mesh.material.fragmentShader.includes(' ' + name)) expect(u.value).not.toBe(target.texture);
    },
  };
  const pipeline = new UltraPipeline(renderer as unknown as WebGLRenderer);
  Object.assign(pipeline.tuning, { ao: 0, mirror: false, bloom: false });
  pipeline.air = {
    look: airLook(30, 0), sunDir: new Vector3(0, 1, 0), sunLight: new Color(1, 1, 1), skyLight: new Color(), glow: new Color(), glowDir: new Vector3(),
    ground: 0, rain: 0, tunnel: 0, shadows: null,
  };
  pipeline.compose(new PerspectiveCamera());
  const half = pipeline['bloom'].renderTargetsVertical[0];
  expect([half.width, half.height]).toEqual([1080, 675]);
  expect(writes.slice(-2)).toEqual([half.texture.name, 'ultra:hdr']);
  pipeline.dispose();
});
