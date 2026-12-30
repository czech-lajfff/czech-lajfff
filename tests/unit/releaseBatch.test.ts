// Dávky, které po nahrání na grafickou kartu uvolní data z paměti (docs/perf/pamet-ultra.md).
import { BatchedMesh, BoxGeometry, Color, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3, type BufferAttribute, type WebGLRenderer } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { installBatchCulling } from '../../src/core/batchCulling';
import { uploadBudget } from '../../src/core/uploadBudget';
import { computeBounds, isReleased, releaseAfterUpload, releaseGeometryAfterUpload } from '../../src/render/releaseBatch';
import { packFleet, packShell } from '../../src/vehicles/ultra/shellPack';
import { LAMPS_OFF, UltraCars } from '../../src/vehicles/ultra/UltraCars';

const attributes = (m: Mesh) => [...Object.values(m.geometry.attributes), m.geometry.index!] as BufferAttribute[];
/** three.js volá zpětné volání hned po nahrání do bufferu */
const upload = (m: Mesh) => { for (const a of attributes(m)) a.onUploadCallback(); };
function ready(): BatchedMesh {
  const m = new BatchedMesh(2, 24, 36, new MeshBasicMaterial());
  m.name = 'zkouška'; m.addGeometry(new BoxGeometry()); computeBounds(m, 1); m.addInstance(0);
  return m;
}
/** grafická karta s počítáním bufferů; `fail` = nahrávání selže */
function card() {
  const canvas = new EventTarget(), live = new Map<object, number>(), state = { sent: 0, fail: false };
  let bound: object | null = null;
  const gl = {
    ELEMENT_ARRAY_BUFFER: 1, ARRAY_BUFFER: 2, FLOAT: 3, SHORT: 4, UNSIGNED_BYTE: 5, UNSIGNED_INT: 6, UNSIGNED_SHORT: 7, TIMEOUT_EXPIRED: 11, canvas, isContextLost: () => false,
    fenceSync: () => ({}), clientWaitSync: () => 12, deleteSync: () => {}, flush: () => {}, getParameter: () => null, bindVertexArray: () => {},
    createBuffer: () => { const b = {}; live.set(b, 0); return b; }, deleteBuffer: (b: object) => { live.delete(b); }, bindBuffer: (_: number, b: object | null) => { bound = b; },
    bufferData: (_: number, size: number) => { if (state.fail) throw new Error('karta'); live.set(bound!, size); }, bufferSubData: (...a: unknown[]) => { state.sent += a[4] as number; },
  };
  const renderer = { getContext: () => gl, compileAsync: async () => {} } as unknown as WebGLRenderer;
  let frame = 1e7;
  const pause = async () => { uploadBudget.frame(++frame); };
  const show = (cars: UltraCars, wait: () => Promise<void> = pause) => cars.show(renderer, new PerspectiveCamera(), new Scene(), undefined, wait);
  return { state, show, pause, used: () => [...live.values()].reduce((a, b) => a + b, 0) };
}
const fleet = () => packFleet((['far', 'mid'] as const).map((l) => packShell('estate', l)));
const released = (cars: UltraCars) => (cars.group.children as Mesh[]).map((m) => attributes(m).every(isReleased));

describe('releaseAfterUpload', () => {
  it('uvolní pole až po nahrání, počty a typy nechá', () => {
    const m = ready(), before = attributes(m).map((a) => [a.count, a.itemSize, a.array.BYTES_PER_ELEMENT, a.version]);
    releaseAfterUpload(m);
    expect(m.geometry.index!.getX(1)).toBeGreaterThan(0);
    upload(m); upload(m);
    expect(attributes(m).map((a) => [a.count, a.itemSize, a.array.BYTES_PER_ELEMENT, a.version])).toEqual(before);
  });

  it('pozdější čtení, zápis i přidání modelu ohlásí chybou, ne prázdným modelem', () => {
    const m = ready();
    releaseAfterUpload(m); upload(m);
    const p = m.geometry.getAttribute('position');
    for (const use of [() => p.getX(0), () => p.array[0], () => p.array.length, () => p.setX(0, 1), () => (p.array as Float32Array).byteLength,
      () => m.setGeometryAt(0, new BoxGeometry()), () => m.setGeometrySize(48, 72)]) expect(use).toThrow('zkouška.');
  });

  it('dávku bez obalů a dávku, ze které čte náhrada multi_draw, odmítne', () => {
    const m = new BatchedMesh(1, 24, 36, new MeshBasicMaterial());
    m.addGeometry(new BoxGeometry());
    expect(() => releaseAfterUpload(m)).toThrow('obaly');
    for (const key of ['fallbackInstances', 'fallbackCompact']) { const r = ready(); r.userData[key] = true; expect(() => releaseAfterUpload(r)).toThrow('multi_draw'); }
  });
});

describe('releaseGeometryAfterUpload', () => {
  it('bez obalové koule odmítne, po nahrání ohlásí paprsek i přepočet obalu jménem předmětu', () => {
    const m = new Mesh(new BoxGeometry(), new MeshBasicMaterial()), ray = new Raycaster(new Vector3(0, 0, 5), new Vector3(0, 0, -1));
    expect(() => releaseGeometryAfterUpload(m.geometry, 'zkouška')).toThrow('zkouška: před uvolněním chybí obalová koule');
    m.geometry.computeBoundingSphere(); releaseGeometryAfterUpload(m.geometry, 'zkouška');
    expect(ray.intersectObject(m)).toHaveLength(2);
    upload(m);
    expect(attributes(m).every(isReleased)).toBe(true);
    expect(() => ray.intersectObject(m)).toThrow('zkouška.');
    expect(() => m.geometry.computeBoundingBox()).toThrow('zkouška.position');
  });
});

describe('auta Ultra', () => {
  it('po nahrání po částech drží geometrii jen karta, vypnutí a zapnutí nic nenahrává a zahození vše vrátí', async () => {
    const gpu = card(), cars = new UltraCars(fleet()), size = cars.bytes;
    expect(await gpu.show(cars)).toBe(true);
    expect([released(cars), gpu.used(), cars.bytes]).toEqual([[true, true], size, size]);
    const { sent } = gpu.state;
    for (let i = 0; i < 3; i++) { cars.hide(); expect(gpu.used()).toBe(size); expect(await gpu.show(cars)).toBe(true); }
    expect(gpu.state.sent).toBe(sent);
    cars.dispose();
    expect(gpu.used()).toBe(0);
  });

  it('vypnutí uprostřed nahrávání nechá data pro další zapnutí', async () => {
    for (const stop of [1, 4, 9]) {
      const gpu = card(), cars = new UltraCars(fleet()), size = cars.bytes;
      let pauses = 0;
      expect(await gpu.show(cars, async () => { await gpu.pause(); if (++pauses === stop) cars.hide(); })).toBe(false);
      // hotová pole zůstávají na kartě i po přerušení uprostřed dávky, rozdělané se vrátilo
      const expectedUsed = (cars.group.children as Mesh[]).reduce(
        (sum, m) => sum + attributes(m).filter(isReleased).reduce((s, a) => s + a.count * a.itemSize * a.array.BYTES_PER_ELEMENT, 0),
        0,
      );
      expect(gpu.used(), `pauza ${stop}`).toBe(expectedUsed);
      expect(await gpu.show(cars)).toBe(true);
      expect([released(cars), gpu.used()]).toEqual([[true, true], size]);
      cars.dispose(); expect(gpu.used()).toBe(0);
    }
  });

  it('když nahrávání po částech selže, data počkají na three.js', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {}), gpu = card(), cars = new UltraCars(fleet());
    gpu.state.fail = true;
    expect(await gpu.show(cars)).toBe(true);
    expect(released(cars)).toEqual([false, false]); expect(quiet).toHaveBeenCalledTimes(1);
    for (const m of cars.group.children as Mesh[]) upload(m);
    expect(released(cars)).toEqual([true, true]);
    quiet.mockRestore();
  });

  it('po uvolnění se dál vybírají podle záběru a mění úrovně', async () => {
    installBatchCulling();
    const cars = new UltraCars(fleet());
    await card().show(cars);
    const [solid, glass] = cars.group.children as BatchedMesh[], camera = new PerspectiveCamera(60, 1, 0.1, 500);
    camera.position.set(0, 1, 20); camera.updateMatrixWorld();
    const draw = (m: BatchedMesh) => { m.onBeforeRender({} as never, null as never, camera, m.geometry, m.material as never, null as never); return (m as unknown as { _multiDrawCount: number })._multiDrawCount; };
    const source = cars.source(), matrix = new Matrix4();
    const put = (z: number, d2: number) => { cars.frame(); source.begin(); source.add('estate', matrix.makeTranslation(0, 0, z), new Color('red'), d2, 1, 0, 0, undefined, LAMPS_OFF); source.end(); };
    put(0, 400); expect([draw(solid), draw(glass)]).toEqual([1, 1]);
    const near = solid.getGeometryIdAt(source.slots[0]);
    put(-60, 6400); expect([draw(solid), draw(glass)]).toEqual([1, 1]);
    expect(solid.getGeometryIdAt(source.slots[0])).not.toBe(near);
    put(60, 1600); expect([draw(solid), draw(glass)]).toEqual([0, 0]);
  });
});
