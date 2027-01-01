// Dávka převzatá z workeru je na bajt stejná jako z `BatchedMesh.addGeometry` a na grafickou kartu dojdou všechna data.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { adoptBatch, inSlices, releaseParts, uploadParts } from '../../src/core/gradualBatch';
import { uploadBudget } from '../../src/core/uploadBudget';
import { packFleet, packShell, unpackMesh, weld } from '../../src/vehicles/ultra/shellPack';

it('převzatá pole z workeru dají stejnou dávku jako přidávání modelů po jednom', () => {
  const shells = (['far', 'mid'] as const).map((level) => packShell('hatchback', level));
  const fleet = packFleet(shells);
  // packFleet slučuje shodné vrcholy, srovnává se proto se stejně sloučenými modely
  for (const s of shells) { s.solid = weld(s.solid); s.glass = weld(s.glass); }
  for (const kind of ['solid', 'glass'] as const) {
    const { mesh, parts } = fleet[kind], make = () => new THREE.BatchedMesh(8, mesh.position.length / 3, mesh.index.length, new THREE.MeshBasicMaterial()), a = make(), b = make();
    for (const s of shells) a.addGeometry(unpackMesh(s[kind]));
    adoptBatch(b, unpackMesh(mesh), parts);
    expect(Object.keys(b.geometry.attributes)).toEqual(Object.keys(a.geometry.attributes));
    for (const name in a.geometry.attributes) {
      const p = a.geometry.attributes[name], q = b.geometry.attributes[name];
      expect(Buffer.compare(Buffer.from(q.array.buffer as ArrayBuffer), Buffer.from(p.array.buffer as ArrayBuffer)), name).toBe(0);
      expect([q.itemSize, q.normalized]).toEqual([p.itemSize, p.normalized]);
    }
    expect(Uint32Array.from(b.geometry.index!.array)).toEqual(Uint32Array.from(a.geometry.index!.array));
    const state = (m: THREE.BatchedMesh) => { const { _geometryInfo: list, _nextIndexStart: i, _nextVertexStart: v, _geometryCount: n } = m as unknown as Record<string, never>; return { list: (list as object[]).map((x) => ({ ...x, boundingBox: 0, boundingSphere: 0 })), i, v, n }; };
    expect(state(b)).toEqual(state(a));
    for (let i = 0; i < 2; i++) {
      const s = a.getBoundingSphereAt(i, new THREE.Sphere())!, t = b.getBoundingSphereAt(i, new THREE.Sphere())!;
      expect(t.center.distanceTo(s.center)).toBeLessThan(1e-5); expect(t.radius).toBeCloseTo(s.radius, 5);
    }
    expect(b.addInstance(1)).toBe(0); b.setGeometryIdAt(0, 0);
    expect(() => adoptBatch(b, unpackMesh(mesh), parts)).toThrow();
  }
});

it('nahraje celé pole po kusech a vrátí cizí VAO', async () => {
  const big = new THREE.PlaneGeometry(1, 1, 500, 500), m = new THREE.BatchedMesh(1, big.attributes.position.count, big.index!.count, new THREE.MeshBasicMaterial());
  m.addGeometry(big);
  const data = new Map<object, Uint8Array>(), bound: Record<number, object | null> = {}, foreign = { vao: 1 }, canvas = new EventTarget();
  let vao: object | null = foreign, largest = 0, waiting = 0;
  const gl = {
    ELEMENT_ARRAY_BUFFER: 1, ARRAY_BUFFER: 2, FLOAT: 3, SHORT: 4, UNSIGNED_BYTE: 5, UNSIGNED_INT: 6, UNSIGNED_SHORT: 7, STATIC_DRAW: 8, VERTEX_ARRAY_BINDING: 9, SYNC_GPU_COMMANDS_COMPLETE: 10, TIMEOUT_EXPIRED: 11,
    // grafika je hotová až při druhém dotazu a mezi tím nesmí přijít další data
    fenceSync: () => { waiting = 2; return {}; }, clientWaitSync: () => (--waiting ? 11 : 12), deleteSync: () => {}, flush: () => {},
    isContextLost: () => false, canvas,
    createBuffer: () => ({}), getParameter: () => vao, bindVertexArray: (v: object | null) => { vao = v; },
    bindBuffer: (t: number, b: object | null) => { if (t === 1) expect(vao).toBeNull(); bound[t] = b; },
    bufferData: (t: number, size: number) => { data.set(bound[t]!, new Uint8Array(size)); },
    bufferSubData: (t: number, at: number, src: Float32Array, from: number, n: number) => {
      expect(waiting).toBe(0);
      const bytes = n * src.BYTES_PER_ELEMENT; largest = Math.max(largest, bytes);
      data.get(bound[t]!)!.set(new Uint8Array(src.buffer, src.byteOffset + from * src.BYTES_PER_ELEMENT, bytes), at);
    },
  };
  let t = 0, pauses = 0;
  // ztráta kontextu uprostřed: atributy zůstanou three.js
  const half = uploadParts(gl as unknown as WebGL2RenderingContext, m.geometry);
  half.next(); half.next(); half.next(); canvas.dispatchEvent(new Event('webglcontextlost'));
  expect(half.next().done).toBe(true);
  expect('isGLBufferAttribute' in m.geometry.attributes.position).toBe(false);
  await inSlices(uploadParts(gl as unknown as WebGL2RenderingContext, m.geometry), async () => { uploadBudget.frame(++pauses); }, () => (t += 1));
  expect(vao).toBe(foreign); expect(pauses).toBeGreaterThan(1); expect(largest).toBeLessThanOrEqual(1 << 20);
  for (const a of [...Object.values(m.geometry.attributes), m.geometry.index!] as (THREE.BufferAttribute & { buffer: object; isGLBufferAttribute: boolean; elementSize: number })[]) {
    expect(a.isGLBufferAttribute).toBe(true); expect(a.elementSize).toBe(a.array.BYTES_PER_ELEMENT);
    expect(Buffer.compare(Buffer.from(data.get(a.buffer)!.buffer), Buffer.from(a.array.buffer as ArrayBuffer))).toBe(0);
  }
  // ztráta po dokončení: po obnově kontextu nahraje pole znovu three.js
  canvas.dispatchEvent(new Event('webglcontextlost'));
  expect((m.geometry.index as unknown as { isGLBufferAttribute: boolean }).isGLBufferAttribute).toBe(false);
});

it('vypnutí vrátí grafické kartě všechnu paměť, i pětkrát za sebou a uprostřed nahrávání', async () => {
  const canvas = new EventTarget(), live = new Map<object, number>(); let syncs = 0, bound: object | null = null, listeners = 0, frame = 1e6;
  const [add, remove] = [canvas.addEventListener.bind(canvas), canvas.removeEventListener.bind(canvas)];
  canvas.addEventListener = (...a: Parameters<typeof add>) => { listeners++; add(...a); }; canvas.removeEventListener = (...a: Parameters<typeof remove>) => { listeners--; remove(...a); };
  const gl = {
    ELEMENT_ARRAY_BUFFER: 1, ARRAY_BUFFER: 2, FLOAT: 3, SHORT: 4, UNSIGNED_BYTE: 5, UNSIGNED_INT: 6, UNSIGNED_SHORT: 7, TIMEOUT_EXPIRED: 11, canvas, isContextLost: () => false,
    fenceSync: () => { syncs++; return {}; }, clientWaitSync: () => 12, deleteSync: () => { syncs--; }, flush: () => {}, getParameter: () => null, bindVertexArray: () => {},
    createBuffer: () => { const b = {}; live.set(b, 0); return b; }, deleteBuffer: (b: object) => { live.delete(b); }, bindBuffer: (_: number, b: object | null) => { bound = b; },
    bufferData: (_: number, size: number) => { live.set(bound!, size); }, bufferSubData: () => {},
  } as unknown as WebGL2RenderingContext;
  const geo = new THREE.PlaneGeometry(1, 1, 300, 300), index = geo.index!, all = [...Object.values(geo.attributes), index] as (THREE.BufferAttribute & { isGLBufferAttribute?: boolean })[];
  const size = all.reduce((n, a) => n + a.array.byteLength, 0), used = () => [...live.values()].reduce((a, b) => a + b, 0);
  let disposed = 0; geo.addEventListener('dispose', () => disposed++);
  for (let i = 0; i < 5; i++) {
    await inSlices(uploadParts(gl, geo), async () => { uploadBudget.frame(++frame); });
    expect(used()).toBe(size); expect(all.every((a) => a.isGLBufferAttribute)).toBe(true); expect(listeners).toBe(1);
    releaseParts(geo);
    expect([used(), live.size, syncs, listeners, disposed]).toEqual([0, 0, 0, 0, i + 1]);
    expect(all.some((a) => a.isGLBufferAttribute)).toBe(false); expect(geo.index).toBe(index); expect(index.array.length).toBeGreaterThan(0);
  }
  // vypnutí ve čtvrté pauze: rozdělané buffery zmizí a nic nezůstane označené jako nahrané
  let pauses = 0;
  await inSlices(uploadParts(gl, geo), async () => { pauses++; uploadBudget.frame(++frame); }, undefined, () => pauses < 4);
  expect([pauses, live.size, syncs, listeners]).toEqual([4, 0, 0, 0]); expect(all.some((a) => a.isGLBufferAttribute)).toBe(false);
});

// Karoserie se sestaví mimo časovou mez testu, ten měří sloučení a porovnání.
const police = packShell('police', 'near');

it('sloučení shodných vrcholů nezmění žádný vrchol žádného trojúhelníku', () => {
  const before = police.solid, after = weld(before);
  expect(after.index.length).toBe(before.index.length);
  expect(after.position.length).toBeLessThan(before.position.length * 0.7);
  // Porovnávají se přímo bajty čtyř atributů obou rohů; skládat z nich řetězce trvalo déle než celý zbytek testu.
  const views = (m: typeof before) => ([[m.position, 3], [m.normal, 2], [m.uv, 2], [m.aInfo, 4]] as const)
    .map(([a, n]) => ({ data: new Uint8Array(a.buffer, a.byteOffset, a.byteLength), size: n * a.BYTES_PER_ELEMENT }));
  const was = views(before), now = views(after);
  for (let k = 0; k < before.index.length; k++) {
    const i = after.index[k], j = before.index[k];
    for (let v = 0; v < 4; v++) {
      const { data, size } = now[v], old = was[v].data;
      for (let n = 0; n < size; n++) if (data[i * size + n] !== old[j * size + n]) expect.fail(`roh ${k}`);
    }
  }
  // znovu už není co slučovat
  expect(weld(after)).toBe(after);
});
