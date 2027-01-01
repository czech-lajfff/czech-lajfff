import { BatchedMesh, Mesh, PerspectiveCamera, Scene, type BufferAttribute, type TypedArray, type WebGLRenderer } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inSlices, releaseParts, uploadParts } from '../../src/core/gradualBatch';
import { uploadBudget } from '../../src/core/uploadBudget';
import { isReleased, releaseBatchAttribute } from '../../src/render/releaseBatch';
import { packFleet, packShell } from '../../src/vehicles/ultra/shellPack';
import { UltraCars } from '../../src/vehicles/ultra/UltraCars';

const attrs = (m: Mesh) => Object.entries(m.geometry.attributes).concat([['index', m.geometry.index!]]) as [string, BufferAttribute & { isGLBufferAttribute?: boolean; buffer?: object }][];
const liveCpuBytes = (cars: UltraCars) => {
  let n = 0;
  for (const m of cars.group.children as Mesh[]) {
    for (const [, a] of attrs(m)) if (!isReleased(a)) n += a.count * a.itemSize * a.array.BYTES_PER_ELEMENT;
  }
  return n;
};
const makeFleet = () => packFleet((['far', 'mid'] as const).map((l) => packShell('estate', l)));

interface FakeGpuOptions {
  failAtCall?: number;
  failOn?: 'bufferData' | 'bufferSubData';
}

// Rozpočet nahrávání je jeden pro celý soubor a starší čas snímku ho neobnoví: čísla snímků proto jen rostou. Jinak by
// záleželo na tom, kolik pauz spotřebovaly dřívější testy, a zásah „po páté pauze“ by přišel dřív, než se něco nahraje.
let frame = 2e7;

function fakeGpu(opts: FakeGpuOptions = {}) {
  const canvas = new EventTarget();
  const buffers = new Map<object, { size: number; target: number; data: Uint8Array }>();
  const deleteCounts = new Map<object, number>();
  const subDataLog: { target: number; offset: number; bytes: number; hashHead: number }[] = [];
  let listeners = 0, syncs = 0, bound: object | null = null;
  let lost = false, calls = 0, settledCount = 0;
  const origAdd = canvas.addEventListener.bind(canvas);
  const origRemove = canvas.removeEventListener.bind(canvas);
  canvas.addEventListener = (type: string, cb: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) => {
    if (!cb) return origAdd(type, cb, options);
    const once = typeof options === 'object' && options?.once === true;
    listeners++;
    if (!once) return origAdd(type, cb, options);
    const wrapped: EventListener = (ev) => {
      onceMap.delete(cb);
      listeners--;
      if (typeof cb === 'function') cb(ev); else cb.handleEvent(ev);
    };
    const key = wrapped;
    onceMap.set(cb, key);
    return origAdd(type, wrapped, options);
  };
  const onceMap = new WeakMap<EventListenerOrEventListenerObject, EventListener>();
  canvas.removeEventListener = (type: string, cb: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) => {
    if (!cb) return origRemove(type, cb, options);
    const wrapped = onceMap.get(cb);
    if (wrapped) {
      onceMap.delete(cb);
      listeners--;
      return origRemove(type, wrapped, options);
    }
    listeners--;
    return origRemove(type, cb, options);
  };
  const onSubHooks: ((target: number, attrIndex: number) => void)[] = [];
  let lastTarget = 0, lastBuf: object | null = null;
  let bufOrder: object[] = [];

  const gl = {
    ELEMENT_ARRAY_BUFFER: 1, ARRAY_BUFFER: 2, FLOAT: 3, SHORT: 4, UNSIGNED_BYTE: 5, UNSIGNED_INT: 6, UNSIGNED_SHORT: 7, STATIC_DRAW: 8, VERTEX_ARRAY_BINDING: 9, SYNC_GPU_COMMANDS_COMPLETE: 10, TIMEOUT_EXPIRED: 11,
    canvas,
    isContextLost: () => lost,
    fenceSync: () => { syncs++; settledCount++; return {}; },
    clientWaitSync: () => 12,
    deleteSync: () => { syncs--; },
    flush: () => {},
    getParameter: () => null,
    bindVertexArray: () => {},
    createBuffer: () => {
      const b = {};
      buffers.set(b, { size: 0, target: 0, data: new Uint8Array(0) });
      bufOrder.push(b);
      return b;
    },
    deleteBuffer: (b: object) => {
      deleteCounts.set(b, (deleteCounts.get(b) ?? 0) + 1);
      buffers.delete(b);
    },
    bindBuffer: (t: number, b: object | null) => { lastTarget = t; bound = b; lastBuf = b; },
    bufferData: (t: number, size: number) => {
      calls++;
      if (opts.failOn === 'bufferData' && calls === opts.failAtCall) throw new Error('bufferData fail');
      buffers.set(bound!, { size, target: t, data: new Uint8Array(size) });
    },
    bufferSubData: (t: number, at: number, src: TypedArray, from: number, count: number) => {
      calls++;
      if (opts.failOn === 'bufferSubData' && calls === opts.failAtCall) throw new Error('bufferSubData fail');
      const bytes = count * src.BYTES_PER_ELEMENT;
      const chunk = new Uint8Array(src.buffer, src.byteOffset + from * src.BYTES_PER_ELEMENT, bytes);
      buffers.get(bound!)!.data.set(chunk, at);
      subDataLog.push({ target: t, offset: at, bytes, hashHead: chunk[0] ?? 0 });
      for (const h of onSubHooks) h(lastTarget, bufOrder.indexOf(lastBuf!));
    },
  };
  const renderer = { getContext: () => gl, compileAsync: async () => {} } as unknown as WebGLRenderer;
  const pause = async () => { uploadBudget.frame(++frame); };
  const lose = () => { lost = true; canvas.dispatchEvent(new Event('webglcontextlost')); buffers.clear(); };
  const show = (cars: UltraCars, wait: () => Promise<void> = pause) =>
    cars.show(renderer, new PerspectiveCamera(), new Scene(), undefined, wait);
  return {
    gl: gl as unknown as WebGL2RenderingContext,
    canvas,
    renderer,
    buffers,
    deleteCounts,
    subDataLog,
    onSubHooks,
    pause,
    lose,
    show,
    get listeners() { return listeners; },
    get syncs() { return syncs; },
    get settledCount() { return settledCount; },
    get liveGpuBytes() { let n = 0; for (const b of buffers.values()) n += b.size; return n; },
    maxDeleteCount() { return Math.max(0, ...deleteCounts.values()); },
  };
}

describe('přírůstkové uvolňování atributů při nahrávání dávky vozidel', () => {
  // Zásahy testů se řídí počtem pauz. Podle skutečných hodin by `inSlices` na zatíženém stroji pauzy přidal a zásah by přišel dřív.
  beforeEach(() => { vi.spyOn(performance, 'now').mockReturnValue(0); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('výchozí režim uploadParts (bez callbacku) nechá pole v paměti a uvolní buffery při přerušení', async () => {
    const gpu = fakeGpu();
    const cars = new UltraCars(makeFleet());
    const [solid] = cars.group.children as BatchedMesh[];
    const total = solid.geometry.index!.count * solid.geometry.index!.array.BYTES_PER_ELEMENT
      + Object.values(solid.geometry.attributes).reduce((n, a) => n + a.count * a.itemSize * a.array.BYTES_PER_ELEMENT, 0);
    await inSlices(uploadParts(gpu.gl, solid.geometry), gpu.pause);
    expect(gpu.liveGpuBytes).toBe(total);
    expect(attrs(solid).every(([, a]) => a.isGLBufferAttribute && !isReleased(a))).toBe(true);
    releaseParts(solid.geometry);
    expect([gpu.liveGpuBytes, gpu.listeners, gpu.syncs, gpu.maxDeleteCount()]).toEqual([0, 0, 0, 1]);
  });

  it('před nahráním indexu jsou už předchozí atributy uvolněné z paměti (nižší součet živých bajtů)', async () => {
    const fleet = makeFleet();
    const carsNew = new UltraCars(fleet);
    const carsOld = new UltraCars(fleet);
    const [solidNew] = carsNew.group.children as BatchedMesh[];
    const [solidOld] = carsOld.group.children as BatchedMesh[];
    const totalSolid = attrs(solidNew).reduce((n, [, a]) => n + a.count * a.itemSize * a.array.BYTES_PER_ELEMENT, 0);
    const indexBytes = solidNew.geometry.index!.count * solidNew.geometry.index!.array.BYTES_PER_ELEMENT;

    const gpuNew = fakeGpu(), gpuOld = fakeGpu();
    let maxBeforeIndexNew = 0, maxBeforeIndexOld = 0;
    gpuNew.onSubHooks.push((target) => {
      if (target === 1 && !maxBeforeIndexNew) maxBeforeIndexNew = liveCpuBytes(carsNew);
    });
    gpuOld.onSubHooks.push((target) => {
      if (target === 1 && !maxBeforeIndexOld) maxBeforeIndexOld = liveCpuBytes(carsOld);
    });

    await inSlices(uploadParts(gpuOld.gl, solidOld.geometry), gpuOld.pause);
    expect(await gpuNew.show(carsNew)).toBe(true);

    // stará cesta drží před indexem celou dávku, nová u solid jen index (glass ještě čeká)
    expect(maxBeforeIndexOld).toBe(carsOld.bytes);
    expect(maxBeforeIndexNew).toBe(carsNew.bytes - (totalSolid - indexBytes));
    expect(maxBeforeIndexNew).toBeLessThan(maxBeforeIndexOld);
    expect(gpuNew.subDataLog.slice(0, gpuOld.subDataLog.length)).toEqual(gpuOld.subDataLog);
    expect(gpuNew.listeners).toBe(2);
    carsNew.dispose();
    expect([gpuNew.liveGpuBytes, gpuNew.listeners, gpuNew.syncs, gpuNew.maxDeleteCount()]).toEqual([0, 0, 0, 1]);
  });

  it('přerušení v každém atributu včetně indexu zachová hotové buffery a další show() dávku dokončí', async () => {
    const sample = new UltraCars(makeFleet());
    const [s0] = sample.group.children as BatchedMesh[];
    const attrCount = attrs(s0).length;
    for (let stopAttr = 0; stopAttr < attrCount; stopAttr++) {
      const gpu = fakeGpu();
      const cars = new UltraCars(makeFleet());
      const [solid] = cars.group.children as BatchedMesh[];
      const solidAttrs = attrs(solid);
      const releasedNames: string[] = [];
      let shouldStop = false, subBefore = -1;
      const gen = uploadParts(gpu.gl, solid.geometry, (attr, name) => {
        releaseBatchAttribute(solid, attr, name);
        releasedNames.push(name);
      });
      await inSlices(
        (function* () {
          for (const step of gen) {
            if (gpu.buffers.size === stopAttr + 1 && !shouldStop) {
              if (subBefore < 0) subBefore = gpu.subDataLog.length;
              if (gpu.subDataLog.length > subBefore && releasedNames.length === stopAttr) {
                shouldStop = true;
              }
            }
            yield step;
          }
        })(),
        gpu.pause,
        undefined,
        () => !shouldStop,
      );
      expect(releasedNames.length).toBe(stopAttr);
      // hotové atributy zůstaly na kartě a jsou označené jako GLBufferAttribute, rozdělaný byl smazán
      expect(gpu.buffers.size).toBe(stopAttr);
      for (let k = 0; k < attrCount; k++) {
        expect(isReleased(solidAttrs[k][1]), `stop=${stopAttr} attr=${k}`).toBe(k < stopAttr);
        expect(Boolean(solidAttrs[k][1].isGLBufferAttribute), `stop=${stopAttr} attr=${k}`).toBe(k < stopAttr);
      }
      expect(gpu.listeners).toBe(stopAttr > 0 ? 1 : 0);

      // další show() dokončí zbytek a nepřidá zdvojené listenery ani buffery
      expect(await gpu.show(cars)).toBe(true);
      expect(gpu.buffers.size).toBe(attrCount * 2);
      expect(gpu.listeners).toBe(2);
      expect(liveCpuBytes(cars)).toBe(0);
      cars.dispose();
      expect([gpu.liveGpuBytes, gpu.listeners, gpu.syncs, gpu.maxDeleteCount()]).toEqual([0, 0, 0, 1]);
    }
  });

  it('chyba uprostřed nechá hotové atributy na kartě a zbytek může nahrát three.js', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const gpu = fakeGpu({ failOn: 'bufferSubData', failAtCall: 4 });
    const cars = new UltraCars(makeFleet());
    const [solid, glass] = cars.group.children as BatchedMesh[];
    expect(await gpu.show(cars)).toBe(true);
    expect(quiet).toHaveBeenCalledTimes(1);
    const sAttrs = attrs(solid);
    // první atribut je hotový a uvolněný, rozdělaný má pole dál v paměti
    expect(sAttrs.some(([, a]) => isReleased(a))).toBe(true);
    expect(sAttrs.some(([, a]) => !isReleased(a))).toBe(true);
    const doneCount = sAttrs.filter(([, a]) => isReleased(a)).length;
    expect(gpu.buffers.size).toBe(doneCount);
    // three.js nahraje zbytek při prvním kreslení a uvolní zbývající pole
    for (const m of [solid, glass]) for (const [, a] of attrs(m)) if (!isReleased(a)) a.onUploadCallback();
    expect(liveCpuBytes(cars)).toBe(0);
    // dispose smaže všechny buffery z uploadParts právě jednou a odpojí posluchač
    cars.dispose();
    expect([gpu.liveGpuBytes, gpu.listeners, gpu.syncs, gpu.maxDeleteCount()]).toEqual([0, 0, 0, 1]);
    quiet.mockRestore();
  });

  it('dispose po částečném nahrání i opakované hide/show nehromadí posluchače ani buffery', async () => {
    const gpu = fakeGpu();
    const cars = new UltraCars(makeFleet());
    const [solid] = cars.group.children as BatchedMesh[];
    // 1. hide po dokončení prvního atributu
    let pause1 = 0;
    expect(await gpu.show(cars, async () => { await gpu.pause(); if (++pause1 === 4) cars.hide(); })).toBe(false);
    const afterFirst = gpu.buffers.size;
    expect(afterFirst).toBeGreaterThan(0);
    expect(gpu.listeners).toBe(1);
    // 2. hide po dalším pokusu — listener nesmí přibýt
    let pause2 = 0;
    expect(await gpu.show(cars, async () => { await gpu.pause(); if (++pause2 === 2) cars.hide(); })).toBe(false);
    expect(gpu.listeners).toBe(1);
    expect(gpu.buffers.size).toBeGreaterThanOrEqual(afterFirst);
    expect(gpu.buffers.size).toBeLessThan(attrs(solid).length * 2);
    // dispose smaže právě všechny založené buffery a odpojí posluchač
    cars.dispose();
    expect([gpu.liveGpuBytes, gpu.listeners, gpu.syncs, gpu.maxDeleteCount()]).toEqual([0, 0, 0, 1]);
    // druhé uvolnění stejné geometrie nic podruhé nemaže
    releaseParts(solid.geometry);
    expect(gpu.maxDeleteCount()).toBe(1);
  });

  it('ověří obaly modelů a zákaz fallbackInstances/fallbackCompact ještě před uvolněním prvního pole', async () => {
    for (const key of ['fallbackInstances', 'fallbackCompact'] as const) {
      const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const gpu = fakeGpu();
      const cars = new UltraCars(makeFleet());
      const [, glass] = cars.group.children as BatchedMesh[];
      glass.userData[key] = true;
      expect(await gpu.show(cars)).toBe(true);
      expect(quiet).toHaveBeenCalledTimes(1);
      expect(gpu.buffers.size).toBe(0);
      expect(gpu.listeners).toBe(0);
      expect(liveCpuBytes(cars)).toBe(cars.bytes);
      quiet.mockRestore();
    }
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const gpu = fakeGpu();
    const cars = new UltraCars(makeFleet());
    const [, glass] = cars.group.children as BatchedMesh[];
    (glass as unknown as { _geometryInfo: { boundingBox: null }[] })._geometryInfo[0].boundingBox = null;
    expect(await gpu.show(cars)).toBe(true);
    expect(quiet).toHaveBeenCalledTimes(1);
    expect(gpu.buffers.size).toBe(0);
    expect(liveCpuBytes(cars)).toBe(cars.bytes);
    quiet.mockRestore();
  });

  it('ztráta kontextu po částečném uvolnění nesáhne na zástupce a nevyhodí výjimku', async () => {
    const gpu = fakeGpu();
    const cars = new UltraCars(makeFleet());
    const [solid] = cars.group.children as BatchedMesh[];
    let pauses = 0;
    expect(await gpu.show(cars, async () => { await gpu.pause(); if (++pauses === 5) gpu.lose(); })).toBe(true);
    expect(attrs(solid).some(([, a]) => isReleased(a))).toBe(true);
    expect(attrs(solid).every(([, a]) => !a.isGLBufferAttribute)).toBe(true);
    expect(() => cars.bytes).not.toThrow();
    expect(() => cars.dispose()).not.toThrow();
    expect(gpu.listeners).toBe(0);
    expect(gpu.liveGpuBytes).toBe(0);
    expect(gpu.maxDeleteCount()).toBe(0);
  });

  it('souběh hide() a hned show() během prvního atributu nenechá osiřelý entry', async () => {
    const gpu = fakeGpu();
    const cars = new UltraCars(makeFleet());
    let releaseA!: () => void, enteredA!: () => void;
    const atA = new Promise<void>((r) => { enteredA = r; });
    const waitA = new Promise<void>((r) => { releaseA = r; });
    const pauseA = async () => {
      if (gpu.buffers.size === 1) { enteredA(); await waitA; }
      await gpu.pause();
    };
    const showA = gpu.show(cars, pauseA);
    await atA;
    // B vstoupí do uploadIncremental dřív, než skončí pause() u A
    cars.hide();
    let releaseB!: () => void, enteredB!: () => void;
    const atB = new Promise<void>((r) => { enteredB = r; });
    const waitB = new Promise<void>((r) => { releaseB = r; });
    const pauseB = async () => {
      if (gpu.buffers.size === 2) { enteredB(); await waitB; }
      await gpu.pause();
    };
    const showB = gpu.show(cars, pauseB);
    await atB;
    releaseA();
    expect(await showA).toBe(false);
    // po ukončení A nesmí zmizet posluchač ani evidence, kterou používá B
    expect(gpu.listeners).toBe(1);
    releaseB();
    expect(await showB).toBe(true);
    expect([gpu.buffers.size, gpu.listeners, liveCpuBytes(cars), gpu.maxDeleteCount()]).toEqual([10, 2, 0, 1]);
    cars.dispose();
    expect([gpu.buffers.size, gpu.liveGpuBytes, gpu.listeners, gpu.syncs, gpu.maxDeleteCount()]).toEqual([0, 0, 0, 0, 1]);
  });

  it('souběh hide() a show() během druhého i posledního atributu a třikrát rychle po sobě', async () => {
    for (const stopAt of [2, 5]) {
      const gpu = fakeGpu();
      const cars = new UltraCars(makeFleet());
      const [solid] = cars.group.children as BatchedMesh[];
      const targetReleased = stopAt - 1;
      let releaseA!: () => void, enteredA!: () => void;
      const atA = new Promise<void>((r) => { enteredA = r; });
      const waitA = new Promise<void>((r) => { releaseA = r; });
      const showA = gpu.show(cars, async () => {
        if (attrs(solid).filter(([, a]) => isReleased(a)).length === targetReleased && gpu.buffers.size === stopAt) {
          enteredA(); await waitA;
        }
        await gpu.pause();
      });
      await atA;
      cars.hide();
      let releaseB!: () => void, enteredB!: () => void;
      const atB = new Promise<void>((r) => { enteredB = r; });
      const waitB = new Promise<void>((r) => { releaseB = r; });
      const showB = gpu.show(cars, async () => {
        if (gpu.buffers.size === stopAt + 1) { enteredB(); await waitB; }
        await gpu.pause();
      });
      await atB;
      releaseA();
      expect(await showA).toBe(false);
      expect(gpu.listeners).toBe(1);
      releaseB();
      expect(await showB).toBe(true);
      expect([gpu.buffers.size, gpu.listeners, liveCpuBytes(cars), gpu.maxDeleteCount()]).toEqual([10, 2, 0, 1]);
      cars.dispose();
      expect([gpu.buffers.size, gpu.liveGpuBytes, gpu.listeners, gpu.syncs, gpu.maxDeleteCount()]).toEqual([0, 0, 0, 0, 1]);
    }

    // třikrát rychle po sobě v prvním atributu: A, B i C čekají, až začne D
    const gpu = fakeGpu();
    const cars = new UltraCars(makeFleet());
    const gates: { entered: Promise<void>; release: () => void }[] = [];
    const shows: Promise<boolean>[] = [];
    for (let i = 0; i < 3; i++) {
      let entered!: () => void, release!: () => void;
      const eP = new Promise<void>((r) => { entered = r; });
      const wP = new Promise<void>((r) => { release = r; });
      gates.push({ entered: eP, release });
      let held = false;
      shows.push(gpu.show(cars, async () => {
        if (!held && gpu.buffers.size === i + 1) { held = true; entered(); await wP; }
        await gpu.pause();
      }));
      await eP;
      cars.hide();
    }
    let releaseD!: () => void, enteredD!: () => void;
    const atD = new Promise<void>((r) => { enteredD = r; });
    const waitD = new Promise<void>((r) => { releaseD = r; });
    let heldD = false;
    const showD = gpu.show(cars, async () => {
      if (!heldD && gpu.buffers.size === 4) { heldD = true; enteredD(); await waitD; }
      await gpu.pause();
    });
    await atD;
    for (let i = 0; i < 3; i++) {
      gates[i].release();
      expect(await shows[i]).toBe(false);
      expect(gpu.listeners).toBe(1);
    }
    releaseD();
    expect(await showD).toBe(true);
    expect([gpu.buffers.size, gpu.listeners, liveCpuBytes(cars), gpu.maxDeleteCount()]).toEqual([10, 2, 0, 1]);
    cars.dispose();
    expect([gpu.buffers.size, gpu.liveGpuBytes, gpu.listeners, gpu.syncs, gpu.maxDeleteCount()]).toEqual([0, 0, 0, 0, 1]);
  });

  it('dispose() uprostřed atributu při čekajícím pause() uklidí vše a pokračující generátor nic nepoškodí', async () => {
    for (const stopAt of [1, 2]) {
      const gpu = fakeGpu();
      const cars = new UltraCars(makeFleet());
      const [solid] = cars.group.children as BatchedMesh[];
      let releaseA!: () => void, enteredA!: () => void;
      const atA = new Promise<void>((r) => { enteredA = r; });
      const waitA = new Promise<void>((r) => { releaseA = r; });
      let held = false;
      const showA = gpu.show(cars, async () => {
        if (!held && gpu.buffers.size === stopAt) { held = true; enteredA(); await waitA; }
        await gpu.pause();
      });
      await atA;
      expect(() => cars.dispose()).not.toThrow();
      releaseA();
      expect(await showA).toBe(false);
      expect([gpu.buffers.size, gpu.liveGpuBytes, gpu.listeners, gpu.syncs, gpu.maxDeleteCount()]).toEqual([0, 0, 0, 0, 1]);
      expect(attrs(solid).filter(([, a]) => isReleased(a)).length).toBe(stopAt - 1);
    }

    // přímý krok generátoru po releaseParts nesmí přidat buffer ani uvolnit pole
    const gpu = fakeGpu();
    const cars = new UltraCars(makeFleet());
    const [solid] = cars.group.children as BatchedMesh[];
    const released: string[] = [];
    const gen = uploadParts(gpu.gl, solid.geometry, (attr, name) => {
      releaseBatchAttribute(solid, attr, name);
      released.push(name);
    });
    expect(gen.next().done).toBe(false);
    expect(gpu.buffers.size).toBe(1);
    releaseParts(solid.geometry);
    expect(gen.next().done).toBe(true);
    expect(released).toEqual([]);
    expect(attrs(solid).every(([, a]) => !a.isGLBufferAttribute && !isReleased(a))).toBe(true);
    expect([gpu.buffers.size, gpu.liveGpuBytes, gpu.listeners, gpu.syncs, gpu.maxDeleteCount()]).toEqual([0, 0, 0, 0, 1]);
  });

  it('stejná geometrie nemůže poškodit jinou: pole v solid a glass jsou oddělená', () => {
    const cars = new UltraCars(makeFleet());
    const [solid, glass] = cars.group.children as BatchedMesh[];
    const seen = new Set<ArrayBufferLike>();
    for (const m of [solid, glass]) {
      for (const [, a] of attrs(m)) {
        expect(seen.has(a.array.buffer)).toBe(false);
        seen.add(a.array.buffer);
      }
    }
  });
});
