// Drobná výzdoba podrobných památek se drží jen poblíž: předstih před viditelností, mezera mezi stavbou a zahozením.
import * as THREE from 'three';
import { WebGLAttributes } from 'three/src/renderers/webgl/WebGLAttributes.js';
import type { WebGLBindingStates } from 'three/src/renderers/webgl/WebGLBindingStates.js';
import { WebGLGeometries } from 'three/src/renderers/webgl/WebGLGeometries.js';
import type { WebGLInfo } from 'three/src/renderers/webgl/WebGLInfo.js';
import { WebGLObjects } from 'three/src/renderers/webgl/WebGLObjects.js';
import { describe, expect, it, vi } from 'vitest';
import { inSlices } from '../../src/core/gradualBatch';
import { uploadGeometry } from '../../src/render/uploadSteps';
import { detailWanted, fineReach, LandmarkField } from '../../src/world/ultra/landmarks/landmarkField';
import { at, Mason } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';

const STONE = { color: '#998877' };
/** hmota, výzdoba, náhrada z dálky a pohyblivý díl */
const build = (want?: 'mass' | 'fine') => {
  const m = new Mason(3, () => 0, want);
  m.box(0, 0, 2, 2, 0, 3, STONE);
  m.fine(() => m.box(0, 0, 1, 1, 3, 4, STONE));
  m.far(() => m.box(0, 0, 1, 1, 3, 3.5, STONE));
  m.part('hodiny', at(0, 2, 1), () => m.box(0, 0, 0.5, 0.5, 0, 0.5, STONE));
  return m.pack();
};

describe('drobná výzdoba podle vzdálenosti', () => {
  it('staví se dřív, než je vidět, a zahazuje se až dál, než se staví', () => {
    for (const key of Object.keys(MODELS)) {
      const reach = fineReach(key);
      expect(detailWanted(key, reach + 149, false), key).toBe(true);
      expect(detailWanted(key, reach + 151, false), key).toBe(false);
      expect(detailWanted(key, reach + 299, true), key).toBe(true);
      expect(detailWanted(key, reach + 301, true), key).toBe(false);
    }
  });

  it('s rychlostí kamery předstih roste, ale nejvýš o 600 m', () => {
    const reach = fineReach('hus');
    expect(detailWanted('hus', reach + 340, false, 50)).toBe(true);
    expect(detailWanted('hus', reach + 360, false, 50)).toBe(false);
    expect(detailWanted('hus', reach + 760, false, 1000)).toBe(false);
  });

  it('hmota a výzdoba zvlášť dají stejná pole jako celý model a nic navíc', () => {
    const whole = build(), mass = build('mass'), fine = build('fine');
    expect(mass).toEqual({ ...whole, fine: null });
    expect(fine).toEqual({ ...whole, base: null, far: null, parts: [] });
    expect(whole.detail).toBe(true);
    expect(whole.fine!.position.length).toBeGreaterThan(0);
  });
});

describe('nahrání výzdoby', () => {
  it('další krok počká na splnění slibu z předchozího', async () => {
    const log: string[] = [];
    let done!: () => void;
    const promise = new Promise<void>((ok) => { done = ok; });
    const run = inSlices((function* () { log.push('první'); yield promise; log.push('druhý'); })(), async () => { log.push('snímek'); }, () => 0);
    await new Promise((ok) => setTimeout(ok, 0));
    expect(log).toEqual(['první']);
    done();
    await run;
    expect(log).toEqual(['první', 'snímek', 'druhý']);
  });

  /** skutečná evidence geometrií a bufferů three.js nad náhradou GL, která po `limit` bajtech selže */
  const card = (limit = Infinity) => {
    const alive = new Set<object>(), info = { render: { frame: 0 }, memory: { geometries: 0 } };
    let sent = 0;
    const gl = {
      createBuffer: () => { const buffer = {}; alive.add(buffer); return buffer; }, deleteBuffer: (b: object) => { alive.delete(b); }, bindBuffer() {}, fenceSync: () => null,
      bufferData(_t: number, data: ArrayBufferView) { if (sent + data.byteLength > limit) throw new Error('plná karta'); sent += data.byteLength; }, bufferSubData() {},
    } as unknown as WebGL2RenderingContext;
    const attributes = new WebGLAttributes(gl), states = { releaseStatesOfGeometry() {} } as unknown as WebGLBindingStates;
    // typy u konstruktoru nemají čtvrtý argument, který three.js 0.188 bere
    const Geometries = WebGLGeometries as unknown as new (...args: unknown[]) => WebGLGeometries;
    const geometries = new Geometries(gl, attributes, info, states), objects = new WebGLObjects(gl, geometries, attributes, states, info as unknown as WebGLInfo);
    const renderer = {
      getContext: () => gl, getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, setRenderTarget() {}, compileAsync: async () => {},
      render(scene: THREE.Scene) {
        const mesh = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
        info.render.frame++;
        objects.update(mesh);
        if (mesh.material.visible && mesh.geometry.index) attributes.update(mesh.geometry.index, 1);
      },
    } as unknown as THREE.WebGLRenderer;
    return { renderer, alive, sent: () => sent };
  };
  const geometry = () => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
    .setAttribute('aTex', new THREE.BufferAttribute(new Float32Array(100_000), 2)).setIndex(new THREE.BufferAttribute(new Uint16Array(3), 1));
  /** kolik bajtů pošle zkušební trojúhelník v `uploadSteps` */
  const PROBE = 36;

  it('po chybě uprostřed se nic dalšího neposílá a dispose smaže, co na kartě je', async () => {
    const made = card(PROBE + 36), g = geometry();
    await expect(uploadGeometry(made.renderer, g, async () => {})).rejects.toThrow('plná karta');
    expect(made.sent()).toBe(PROBE + 36);
    const before = made.alive.size;
    g.dispose();
    // zbyde jen buffer, u kterého karta selhala dřív, než ho three.js zapsal
    expect([made.sent(), made.alive.size]).toEqual([PROBE + 36, 1]);
    expect(before).toBeGreaterThan(1);
  });

  it('po úspěšném nahrání dispose smaže všechny buffery geometrie', async () => {
    const made = card(), g = geometry();
    await uploadGeometry(made.renderer, g, async () => {});
    expect(made.alive.size).toBe(3);
    g.dispose();
    expect(made.alive.size).toBe(0);
  });

  /** pole s jednou stojící památkou, které se ptá na výzdobu; `during` se stane během nahrávání na kartu */
  const detail = async (during: (field: { on: boolean }) => Promise<void> | void) => {
    const live = { key: 'hus', at: { site: { w: 2, d: 2 }, under: 3, ground: () => 0, origin: 0 }, group: new THREE.Group(), fine: null, fineMesh: null as THREE.Mesh | null, busy: false, trim: 16, fails: 0, retryAt: 0 };
    let disposed = 0;
    const field: { on: boolean; detail: (l: unknown) => Promise<void> } = Object.assign(Object.create(LandmarkField.prototype), {
      on: true, assets: '', live: new Map([['hus', live]]), textures: { color: new THREE.DataArrayTexture(), detail: new THREE.DataArrayTexture(), means: [] },
      ask: async () => ({ id: 0, model: build('fine') }),
      ctx: { prepare: async () => {}, upload: async (g: THREE.BufferGeometry) => { g.addEventListener('dispose', () => disposed++); await during(field); } },
    });
    await field.detail(live);
    return { live, disposed };
  };

  it('nahraná výzdoba se zavěsí k památce', async () => {
    const { live, disposed } = await detail(() => {});
    expect([live.group.children.length, live.fineMesh !== null, disposed, live.busy]).toEqual([1, true, 0, false]);
  });

  it('vypnutí Ultry během nahrávání výzdobu nepřipojí a uvolní ji', async () => {
    const { live, disposed } = await detail((field) => { field.on = false; });
    expect([live.group.children.length, live.fineMesh, disposed, live.busy]).toEqual([0, null, 1, false]);
  });

  it('chyba nahrávání výzdobu uvolní a zkusí to znovu později', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { live, disposed } = await detail(() => { throw new Error('plná karta'); });
    expect([live.group.children.length, live.fineMesh, disposed, live.fails]).toEqual([0, null, 1, 1]);
    expect(live.retryAt).toBeGreaterThan(0);
    warn.mockRestore();
  });
});

describe('fronta stavby', () => {
  /** pole s památkami na daných místech; `ask` si jen zapíše, o co se žádá, a nikdy neodpoví */
  const queue = (places: Record<string, { x: number; ready: boolean; busy?: boolean }>, dir = new THREE.Vector3(1, 0, 0)) => {
    const asked: string[] = [], camera = new THREE.Vector3();
    const placed = new Map(), live = new Map();
    for (const [key, p] of Object.entries(places)) {
      const at = { entry: { center: new THREE.Vector3(p.x, 0, 0), radius: 10, matrix: new THREE.Matrix4(), hidden: false, parts: new Map(), handoff: false, level: 0 }, site: { w: 2, d: 2 }, under: 3, ground: () => 0, origin: 0 };
      placed.set(key, at);
      if (p.ready || p.busy) live.set(key, { key, at, group: new THREE.Group(), ready: p.ready, busy: !!p.busy, mask: 16, trim: 16, near: false, close: false, detail: p.ready, fails: 0, retryAt: 0, base: { door: { value: 0 }, lit: { value: 0 } }, fine: null, far: null, farMesh: null, baseMesh: null, fineMesh: null, parts: [], hands: null });
    }
    const field = Object.assign(Object.create(LandmarkField.prototype), {
      on: true, assets: '', speed: 0, last: null, live,
      ask: (r: { key: string }) => { asked.push(r.key); return new Promise(() => {}); },
      ctx: { view: () => ({ camera, dir, hours: 13, day: { y: 2026, m: 12, d: 10, wd: 4 }, wet: 0, ice: 0 }), landmarks: { placed, batches: { setCulled() {}, setLevel() {} }, forceLod: null, orlojT: -1 } },
    }) as { update(dt: number): void };
    return { field, asked, live };
  };

  it('výzdobu dostane nejbližší v záběru, i když je za zády bližší', () => {
    const { field, asked } = queue({ hus: { x: -40, ready: true }, tynNorth: { x: 120, ready: true }, tynSouth: { x: 200, ready: true } });
    field.update(1 / 30);
    expect(asked).toEqual(['tynNorth']);
  });

  it('stavba vzdáleného modelu nezdrží výzdobu nejbližší památky', () => {
    const { field, asked } = queue({ hus: { x: 800, ready: false, busy: true }, tynNorth: { x: 120, ready: true } });
    field.update(1 / 30);
    expect(asked).toEqual(['tynNorth']);
  });

  it('o výzdobu, na kterou kamera přestala mít zájem, se dál nestará', () => {
    const { field, live } = queue({ tynNorth: { x: 900, ready: true } });
    field.update(1 / 30);
    expect(live.get('tynNorth')!.wanted).toBe(false);
  });
});
