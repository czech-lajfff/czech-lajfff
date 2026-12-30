// Po delším vypnutí Ultra uvolní povrchy, stromy a ulice textury z karty; další zapnutí je složí nebo nahraje znovu.
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { ultraMode } from '../../src/render/ultraMode';
import { uploadOnce } from '../../src/render/uploadOnce';

const loadMock = vi.fn(async () => {
  const t = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
  t.name = 'ultra-surfaces-stack';
  return uploadOnce(t);
});
vi.mock('../../src/world/ultra/surfaceArrays', () => ({
  loadSurfaceStack: () => loadMock(),
}));

afterEach(() => { ultraMode.set(false); loadMock.mockClear(); });

it('společné pole země se uvolní až když ho nedrží žádný odběratel, další načtení složí nové', async () => {
  const { acquireGroundStack, groundUniform, releaseGroundStack } = await import('../../src/world/ultra/ultraGround');
  const first = await acquireGroundStack();
  let gone = false;
  first.texture.addEventListener('dispose', () => { gone = true; });
  ultraMode.set(true);
  releaseGroundStack();
  expect(gone).toBe(false);
  expect(groundUniform.value).toBe(first.texture);
  // Bez držitele se pole uvolní i při zapnuté Ultře.
  first.release();
  await Promise.resolve();
  expect(gone).toBe(true);
  expect(groundUniform.value).toBeNull();
  const again = await acquireGroundStack();
  expect(again.texture).not.toBe(first.texture);
  again.release();
  await Promise.resolve();
});

it('po uvolnění a znovuvytvoření pole země ukazují staré uniformy bez nového onBeforeCompile na novou texturu', async () => {
  const { groundStack, groundUniform, loadGroundKit, releaseGroundStack } = await import('../../src/world/ultra/ultraGround');
  const { loadBridgeSurface, loadCoverSurface } = await import('../../src/world/ultra/bridgeSurface');
  const { quayMaterial } = await import('../../src/world/ultra/quay');
  const makeShader = () => {
    const lib = THREE.ShaderLib.standard;
    return { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
  };
  ultraMode.set(true);
  const first = await groundStack();
  // Simulace prvního nahrání (uploadOnce zahodí CPU data).
  first.name = 'ultra-surfaces-stack';
  first.onUpdate?.(first);
  const kit = await loadGroundKit();
  const bridgeKit = await loadBridgeSurface();
  const coverKit = await loadCoverSurface();
  const bridgeSh = makeShader();
  bridgeSh.fragmentShader = bridgeSh.fragmentShader.replace('void main() {', 'float uSnowTop = 0.0; float bridgeKeep = 1.0; snowTop = uSnowTop * bridgeKeep; vec3 snowCol = vec3(0.84, 0.865, 0.91); void main() {');
  bridgeKit.patch(bridgeSh);
  const coverSh = makeShader();
  coverKit.patch(coverSh);
  const quayMat = quayMaterial(new THREE.MeshStandardMaterial(), groundUniform);
  const quaySh = makeShader();
  quaySh.fragmentShader = quaySh.fragmentShader.replace('void main() {', 'vec3 qSnow = vec3(0.84, 0.865, 0.91); void main() {');
  quayMat.onBeforeCompile(quaySh, null as unknown as THREE.WebGLRenderer);

  expect(kit.uniforms.uGnd.value).toBe(first);
  expect(bridgeSh.uniforms.uGnd.value).toBe(first);
  expect(coverSh.uniforms.uGnd.value).toBe(first);
  expect(quaySh.uniforms.uGnd.value).toBe(first);

  ultraMode.set(false);
  // Dokud ho drží některý odběratel, pole zůstane živé.
  releaseGroundStack();
  expect(groundUniform.value).toBe(first);
  kit.release();
  bridgeKit.release();
  expect(groundUniform.value).toBe(first);
  coverKit.release();
  expect(groundUniform.value).toBeNull();
  expect(kit.uniforms.uGnd.value).toBeNull();
  expect(bridgeSh.uniforms.uGnd.value).toBeNull();
  expect(coverSh.uniforms.uGnd.value).toBeNull();
  expect(quaySh.uniforms.uGnd.value).toBeNull();

  // Znovuzapnutí Ultra: onBeforeCompile se pro program v cache nevolá, ale uniform už musí ukazovat na novou texturu.
  ultraMode.set(true);
  const second = await groundStack();
  expect(second).not.toBe(first);
  expect(kit.uniforms.uGnd.value).toBe(second);
  expect(bridgeSh.uniforms.uGnd.value).toBe(second);
  expect(coverSh.uniforms.uGnd.value).toBe(second);
  expect(quaySh.uniforms.uGnd.value).toBe(second);
  // Stará textura se po uvolnění už nemá číst.
  expect(() => (first.image as { data: unknown }).data).toThrow(/ultra-surfaces-stack/);
});

it('vypnutí země a za 30 s celé Ultry neuvolní pole, dokud kit drží nábřeží (a obráceně)', async () => {
  const { groundUniform, loadGroundKit } = await import('../../src/world/ultra/ultraGround');
  const { loadBridgeSurface, loadCoverSurface } = await import('../../src/world/ultra/bridgeSurface');
  const { loadQuay } = await import('../../src/world/ultra/quay');
  const { UltraMode, KEEP_MS } = await import('../../src/render/ultraMode');
  const makeQuayMat = () => {
    const m = new THREE.MeshStandardMaterial();
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'vec3 qSnow = vec3(0.84, 0.865, 0.91); void main() {');
    };
    return m;
  };
  const scene = new THREE.Scene();

  // --- Pořadí 1: vypnout zem → za 30 s vypnout Ultra → za 120 s od vypnutí země unload země → zapnout jen vodu ---
  let now = 0;
  const mode1 = new UltraMode(() => now);
  const appliedWater: Array<THREE.Texture | null> = [];
  const waterLoad = vi.fn(() => loadQuay(makeQuayMat, undefined, scene));
  const unregister1 = [
    mode1.register({ name: 'země', part: 'ground', load: loadGroundKit, apply: () => {}, unload: (k) => k.release() }),
    mode1.register({ name: 'mosty', part: 'ground', load: loadBridgeSurface, apply: () => {}, unload: (k) => k.release() }),
    mode1.register({ name: 'kryt mostu', part: 'ground', load: loadCoverSurface, apply: () => {}, unload: (k) => k.release() }),
    mode1.register({ name: 'nábřeží', part: 'water', load: waterLoad, apply: () => { appliedWater.push(groundUniform.value); }, unload: (k) => { if (k) { k.mat.dispose(); k.release(); } } }),
  ];
  try {
    mode1.set(true);
    await mode1.settled();
    const first = groundUniform.value!;
    let disposed = 0;
    first.addEventListener('dispose', () => { disposed++; });
    expect(first).toBeTruthy();
    expect(appliedWater).toEqual([first]);

    // t = 10 s: vypnout jen zem; t = 40 s: vypnout celou Ultra
    now = 10_000; mode1.set(true, ['ground']);
    now = 40_000; mode1.set(false);
    // t = 130 s: 120 s od vypnutí země (jen 90 s od vypnutí vody) → unload země, mostů i krytu
    now = 10_000 + KEEP_MS;
    mode1.update();
    await Promise.resolve();
    expect(disposed).toBe(0);
    expect(groundUniform.value).toBe(first);

    // t = 135 s: zapnout Ultra jen s vodou → nábřeží použije uložený kit bez nového loadQuay
    now = 135_000;
    mode1.set(true, ['ground']);
    expect(waterLoad).toHaveBeenCalledTimes(1);
    expect(appliedWater).toEqual([first, first]);
    expect(groundUniform.value).toBe(first);

    // Úplné vypnutí a vypršení KEEP_MS i pro nábřeží → teprve teď se pole uvolní.
    mode1.set(false);
    now += KEEP_MS;
    mode1.update();
    await Promise.resolve();
    expect(groundUniform.value).toBeNull();
    expect(disposed).toBe(1);
  } finally {
    for (const u of unregister1) u();
  }

  // --- Pořadí 2: vypnout vodu → za 30 s vypnout Ultra → za 120 s od vypnutí vody unload nábřeží → zapnout jen zem ---
  now = 0;
  const mode2 = new UltraMode(() => now);
  const appliedGround: Array<THREE.Texture | null> = [];
  const groundLoad = vi.fn(loadGroundKit);
  const bridgeLoad = vi.fn(loadBridgeSurface);
  const coverLoad = vi.fn(loadCoverSurface);
  const unregister2 = [
    mode2.register({ name: 'země', part: 'ground', load: groundLoad, apply: () => { appliedGround.push(groundUniform.value); }, unload: (k) => k.release() }),
    mode2.register({ name: 'mosty', part: 'ground', load: bridgeLoad, apply: () => {}, unload: (k) => k.release() }),
    mode2.register({ name: 'kryt mostu', part: 'ground', load: coverLoad, apply: () => {}, unload: (k) => k.release() }),
    mode2.register({ name: 'nábřeží', part: 'water', load: () => loadQuay(makeQuayMat, undefined, scene), apply: () => {}, unload: (k) => { if (k) { k.mat.dispose(); k.release(); } } }),
  ];
  try {
    mode2.set(true);
    await mode2.settled();
    const second = groundUniform.value!;
    let disposed = 0;
    second.addEventListener('dispose', () => { disposed++; });
    expect(appliedGround).toEqual([second]);

    now = 10_000; mode2.set(true, ['water']);
    now = 40_000; mode2.set(false);
    // t = 130 s: 120 s od vypnutí vody → unload nábřeží; země/mosty/kryt ještě drží
    now = 10_000 + KEEP_MS;
    mode2.update();
    await Promise.resolve();
    expect(disposed).toBe(0);
    expect(groundUniform.value).toBe(second);

    now = 135_000;
    mode2.set(true, ['water']);
    expect(groundLoad).toHaveBeenCalledTimes(1);
    expect(bridgeLoad).toHaveBeenCalledTimes(1);
    expect(coverLoad).toHaveBeenCalledTimes(1);
    expect(appliedGround).toEqual([second, second]);
    expect(groundUniform.value).toBe(second);

    mode2.set(false);
    now += KEEP_MS;
    mode2.update();
    await Promise.resolve();
    expect(groundUniform.value).toBeNull();
    expect(disposed).toBe(1);
  } finally {
    for (const u of unregister2) u();
  }
});

it('neúspěšné loadGroundKit nezamkne společné pole země', async () => {
  const { groundStack, groundUniform, loadGroundKit, releaseGroundStack } = await import('../../src/world/ultra/ultraGround');
  ultraMode.set(false);
  releaseGroundStack();
  await Promise.resolve();
  loadMock.mockRejectedValueOnce(new Error('síťová chyba'));
  await expect(loadGroundKit()).rejects.toThrow('síťová chyba');
  const tex = await groundStack();
  let disposed = 0;
  tex.addEventListener('dispose', () => { disposed++; });
  releaseGroundStack();
  await Promise.resolve();
  expect(groundUniform.value).toBeNull();
  expect(disposed).toBe(1);
});

it('loadQuay při selhání stahování chybu propustí, uvolní držení a UltraMode pokus opakuje až po backoffu', async () => {
  const { groundUniform } = await import('../../src/world/ultra/ultraGround');
  const { loadQuay } = await import('../../src/world/ultra/quay');
  const { UltraMode } = await import('../../src/render/ultraMode');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const makeMat = () => {
    const m = new THREE.MeshStandardMaterial();
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'vec3 qSnow = vec3(0.84, 0.865, 0.91); void main() {');
    };
    return m;
  };
  let now = 0;
  const mode = new UltraMode(() => now);
  const applied = vi.fn();
  loadMock.mockRejectedValueOnce(new Error('výpadek sítě'));
  const load = vi.fn(() => loadQuay(makeMat, undefined, new THREE.Scene()));
  let off: (() => void) | undefined;
  try {
    off = mode.register({ name: 'nábřeží', part: 'water', load, apply: (k) => { if (k) applied(k); }, unload: (k) => { if (k) { k.mat.dispose(); k.release(); } } });
    mode.set(true, ['ground']);
    await mode.settled();
    expect(load).toHaveBeenCalledTimes(1);
    expect(applied).not.toHaveBeenCalled();
    expect(groundUniform.value).toBeNull();
    now = 1_999; mode.update();
    expect(load).toHaveBeenCalledTimes(1);
    now = 2_000; mode.update();
    await mode.settled();
    expect(load).toHaveBeenCalledTimes(2);
    expect(applied).toHaveBeenCalledTimes(1);
  } finally {
    off?.();
    warn.mockRestore();
    mode.set(false);
  }
});

it('loadQuay při pending uvolní pole i materiál, po čekání zkusí překlad znovu a při úspěchu se nasadí', async () => {
  vi.resetModules();
  const prepare = await import('../../src/world/ultra/prepare');
  const spy = vi.spyOn(prepare, 'prepareUltraStatus')
    .mockResolvedValueOnce('pending')
    .mockResolvedValueOnce('linked');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { groundUniform } = await import('../../src/world/ultra/ultraGround');
  const { loadQuay } = await import('../../src/world/ultra/quay');
  const { UltraMode } = await import('../../src/render/ultraMode');
  const makeMat = () => {
    const m = new THREE.MeshStandardMaterial();
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'vec3 qSnow = vec3(0.84, 0.865, 0.91); void main() {');
    };
    return m;
  };
  let disposed = 0;
  let matDisposed = 0;
  const made: THREE.MeshStandardMaterial[] = [];
  const wrappedMake = () => {
    const m = makeMat();
    m.addEventListener('dispose', () => { matDisposed++; });
    made.push(m);
    return m;
  };
  loadMock.mockImplementationOnce(async () => {
    const t = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
    t.name = 'ultra-surfaces-stack';
    t.addEventListener('dispose', () => { disposed++; });
    return uploadOnce(t);
  });
  let now = 0;
  const mode = new UltraMode(() => now);
  const applied = vi.fn();
  const load = vi.fn(() => loadQuay(wrappedMake, undefined, new THREE.Scene()));
  let off: (() => void) | undefined;
  try {
    off = mode.register({ name: 'nábřeží', part: 'water', load, apply: (k) => { if (k) applied(k); }, unload: (k) => { if (k) { k.mat.dispose(); k.release(); } } });
    mode.set(true, ['ground']);
    await mode.settled();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(applied).not.toHaveBeenCalled();
    expect(made).toHaveLength(1);
    expect(matDisposed).toBe(1);
    await Promise.resolve();
    expect(disposed).toBe(1);
    expect(groundUniform.value).toBeNull();

    // Před vypršením backoffu (2 s) žádný další pokus.
    now = 1_999; mode.update();
    expect(spy).toHaveBeenCalledTimes(1);

    // Po backoffu se pokus zopakuje a při linked se nábřeží nasadí.
    now = 2_000; mode.update();
    await mode.settled();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(applied).toHaveBeenCalledTimes(1);
    expect(groundUniform.value).not.toBeNull();
  } finally {
    off?.();
    spy.mockRestore();
    warn.mockRestore();
    mode.set(false);
  }
});

it('loadQuay při failed (voda zapnutá, zem vypnutá) provede jediný překlad, uvolní pole a už se neopakuje', async () => {
  vi.resetModules();
  const prepare = await import('../../src/world/ultra/prepare');
  const spy = vi.spyOn(prepare, 'prepareUltraStatus').mockResolvedValue('failed');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { groundUniform } = await import('../../src/world/ultra/ultraGround');
  const { loadQuay } = await import('../../src/world/ultra/quay');
  const { KEEP_MS, UltraMode } = await import('../../src/render/ultraMode');
  const makeMat = () => {
    const m = new THREE.MeshStandardMaterial();
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'vec3 qSnow = vec3(0.84, 0.865, 0.91); void main() {');
    };
    return m;
  };
  let disposed = 0;
  let matDisposed = 0;
  const made: THREE.MeshStandardMaterial[] = [];
  const wrappedMake = () => {
    const m = makeMat();
    m.addEventListener('dispose', () => { matDisposed++; });
    made.push(m);
    return m;
  };
  loadMock.mockImplementationOnce(async () => {
    const t = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
    t.name = 'ultra-surfaces-stack';
    t.addEventListener('dispose', () => { disposed++; });
    return uploadOnce(t);
  });
  let now = 0;
  const mode = new UltraMode(() => now);
  const applied = vi.fn();
  const load = vi.fn(() => loadQuay(wrappedMake, undefined, new THREE.Scene()));
  let off: (() => void) | undefined;
  try {
    off = mode.register({ name: 'nábřeží', part: 'water', load, apply: (k) => { if (k) applied(k); }, unload: (k) => { if (k) { k.mat.dispose(); k.release(); } } });
    mode.set(true, ['ground']);
    await mode.settled();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(applied).not.toHaveBeenCalled();
    expect(made).toHaveLength(1);
    expect(matDisposed).toBe(1);
    // Pole bez držitele se uvolní hned, i když je voda stále zapnutá.
    await Promise.resolve();
    expect(disposed).toBe(1);
    expect(groundUniform.value).toBeNull();

    // Žádné další překlady po 2 až 60 s.
    for (const dt of [2_000, 10_000, 60_000]) { now += dt; mode.update(); await mode.settled(); }
    expect(spy).toHaveBeenCalledTimes(1);
    expect(loadMock).toHaveBeenCalledTimes(1);

    // Ani po vypnutí Ultra, uplynutí KEEP_MS a opětovném zapnutí Ultra žádný další překlad.
    mode.set(false);
    now += KEEP_MS + 1;
    mode.update();
    mode.set(true, ['ground']);
    await mode.settled();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(loadMock).toHaveBeenCalledTimes(1);
    expect(applied).not.toHaveBeenCalled();
    expect(groundUniform.value).toBeNull();
  } finally {
    off?.();
    spy.mockRestore();
    warn.mockRestore();
    mode.set(false);
  }
});

it('giveUpGround uvolní držení země hned, pole ale zůstane dokud ho drží jiný odběratel', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { groundUniform, releaseGroundStack } = await import('../../src/world/ultra/ultraGround');
  const { loadBridgeSurface } = await import('../../src/world/ultra/bridgeSurface');
  const { giveUpGround, ultraGround } = await import('../../src/world/ultra/groundPatch');
  const mat = new THREE.MeshStandardMaterial();
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'vec2 duv = vec2(0.0); float dw = 0.0; vec4 gcol = vec4(0.0); vec3 nFine = vec3(0.0); vec3 flower = vec3(0.0); float bed = 0.0; int materialId = 0; void main() {')
      .replace('#include <roughnessmap_fragment>', 'texture2D(uSurfaceAtlas, surfaceAtlasUv(slot, world, tileSize)).rgb\n#include <roughnessmap_fragment>');
  };
  ultraGround(mat, () => undefined, () => null);
  const bridge = await loadBridgeSurface();
  try {
    ultraMode.set(true);
    await ultraMode.settled();
    const tex = groundUniform.value!;
    let disposed = 0;
    tex.addEventListener('dispose', () => { disposed++; });
    expect(tex).toBeTruthy();

    // giveUpGround uvolní token země, mosty ale pole dál drží.
    giveUpGround();
    ultraMode.set(false);
    releaseGroundStack();
    await Promise.resolve();
    expect(disposed).toBe(0);
    expect(groundUniform.value).toBe(tex);

    // Jakmile uvolní i mosty, pole se okamžitě uvolní.
    bridge.release();
    await Promise.resolve();
    expect(groundUniform.value).toBeNull();
    expect(disposed).toBe(1);
  } finally {
    bridge.release();
    warn.mockRestore();
  }
});

it('opožděné dokončení starého načtení pole země po releaseGroundStack nepřepíše novou texturu', async () => {
  const { groundStack, groundUniform, releaseGroundStack } = await import('../../src/world/ultra/ultraGround');
  ultraMode.set(false);
  releaseGroundStack();
  await Promise.resolve();
  let resolveOld!: (t: THREE.DataArrayTexture) => void;
  let resolveNew!: (t: THREE.DataArrayTexture) => void;
  const oldTex = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
  const newTex = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
  let oldDisposed = false;
  oldTex.addEventListener('dispose', () => { oldDisposed = true; });
  loadMock
    .mockImplementationOnce(() => new Promise((r) => { resolveOld = r; }))
    .mockImplementationOnce(() => new Promise((r) => { resolveNew = r; }));

  const pOld = groundStack();
  ultraMode.set(false);
  releaseGroundStack();
  const pNew = groundStack();
  resolveNew(newTex);
  await pNew;
  expect(groundUniform.value).toBe(newTex);
  resolveOld(oldTex);
  await pOld;
  await Promise.resolve();
  expect(oldDisposed).toBe(true);
  expect(groundUniform.value).toBe(newTex);
});

it('textury ulice zůstanou v paměti a po uvolnění se jen znovu nahrají, nic se nestahuje', async () => {
  const loaded: THREE.Texture[] = [];
  vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(async () => {
    const t = new THREE.Texture<HTMLImageElement>();
    loaded.push(t);
    return t;
  });
  const { ultraTexture, releaseUltraTextures } = await import('../../src/city/ultra/ultraTextures');
  const a = await ultraTexture('prkna', true, true);
  let gone = 0;
  a.addEventListener('dispose', () => { gone++; });
  ultraMode.set(true);
  releaseUltraTextures();
  expect(gone).toBe(0);
  ultraMode.set(false);
  releaseUltraTextures();
  await Promise.resolve();
  expect(gone).toBe(1);
  const b = await ultraTexture('prkna', true, true);
  expect(b).toBe(a);
  expect(loaded).toHaveLength(1);
  vi.restoreAllMocks();
});
