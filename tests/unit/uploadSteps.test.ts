import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StepRunner, type Steps } from '../../src/city/ultra/ultraMarket';
import { inSlices, releaseParts, uploadParts } from '../../src/core/gradualBatch';
import { FRAME_BYTES, SLOW_FRAME_BYTES, UploadBudget, uploadBudget } from '../../src/core/uploadBudget';
import { isReleased, releaseGeometryAfterUpload } from '../../src/render/releaseBatch';
import { uploadSteps } from '../../src/render/uploadSteps';

/** náhrada vykreslovače: buffery nahrává stejným pořadím volání jako WebGLAttributes v three.js */
function fakeRenderer(sent: (bytes: number) => void = () => {}, texture: () => void = () => {}) {
  const buffers = new Map<THREE.BufferAttribute, { data: Uint8Array; version: number }>();
  let made: Uint8Array | null = null, largest = 0;
  const gl = { fenceSync: () => null, bufferData(_target: number, data: ArrayBufferView | number) { made = typeof data === 'number' ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice(); if (typeof data !== 'number') { largest = Math.max(largest, data.byteLength); sent(data.byteLength); } } };
  const update = (a: THREE.BufferAttribute) => {
    const known = buffers.get(a);
    if (!known) { gl.bufferData(0, a.array as unknown as ArrayBufferView); a.onUploadCallback(); buffers.set(a, { data: made!, version: a.version }); return; }
    if (known.version >= a.version) return;
    const bytes = a.array.BYTES_PER_ELEMENT;
    for (const r of a.updateRanges.length ? a.updateRanges : [{ start: 0, count: a.array.length }]) { known.data.set(new Uint8Array(a.array.buffer, a.array.byteOffset + r.start * bytes, r.count * bytes), r.start * bytes); largest = Math.max(largest, r.count * bytes); sent(r.count * bytes); }
    a.clearUpdateRanges(); known.version = a.version;
    a.onUploadCallback(); // three.js ho volá i po částečném nahrání
  };
  const renderer = {
    getContext: () => gl, initTexture: texture, getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, setRenderTarget() {}, compileAsync: async () => {},
    render(scene: THREE.Scene) {
      const mesh = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      for (const a of Object.values(mesh.geometry.attributes)) update(a as THREE.BufferAttribute);
      if (mesh.material.visible && mesh.geometry.index) update(mesh.geometry.index);
    },
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, gl, buffers, largest: () => largest };
}

let at = 1;

describe('nahrání geometrie po dílech', () => {
  it('velký buffer se nahraje celý po dílech a o nahrání se dozví až po posledním', () => {
    const f = fakeRenderer(), before = f.gl.bufferData, big = new THREE.BufferAttribute(new Float32Array(600_000).map((_, i) => i), 3), small = new THREE.BufferAttribute(new Float32Array(300).fill(2), 1), index = new THREE.BufferAttribute(new Uint32Array(400_001).map((_, i) => i * 3), 1);
    const want = [big, small, index].map((a) => new Uint8Array(a.array.buffer.slice(0) as ArrayBuffer));
    const released: number[] = [];
    let step = 0;
    // stejné uvolnění pole po nahrání, jaké dělá úspora paměti
    for (const a of [big, small, index]) a.onUpload(function (this: THREE.BufferAttribute) { released.push(step); this.array = new Float32Array(0); });
    const g = new THREE.BufferGeometry().setAttribute('position', big).setAttribute('extra', small).setIndex(index);
    for (const wait of uploadSteps(f.renderer, [g])) { step++; if (wait) uploadBudget.frame(++at); }
    [big, small, index].forEach((a, i) => expect(Buffer.compare(Buffer.from(f.buffers.get(a)!.data), Buffer.from(want[i]))).toBe(0));
    expect(released).toHaveLength(3);
    expect(f.largest()).toBeLessThanOrEqual(512 * 1024);
    expect(f.gl.bufferData).toBe(before);
  });

  it('po přerušení uprostřed nahraje příští kreslení celý buffer', () => {
    const f = fakeRenderer(), big = new THREE.BufferAttribute(new Float32Array(600_000).map((_, i) => i), 3), want = Buffer.from(big.array.buffer.slice(0) as ArrayBuffer);
    const g = new THREE.BufferGeometry().setAttribute('position', big), steps = uploadSteps(f.renderer, [g]);
    for (let i = 0; i < 6; i++) if (steps.next().value) uploadBudget.frame(++at);
    steps.return();
    expect(Buffer.compare(Buffer.from(f.buffers.get(big)!.data), want)).not.toBe(0);
    const scene = new THREE.Scene().add(new THREE.Mesh(g, new THREE.MeshBasicMaterial()));
    f.renderer.render(scene, new THREE.Camera());
    expect(Buffer.compare(Buffer.from(f.buffers.get(big)!.data), want)).toBe(0);
  });

  it.each(['s rozsahem', 'bez rozsahů'])('zápis do už nahraného místa během nahrávání se neztratí (%s)', (how) => {
    const f = fakeRenderer(), big = new THREE.BufferAttribute(new Float32Array(600_000), 1);
    let steps = 0;
    for (const wait of uploadSteps(f.renderer, [new THREE.BufferGeometry().setAttribute('position', big)])) {
      if (wait) uploadBudget.frame(++at);
      // po několika dílech přepíše začátek pole někdo jiný (streaming do BatchedMesh)
      if (++steps === 8) { (big.array as Float32Array)[0] = 7; if (how === 's rozsahem') big.addUpdateRange(0, 1); big.needsUpdate = true; }
    }
    expect(steps).toBeGreaterThan(8);
    expect(new Float32Array(f.buffers.get(big)!.data.buffer)[0]).toBe(7);
  });

  it('atribut společný dvěma geometriím se nahraje jednou, i když ho první z nich uvolní', () => {
    const f = fakeRenderer(), shared = new THREE.BufferAttribute(new Float32Array(600_000).map((_, i) => i), 3), want = Buffer.from(shared.array.buffer.slice(0) as ArrayBuffer);
    const own = [1, 2].map((v) => new THREE.BufferAttribute(new Float32Array(200_000).fill(v), 1));
    const geometries = own.map((a) => { const g = new THREE.BufferGeometry().setAttribute('position', shared).setAttribute('extra', a); g.computeBoundingSphere(); releaseGeometryAfterUpload(g, 'zkouška'); return g; });
    for (const wait of uploadSteps(f.renderer, geometries)) if (wait) uploadBudget.frame(++at);
    expect([shared, ...own].every(isReleased)).toBe(true);
    expect(Buffer.compare(Buffer.from(f.buffers.get(shared)!.data), want)).toBe(0);
    own.forEach((a, i) => expect(new Float32Array(f.buffers.get(a)!.data.buffer)[199_999]).toBe(i + 1));
  });
});

// Kolik práce se vejde do snímku a mezi snímky, rozhodují hodiny a časovače. Obojí je řízené, výsledek nezávisí na vytížení stroje.
describe('dvě nahrávání najednou', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const MB = 1 << 20;
  /** trh přes StepRunner a dávka vozů přes inSlices nad stejnými snímky; `frames[i]` = bajty v i-tém snímku; každý dotaz na hodiny je posune o `cost` ms */
  function setup(cost = 0) {
    const frames: { market: number; cars: number; textures: number }[] = [], canvas = new EventTarget();
    let queue: ((at: number) => void)[] = [], alive = new Set<object>(), deleted: object[] = [], now = { market: 0, cars: 0, textures: 0 };
    let spent = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => at + (spent += cost));
    vi.stubGlobal('requestAnimationFrame', (f: (at: number) => void) => queue.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => { queue = []; });
    const f = fakeRenderer((n) => { now.market += n; }, () => { now.textures++; });
    const gl = Object.assign(new Proxy({}, { get: (t: Record<string, unknown>, k: string) => t[k] ?? (() => null) }), {
      canvas, FLOAT: 1, UNSIGNED_INT: 2, isContextLost: () => false, createBuffer: () => { const b = {}; alive.add(b); return b; }, deleteBuffer: (b: object) => { deleted.push(b); alive.delete(b); }, bufferSubData: (_t: number, _at: number, a: Float32Array, _from: number, n: number) => { now.cars += n * a.BYTES_PER_ELEMENT; },
    }) as unknown as WebGL2RenderingContext;
    const own = f.buffers;
    const attribute = (bytes: number) => new THREE.BufferAttribute(new Float32Array(bytes / 4), 1), geometry = (bytes: number) => new THREE.BufferGeometry().setAttribute('position', attribute(bytes)).setIndex(new THREE.BufferAttribute(new Uint32Array(300), 1));
    const runner = new StepRunner(), done = { market: false, cars: false }, errors: unknown[] = [];
    const market = (bytes: number, textures = 0): Steps => uploadSteps(f.renderer, [geometry(bytes)], Array.from({ length: textures }, () => new THREE.Texture()));
    const startMarket = (steps: Steps) => runner.run(steps, () => { done.market = true; });
    const startCars = (bytes: number, live?: () => boolean, g = geometry(bytes)) => { void inSlices(uploadParts(gl, g), undefined, undefined, live).then(() => { done.cars = true; }, (e) => errors.push(e)); return g; };
    const total = (k: 'market' | 'cars') => frames.reduce((a, x) => a + x[k], 0);
    /** snímky, dokud platí `more`; zaseknuté nahrávání test ukončí chybou */
    const play = async (more: () => boolean, gap = 16) => {
      for (let i = 0; more(); i++) {
        if (i > 200) throw new Error('nahrávání uvázlo');
        now = { market: 0, cars: 0, textures: 0 };
        const run = queue; queue = []; at += gap; spent = 0;
        for (const q of run) q(at);
        await vi.advanceTimersByTimeAsync(6); // práce mezi snímky: dávka vozů a dotazy na kartu
        frames.push(now);
      }
    };
    return { alive, deleted, own, frames, canvas, runner, done, errors, market, startMarket, startCars, total, play };
  }

  it('součet za snímek nepřekročí 2 MB, textura jde sama a dojde všechno', async () => {
    const s = setup();
    s.startCars(9 * MB); s.startMarket(s.market(7 * MB, 3));
    await s.play(() => !s.done.market || !s.done.cars);
    expect(s.errors).toEqual([]);
    for (const x of s.frames) {
      expect(x.market + x.cars).toBeLessThanOrEqual(FRAME_BYTES);
      if (x.textures) expect(x).toEqual({ market: 0, cars: 0, textures: 1 });
    }
    expect(s.frames.some((x) => x.market + x.cars === FRAME_BYTES)).toBe(true);
    expect(s.total('cars')).toBe(9 * MB + 1200);
    expect(s.total('market')).toBeGreaterThanOrEqual(7 * MB + 1200);
    expect(s.frames.reduce((a, x) => a + x.textures, 0)).toBe(3);
  });

  it('v dlouhých snímcích (softwarové vykreslení) jde víc dat najednou, po návratu plynulosti zase 2 MB', async () => {
    const s = setup();
    s.startCars(24 * MB); s.startCars(24 * MB); s.startMarket(s.market(8 * MB, 2));
    await s.play(() => s.total('cars') < 24 * MB, 1500);
    const slow = s.frames.length;
    expect(s.total('cars') + s.total('market')).toBeGreaterThan(3 * FRAME_BYTES * slow / 2);
    for (const x of s.frames) expect(x.market + x.cars).toBeLessThanOrEqual(SLOW_FRAME_BYTES);
    await s.play(() => !s.done.market || !s.done.cars);
    // první plynulý snímek ještě může dojet s větším rozpočtem
    for (const x of s.frames.slice(slow + 1)) expect(x.market + x.cars).toBeLessThanOrEqual(FRAME_BYTES);
    expect(s.errors).toEqual([]); expect(s.frames.reduce((a, x) => a + x.textures, 0)).toBe(2);
  });

  it('jediné zadrhnutí rozpočet nezvětší', () => {
    const b = new UploadBudget(), limits: number[] = [];
    for (const t of [0, 16, 900, 916, 1800, 2700, 3600, 3616]) { b.frame(t); limits.push(b.limit); }
    expect(limits.map((l) => l === SLOW_FRAME_BYTES)).toEqual([false, false, false, false, false, false, true, false]);
    // náhradní časovač mezi dlouhými snímky je nezkrátí, jen pustí další data
    for (const t of [4600, 5600, 6600]) { b.tick(t - 20); expect(b.takeAll()).toBe(true); b.frame(t); }
    expect(b.limit).toBe(SLOW_FRAME_BYTES); expect(b.slow).toBe(984);
  });

  it('řídká hlášení při plynulých snímcích rozpočet nezvětší, hlásí-li smyčka hry každý snímek', () => {
    const run = (loop: boolean) => {
      const b = new UploadBudget();
      // nahrávání se ozve jen jednou za 20 snímků (320 ms), hra kreslí plynule po 16 ms
      for (let i = 0; i <= 80; i++) { if (loop) b.frame(i * 16); if (i % 20 === 0) b.frame(i * 16); }
      return b.limit;
    };
    expect(run(false)).toBe(SLOW_FRAME_BYTES);
    expect(run(true)).toBe(FRAME_BYTES);
    // druhé hlášení téhož snímku rozpočet znovu neotevře
    const b = new UploadBudget(); b.frame(16); expect(b.takeAll()).toBe(true); b.frame(16); expect(b.take(1)).toBe(false);
    expect(readFileSync('src/core/Game.ts', 'utf8')).toMatch(/this\.lastFrameAt = rafTime;[^;]*uploadBudget\.frame\(rafTime\);/);
  });

  it('vypnutí vozů uprostřed nahrávání nezdrží trh ani druhou dávku a smaže jen jejich buffery', async () => {
    const s = setup(); let on = true;
    // první dávku vypne `live`, druhá (MHD) a trh jedou dál
    s.startCars(40 * MB, () => on);
    await s.play(() => s.total('cars') < 2 * MB);
    const [first] = s.alive, mhd = s.startCars(6 * MB); s.startMarket(s.market(5 * MB, 1));
    await s.play(() => s.total('market') < MB);
    on = false; s.done.cars = false;
    // zrušená dávka se ozve v nejbližším snímku
    await s.play(() => !s.done.cars);
    s.done.cars = false;
    expect(s.deleted).toContain(first);
    const from = s.frames.length, sent = s.total('market') + s.total('cars');
    await s.play(() => !s.done.market || !s.done.cars);
    // od vypnutí se rozpočet využívá skoro celý, nikdo na zrušenou dávku nečeká
    expect((s.total('market') + s.total('cars') - sent) / MB / (s.frames.length - from)).toBeGreaterThan(0.5);
    for (const x of s.frames) expect(x.market + x.cars).toBeLessThanOrEqual(FRAME_BYTES);
    expect(s.alive.size).toBe(2); // poloha a index druhé dávky
    // vypnutí i hotové dávky uvolní jen její dva buffery, data trhu zůstanou celá
    const parts = [...s.own.values()].map((b) => b.data.byteLength);
    releaseParts(mhd);
    expect(s.alive.size).toBe(0); expect(s.errors).toEqual([]);
    expect([...s.own.values()].map((b) => b.data.byteLength)).toEqual(parts);
    expect(s.own.size).toBe(3);
  });

  it('když vozy skončí ztrátou kontextu, trh se dokončí', async () => {
    const s = setup();
    s.startCars(40 * MB); s.startMarket(s.market(5 * MB, 1));
    await s.play(() => s.total('cars') < 2 * MB);
    s.canvas.dispatchEvent(new Event('webglcontextlost'));
    await s.play(() => !s.done.market);
    expect(s.total('cars')).toBeLessThan(40 * MB);
  });

  // 0 ms: do snímku se vejde vše, co dovolí rozpočet; 10 ms: čas snímku vyčerpá každý krok (vytížený stroj)
  it.each([0, 10])('když trh skončí chybou nebo vypnutím Ultra, vozy se dokončí (krok práce %i ms)', async (cost) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const end of ['chyba', 'vypnuto'] as const) {
      const s = setup(cost), steps = s.market(40 * MB);
      s.startMarket(end === 'chyba' ? (function* (): Steps { for (const x of steps) { yield x; if (s.total('market') > 3 * MB) throw new Error('trh'); } })() : steps);
      s.startCars(24 * MB);
      await s.play(() => s.total('market') < 3 * MB);
      if (end === 'vypnuto') s.runner.pause(); else await s.play(() => !quiet.mock.calls.length);
      // trh skončil dřív než vozy, jinak by test nic neověřil
      expect(s.done.cars).toBe(false);
      await s.play(() => !s.done.cars);
      expect(s.done.market).toBe(false);
      for (const x of s.frames) expect(x.market + x.cars).toBeLessThanOrEqual(FRAME_BYTES);
      if (end === 'vypnuto') { s.startMarket(steps); const was = s.total('market'); await s.play(() => s.total('market') < was + MB); } // další zapnutí naváže
    }
    expect(quiet).toHaveBeenCalledTimes(1);
    quiet.mockRestore();
  });
});

describe('program pomocného materiálu', () => {
  /** jako three.js: program vznikne s prvním viditelným materiálem a zanikne, když zruší poslední, který ho používá */
  function programs() {
    const f = fakeRenderer(), users = new Set<THREE.Material>();
    let compiled = 0;
    const draw = f.renderer.render.bind(f.renderer);
    const use = (m: THREE.Material) => {
      if (!m.visible || users.has(m)) return;
      if (!users.size) compiled++;
      users.add(m);
      const release = () => { users.delete(m); m.removeEventListener('dispose', release); };
      m.addEventListener('dispose', release);
    };
    let disposed = 0;
    Object.assign(f.renderer, {
      render: (scene: THREE.Scene, camera: THREE.Camera) => { use((scene.children[0] as THREE.Mesh).material as THREE.Material); draw(scene, camera); },
      dispose: () => { disposed++; },
    });
    return { ...f, compiled: () => compiled, live: () => users.size, restore: () => { users.clear(); f.buffers.clear(); }, disposed: () => disposed };
  }
  const geometry = () => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(300_000).map((_, i) => i), 3)).setIndex(new THREE.BufferAttribute(new Uint32Array(300_000).map((_, i) => i), 1));
  const bytes = (a: THREE.BufferAttribute) => Buffer.from(a.array.buffer.slice(0) as ArrayBuffer);
  const expectUploaded = (f: ReturnType<typeof programs>, g: THREE.BufferGeometry) => {
    for (const a of [g.attributes.position as THREE.BufferAttribute, g.index!]) expect(Buffer.compare(Buffer.from(f.buffers.get(a)!.data), bytes(a))).toBe(0);
  };
  const run = (f: ReturnType<typeof programs>, g: THREE.BufferGeometry) => { for (const wait of uploadSteps(f.renderer, [g])) if (wait) uploadBudget.frame(++at); };

  it('dvě nahrávání po sobě přeloží program jednou a po obnově kontextu jednou znovu', () => {
    const f = programs(), first = geometry(), second = geometry();
    run(f, first); run(f, second);
    expect(f.compiled()).toBe(1);
    expectUploaded(f, first); expectUploaded(f, second);
    f.restore();
    const third = geometry();
    run(f, third); run(f, geometry());
    expect(f.compiled()).toBe(2);
    expectUploaded(f, third);
  });

  it('souběžná nahrávání si nepřepnou viditelnost: nahrají se atributy i indexy obou', () => {
    const f = programs(), a = geometry(), b = geometry();
    const steps = [uploadSteps(f.renderer, [a]), uploadSteps(f.renderer, [b])];
    for (let open = steps; open.length;) open = open.filter((s) => { const { value, done } = s.next(); if (value) uploadBudget.frame(++at); return !done; });
    expectUploaded(f, a); expectUploaded(f, b);
    expect(f.compiled()).toBe(1);
  });

  it('zrušení vykreslovače materiál uvolní a původní dispose zavolá', () => {
    const f = programs();
    run(f, geometry());
    expect(f.live()).toBe(1);
    f.renderer.dispose();
    expect(f.live()).toBe(0);
    expect(f.disposed()).toBe(1);
  });
});

it('při čekání na terén pošle celý atribut jednou a při přerušení nechá další na první kreslení', () => {
  const f = fakeRenderer();
  const a = new THREE.BufferAttribute(new Float32Array(200000).fill(3), 1);
  const b = a.clone(), c = a.clone();
  const g = new THREE.BufferGeometry().setAttribute('position', a).setAttribute('alias', a).setAttribute('color', b).setAttribute('extra', c);
  const steps = uploadSteps(f.renderer, [g], [], true);
  steps.next();
  expect(f.buffers.get(a)?.data.byteLength).toBe(a.array.byteLength);
  expect(f.buffers.has(b)).toBe(false);
  steps.next();
  steps.return();
  expect(f.buffers.has(b)).toBe(true);
  expect(f.buffers.has(c)).toBe(false);
  expect(g.attributes.extra).toBe(c);
});

describe('staré updateRanges z BatchedMesh.addGeometry', () => {
  const ONE_MB = 1 << 20;
  function batchRenderer() {
    const buffers = new Map<THREE.BufferAttribute, { data: Uint8Array; version: number }>();
    let made: Uint8Array | null = null, maxSub = 0;
    const subCalls: { offset: number; bytes: number; count?: number }[] = [];
    const gl = {
      fenceSync: () => null,
      bufferData(_target: number, data: ArrayBufferView | number) {
        made = typeof data === 'number' ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
      },
      bufferSubData(_target: number, offset: number, src: ArrayBufferView, start = 0, count?: number) {
        const bpe = (src as Float32Array).BYTES_PER_ELEMENT || 1;
        const bytes = count !== undefined ? count * bpe : src.byteLength;
        maxSub = Math.max(maxSub, bytes);
        subCalls.push({ offset, bytes, count });
        made?.set(new Uint8Array(src.buffer, src.byteOffset + start * bpe, bytes), offset);
      },
    };
    const update = (a: THREE.BufferAttribute) => {
      const known = buffers.get(a);
      if (!known) {
        gl.bufferData(34962, a.array as unknown as ArrayBufferView);
        a.onUploadCallback();
        buffers.set(a, { data: made!, version: a.version });
        return;
      }
      if (known.version >= a.version) return;
      const bpe = a.array.BYTES_PER_ELEMENT;
      if (!a.updateRanges.length) {
        const origMade = made; made = known.data;
        gl.bufferSubData(34962, 0, a.array as unknown as ArrayBufferView);
        made = origMade;
      } else {
        const sorted = [...a.updateRanges].sort((x, y) => x.start - y.start);
        const merged: { start: number; count: number }[] = [ { ...sorted[0] } ];
        for (let i = 1; i < sorted.length; i++) {
          const prev = merged[merged.length - 1], cur = sorted[i];
          if (cur.start <= prev.start + prev.count + 1) prev.count = Math.max(prev.count, cur.start + cur.count - prev.start);
          else merged.push({ ...cur });
        }
        const origMade = made; made = known.data;
        for (const r of merged) gl.bufferSubData(34962, r.start * bpe, a.array as unknown as ArrayBufferView, r.start, r.count);
        made = origMade;
        a.clearUpdateRanges();
      }
      known.version = a.version;
      a.onUploadCallback();
    };
    const render = (scene: THREE.Scene) => {
      const mesh = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      for (const a of Object.values(mesh.geometry.attributes)) update(a as THREE.BufferAttribute);
      if (mesh.material.visible && mesh.geometry.index) update(mesh.geometry.index);
    };
    const renderer = {
      getContext: () => gl, initTexture() {}, getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, setRenderTarget() {}, compileAsync: async () => {},
      render,
    };
    return {
      renderer: renderer as unknown as THREE.WebGLRenderer,
      buffers,
      subCalls,
      maxSub: () => maxSub,
      resetLog: () => { maxSub = 0; subCalls.length = 0; },
      draw: (g: THREE.BufferGeometry) => {
        const s = new THREE.Scene();
        s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ visible: true })));
        render(s);
      },
    };
  }

  function bigBatch() {
    // 400 000 vrcholů × 3 floaty = 4 800 000 B (> 4 MB)
    const vertices = 400_000, indices = 3;
    const part = new THREE.BufferGeometry();
    const pos = new Float32Array(vertices * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = (i % 97) * 0.25;
    part.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    part.setIndex([0, 1, 2]);
    const batch = new THREE.BatchedMesh(2, vertices, indices, new THREE.MeshBasicMaterial());
    batch.addGeometry(part);
    const attr = batch.geometry.getAttribute('position') as THREE.BufferAttribute;
    expect(attr.array.byteLength).toBeGreaterThan(4 * ONE_MB);
    expect(attr.updateRanges.length).toBeGreaterThan(0);
    return { batch, attr, expected: Buffer.from(attr.array.buffer.slice(0) as ArrayBuffer) };
  }

  it('první nahrání BatchedMesh pošle atribut po dílech nejvýš CHUNK a zachová obsah', () => {
    const f = batchRenderer(), { batch, attr, expected } = bigBatch();
    let frame = 6e6;
    for (const wait of uploadSteps(f.renderer, [batch.geometry])) if (wait) uploadBudget.frame(++frame);
    expect(f.maxSub()).toBeLessThanOrEqual(512 * 1024);
    expect(Buffer.compare(Buffer.from(f.buffers.get(attr)!.data), expected)).toBe(0);
    expect(attr.updateRanges).toHaveLength(0);
  });

  it('změna části pole mezi díly se na kartu dostane', () => {
    const f = batchRenderer(), { batch, attr } = bigBatch();
    const arr = attr.array as Float32Array;
    let step = 0, frame = 7e6;
    for (const wait of uploadSteps(f.renderer, [batch.geometry])) {
      step++;
      if (step === 4) {
        arr[0] = 999; arr[1] = -888; arr[2] = 777;
        attr.addUpdateRange(0, 3);
        attr.needsUpdate = true;
      }
      if (wait) uploadBudget.frame(++frame);
    }
    const got = new Float32Array(f.buffers.get(attr)!.data.buffer);
    expect([got[0], got[1], got[2]]).toEqual([999, -888, 777]);
  });

  it('už nahraný atribut s čekajícím rozsahem o něj nepřijde', () => {
    const f = batchRenderer(), { batch, attr } = bigBatch();
    let frame = 8e6;
    for (const wait of uploadSteps(f.renderer, [batch.geometry])) if (wait) uploadBudget.frame(++frame);
    const arr = attr.array as Float32Array;
    arr[30] = 12345;
    attr.addUpdateRange(30, 1);
    attr.needsUpdate = true;
    f.resetLog();
    for (const wait of uploadSteps(f.renderer, [batch.geometry])) if (wait) uploadBudget.frame(++frame);
    const got = new Float32Array(f.buffers.get(attr)!.data.buffer);
    expect(got[30]).toBe(12345);
  });

  it('wholeAttributes smaže staré rozsahy jen když se buffer právě založil', () => {
    const f = batchRenderer(), { batch, attr } = bigBatch();
    const steps = uploadSteps(f.renderer, [batch.geometry], [], true);
    steps.next();
    expect(attr.updateRanges).toHaveLength(0);
    // už nahraný atribut s novým rozsahem ho neztratí
    attr.addUpdateRange(12, 3);
    attr.needsUpdate = true;
    f.resetLog();
    const steps2 = uploadSteps(f.renderer, [batch.geometry], [], true);
    steps2.next();
    expect(f.subCalls).toEqual([{ offset: 12 * 4, bytes: 3 * 4, count: 3 }]);
  });

  it('přerušení uprostřed nechá atribut k úplnému nahrání při dalším kreslení', () => {
    const f = batchRenderer(), { batch, attr, expected } = bigBatch();
    const steps = uploadSteps(f.renderer, [batch.geometry]);
    for (let i = 0; i < 6; i++) steps.next();
    steps.return();
    expect(attr.updateRanges).toHaveLength(0);
    expect(Buffer.compare(Buffer.from(f.buffers.get(attr)!.data), expected)).not.toBe(0);
    f.draw(new THREE.BufferGeometry().setAttribute('position', attr));
    expect(Buffer.compare(Buffer.from(f.buffers.get(attr)!.data), expected)).toBe(0);
  });
});
